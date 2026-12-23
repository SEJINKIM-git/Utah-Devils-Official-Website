"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { deleteSurvey, saveSurvey, setSurveyOpen } from "@/app/actions/admin-crud";
import { getBrowserSupabase } from "@/lib/supabase-browser";

type Survey = {
  id: string;
  product_id: string;
  title: string;
  notes: string | null;
  is_open: boolean;
  closes_at: string | null;
  size_options: string[] | null;
};

type Product = { id: string; name: string; status: string };

type Draft = {
  productId: string;
  title: string;
  notes: string;
  sizes: string;
  closesAt: string;
  isOpen: boolean;
};

const DEFAULT_SIZES = "S, M, L, XL, 2XL";

const EMPTY_DRAFT: Draft = {
  productId: "",
  title: "",
  notes: "",
  sizes: DEFAULT_SIZES,
  closesAt: "",
  isOpen: true,
};

function parseSizes(text: string) {
  return Array.from(new Set(text.split(",").map((size) => size.trim()).filter(Boolean)));
}

/** ISO → <input type="datetime-local"> 값(운영자 브라우저의 현지 시각). */
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function surveyState(survey: Survey) {
  if (!survey.is_open) return "마감";
  if (survey.closes_at && new Date(survey.closes_at) < new Date()) return "마감일 지남";
  return "진행중";
}

type Response = {
  id: string;
  name: string;
  student_id: string;
  size: string | null;
  quantity: number;
  contact: string | null;
  created_at: string;
};

export default function AdminSurveyPage() {
  const [surveys, setSurveys] = useState<Survey[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [responses, setResponses] = useState<Response[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftId, setDraftId] = useState("");
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const loadSurveys = useCallback(async () => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const [surveysRes, productsRes] = await Promise.all([
      supabase
        .from("product_surveys")
        .select("id, product_id, title, notes, is_open, closes_at, size_options")
        .order("created_at", { ascending: false }),
      supabase.from("products").select("id, name, status").order("created_at", { ascending: false }),
    ]);
    if (surveysRes.error || productsRes.error) {
      setNotice({ kind: "err", text: "수요조사 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." });
      return;
    }
    const list = surveysRes.data as Survey[];
    setSurveys(list);
    setProducts(productsRes.data as Product[]);
    setSelectedId((current) => (list.some((s) => s.id === current) ? current : list[0]?.id ?? ""));
  }, []);

  useEffect(() => {
    loadSurveys();
  }, [loadSurveys]);

  function openCreate() {
    setEditingId(null);
    setDraftId(crypto.randomUUID());
    setDraft({ ...EMPTY_DRAFT, productId: products[0]?.id ?? "" });
    setFormOpen(true);
    setNotice(null);
    window.scrollTo({ top: 0 });
  }

  function openEdit(survey: Survey) {
    setEditingId(survey.id);
    setDraftId(survey.id);
    setDraft({
      productId: survey.product_id,
      title: survey.title,
      notes: survey.notes ?? "",
      sizes: (survey.size_options ?? []).join(", "),
      closesAt: toLocalInput(survey.closes_at),
      isOpen: survey.is_open,
    });
    setFormOpen(true);
    setNotice(null);
    window.scrollTo({ top: 0 });
  }

  async function countResponses(surveyId: string) {
    const supabase = getBrowserSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase.from("survey_responses").select("size").eq("survey_id", surveyId);
    if (error) return null;
    return data as { size: string | null }[];
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setNotice(null);
    const product = products.find((p) => p.id === draft.productId);
    if (!product) {
      setNotice({ kind: "err", text: "연결할 상품을 선택해 주세요." });
      return;
    }
    if (!draft.title.trim()) {
      setNotice({ kind: "err", text: "제목을 입력해 주세요." });
      return;
    }
    const sizes = parseSizes(draft.sizes);
    const closesAtIso = draft.closesAt ? new Date(draft.closesAt).toISOString() : "";
    if (draft.isOpen && closesAtIso && new Date(closesAtIso) < new Date()) {
      setNotice({
        kind: "err",
        text: "마감일이 이미 지났습니다. 마감일을 미래로 바꾸거나, '진행중' 스위치를 꺼 주세요.",
      });
      return;
    }

    setBusy(true);
    // 응답이 있는 조사에서 이미 신청된 사이즈를 빼면 경고한다.
    if (editingId) {
      const existing = await countResponses(editingId);
      if (existing === null) {
        setBusy(false);
        setNotice({ kind: "err", text: "기존 응답을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." });
        return;
      }
      const before = surveys?.find((s) => s.id === editingId)?.size_options ?? [];
      const removed = before.filter((size) => !sizes.includes(size));
      if (existing.length > 0 && removed.length > 0) {
        const used = removed.filter((size) => existing.some((r) => r.size === size));
        const ok = window.confirm(
          `이 수요조사에는 이미 응답이 ${existing.length}건 있습니다.\n` +
            `사이즈 옵션에서 ${removed.join(", ")}을(를) 빼려고 합니다.` +
            (used.length > 0 ? `\n이 중 ${used.join(", ")}은(는) 이미 신청된 사이즈입니다.` : "") +
            "\n\n기존 응답은 지워지지 않고 집계에 그대로 남지만, 새 신청자는 이 사이즈를 고를 수 없게 됩니다. 계속할까요?"
        );
        if (!ok) {
          setBusy(false);
          return;
        }
      }
    }

    // 핵심 안전장치: 상품 상태가 '수요조사 진행중'이 아니면 /shop에 신청 폼이 뜨지 않는다.
    let setProductToSurvey = false;
    if (draft.isOpen && product.status !== "survey") {
      setProductToSurvey = window.confirm(
        `이 상품('${product.name}')을 '수요조사 진행중'으로 바꿔야 Shop에 신청 폼이 표시됩니다. 바꿀까요?\n\n` +
          "[확인] 수요조사를 저장하고 상품 상태도 함께 바꿉니다.\n" +
          "[취소] 수요조사만 저장합니다. (Shop에는 아직 신청 폼이 보이지 않습니다)"
      );
    }

    const result = await saveSurvey({
      id: draftId,
      isNew: editingId === null,
      productId: draft.productId,
      title: draft.title,
      notes: draft.notes,
      sizeOptions: sizes,
      closesAt: closesAtIso,
      isOpen: draft.isOpen,
      setProductToSurvey,
    }).catch(() => ({ ok: false, message: "저장하지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요." }));
    setBusy(false);

    let text = result.message;
    if (result.ok && draft.isOpen && product.status !== "survey" && !setProductToSurvey) {
      text += " ⚠️ 상품 상태가 '수요조사 진행중'이 아니어서 Shop에는 아직 신청 폼이 보이지 않습니다. 굿즈 탭에서 상태를 바꿔 주세요.";
    }
    setNotice({ kind: result.ok ? "ok" : "err", text });
    if (!result.ok) return;
    setFormOpen(false);
    setEditingId(null);
    setSelectedId(draftId);
    await loadSurveys();
    loadResponses(draftId);
  }

  async function toggleOpen(survey: Survey) {
    const next = !survey.is_open;
    if (
      !window.confirm(
        next
          ? `'${survey.title}' 수요조사를 다시 엽니다. Shop에서 다시 신청을 받을 수 있게 됩니다.`
          : `'${survey.title}' 수요조사를 마감합니다. Shop에서 더 이상 신청할 수 없게 됩니다. (응답은 그대로 남습니다)`
      )
    )
      return;
    setBusy(true);
    const result = await setSurveyOpen({ id: survey.id, isOpen: next }).catch(() => ({
      ok: false,
      message: "상태를 바꾸지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.",
    }));
    setBusy(false);
    setNotice({ kind: result.ok ? "ok" : "err", text: result.message });
    if (result.ok) loadSurveys();
  }

  async function handleDelete(survey: Survey) {
    const existing = await countResponses(survey.id);
    if (existing === null) {
      setNotice({ kind: "err", text: "응답 수를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." });
      return;
    }
    if (
      !window.confirm(
        `'${survey.title}' 수요조사를 삭제합니다. 되돌릴 수 없습니다.\n\n` +
          `지금까지 받은 응답 ${existing.length}건이 함께 삭제됩니다.`
      )
    )
      return;
    if (
      !window.confirm(
        `한 번 더 확인합니다.\n\n응답 ${existing.length}건에는 신청자의 이름·학번·연락처(개인정보)가 들어 있으며, ` +
          "삭제하면 복구할 수 없습니다.\n필요하면 먼저 CSV를 내려받으세요.\n\n정말 삭제할까요?"
      )
    )
      return;
    setBusy(true);
    const result = await deleteSurvey({ id: survey.id }).catch(() => ({
      ok: false,
      message: "삭제하지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.",
    }));
    setBusy(false);
    setNotice({ kind: result.ok ? "ok" : "err", text: result.message });
    if (!result.ok) return;
    if (editingId === survey.id) {
      setFormOpen(false);
      setEditingId(null);
    }
    loadSurveys();
  }

  const loadResponses = useCallback(async (surveyId: string) => {
    setResponses(null);
    setMsg(null);
    if (!surveyId) return;
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data, error } = await supabase
      .from("survey_responses")
      .select("id, name, student_id, size, quantity, contact, created_at")
      .eq("survey_id", surveyId)
      .order("created_at", { ascending: true });
    if (error) {
      console.error("[admin-survey] 응답 조회 실패:", error.message);
      setMsg("응답을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
      return;
    }
    setResponses(data as Response[]);
  }, []);

  useEffect(() => {
    if (selectedId) loadResponses(selectedId);
  }, [selectedId, loadResponses]);

  const survey = (surveys ?? []).find((s) => s.id === selectedId) ?? null;

  // 사이즈 × (신청 건수, 수량 합계) 매트릭스
  const sizes = Array.from(
    new Set([
      ...(survey?.size_options ?? []),
      ...(responses ?? []).map((r) => r.size ?? "(미지정)"),
    ])
  );
  const matrix = sizes.map((size) => {
    const rows = (responses ?? []).filter(
      (r) => (r.size ?? "(미지정)") === size
    );
    return {
      size,
      count: rows.length,
      quantity: rows.reduce((sum, r) => sum + (r.quantity ?? 0), 0),
    };
  });
  const totalCount = matrix.reduce((s, m) => s + m.count, 0);
  const totalQuantity = matrix.reduce((s, m) => s + m.quantity, 0);

  function downloadCsv() {
    if (!survey || !responses) return;
    // 업체 견적용: 사이즈별 집계 + 합계
    const lines = [
      ["size", "responses", "total_quantity"],
      ...matrix.map((m) => [m.size, String(m.count), String(m.quantity)]),
      ["TOTAL", String(totalCount), String(totalQuantity)],
    ];
    const csv = lines
      .map((l) =>
        l.map((c) => (/[",\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(",")
      )
      .join("\r\n");
    // Excel 한글 호환 BOM
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${survey.title.replaceAll(/[\\/:*?"<>|]/g, "_")}_집계.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? "(삭제된 상품)";

  return (
    <>
      <h1 className="wordmark" style={{ fontSize: 32 }}>
        수요조사 <span className="outline">관리</span>
      </h1>
      <p style={{ marginTop: 8, color: "var(--text-muted)", fontSize: 13 }}>
        Shop의 신청 폼은 ① 상품 상태가 &lsquo;수요조사 진행중&rsquo;이고 ② 수요조사가 &lsquo;진행중&rsquo;이며 ③
        마감일 전일 때만 표시됩니다.
      </p>

      {surveys === null ? null : products.length === 0 ? (
        <div className="notice" style={{ marginTop: 24, textAlign: "left" }}>
          수요조사를 만들려면 먼저 상품이 있어야 합니다.{" "}
          <Link href="/admin/products" style={{ color: "var(--red)" }}>
            굿즈 탭에서 상품 등록하기 →
          </Link>
        </div>
      ) : !formOpen ? (
        <button type="button" className="btn btn--primary" style={{ marginTop: 24 }} onClick={openCreate}>
          + 새 수요조사 만들기
        </button>
      ) : (
        <form className="form" style={{ marginTop: 24, maxWidth: 640 }} onSubmit={handleSubmit}>
          <h2 style={{ fontSize: 20 }}>{editingId ? "수요조사 수정" : "새 수요조사 만들기"}</h2>
          <div>
            <label htmlFor="sv-product">연결 상품 *</label>
            <select
              id="sv-product"
              required
              value={draft.productId}
              onChange={(e) => setDraft({ ...draft, productId: e.target.value })}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.status === "survey" ? "" : " (상태: 수요조사 진행중 아님)"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sv-title">제목 *</label>
            <input
              id="sv-title"
              required
              maxLength={80}
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="sv-notes">안내문 (입금·수령·문의)</label>
            <textarea
              id="sv-notes"
              rows={4}
              maxLength={600}
              placeholder="예: 입금 계좌, 수령 장소와 날짜, 문의처"
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="sv-sizes">사이즈 옵션 (쉼표로 구분)</label>
            <input
              id="sv-sizes"
              value={draft.sizes}
              onChange={(e) => setDraft({ ...draft, sizes: e.target.value })}
            />
            <small style={{ color: "var(--text-muted)" }}>
              사이즈가 없는 상품이면 비워 두세요. 기본값: {DEFAULT_SIZES}
            </small>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div style={{ width: 240 }}>
              <label htmlFor="sv-closes">마감일</label>
              <input
                id="sv-closes"
                type="datetime-local"
                value={draft.closesAt}
                onChange={(e) => setDraft({ ...draft, closesAt: e.target.value })}
              />
            </div>
            <label
              htmlFor="sv-open"
              style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, paddingBottom: 12 }}
            >
              <input
                id="sv-open"
                type="checkbox"
                style={{ width: "auto" }}
                checked={draft.isOpen}
                onChange={(e) => setDraft({ ...draft, isOpen: e.target.checked })}
              />
              진행중 (신청 받기)
            </label>
          </div>
          <small style={{ color: "var(--text-muted)", marginTop: -8 }}>
            마감일을 비워 두면 &lsquo;진행중&rsquo;을 끌 때까지 계속 신청을 받습니다.
          </small>
          {notice && notice.kind === "err" ? <div className="form-msg form-msg--err">{notice.text}</div> : null}
          <div style={{ display: "flex", gap: 10 }}>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? "저장 중..." : editingId ? "수정 저장" : "수요조사 만들기"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                setFormOpen(false);
                setEditingId(null);
              }}
            >
              취소
            </button>
          </div>
        </form>
      )}

      {notice && !(formOpen && notice.kind === "err") ? (
        <div className={`form-msg form-msg--${notice.kind}`} style={{ marginTop: 16, maxWidth: 640 }} role="status">
          {notice.text}
        </div>
      ) : null}

      {surveys && surveys.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 32 }}>
          {surveys.map((s) => (
            <div
              key={s.id}
              className="card"
              style={{ padding: "14px 20px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}
            >
              <span style={{ flex: 1, minWidth: 160, fontSize: 14, fontWeight: 700 }}>{s.title}</span>
              <span className={`pill${surveyState(s) === "진행중" ? "" : " pill--muted"}`}>{surveyState(s)}</span>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-muted)" }}>
                {productName(s.product_id)}
                {s.closes_at ? ` · 마감 ${new Date(s.closes_at).toLocaleString("ko-KR")}` : ""}
              </span>
              <button type="button" className={`tab${selectedId === s.id ? " active" : ""}`} onClick={() => setSelectedId(s.id)}>
                집계 보기
              </button>
              <button type="button" className="tab" onClick={() => openEdit(s)} disabled={busy}>
                수정
              </button>
              <button type="button" className="tab" onClick={() => toggleOpen(s)} disabled={busy}>
                {s.is_open ? "마감하기" : "다시 열기"}
              </button>
              <button
                type="button"
                className="tab"
                style={{ color: "var(--red)", borderColor: "var(--red)" }}
                onClick={() => handleDelete(s)}
                disabled={busy}
              >
                삭제
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <h2 className="wordmark" style={{ fontSize: 24, marginTop: 48 }}>
        응답 <span className="outline">집계</span>
      </h2>

      {surveys === null ? (
        <div className="notice" style={{ marginTop: 24 }}>
          불러오는 중...
        </div>
      ) : surveys.length === 0 ? (
        <div className="notice" style={{ marginTop: 24 }}>
          등록된 수요조사가 없습니다.
        </div>
      ) : (
        <>
          <div className="form" style={{ marginTop: 24, maxWidth: 480 }}>
            <div>
              <label htmlFor="sv-select">조사 선택</label>
              <select
                id="sv-select"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {surveys.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                    {s.is_open ? " (진행 중)" : " (마감)"}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {msg ? (
            <div className="form-msg form-msg--err" style={{ marginTop: 16, maxWidth: 640 }}>
              {msg}
            </div>
          ) : responses === null ? (
            <div className="notice" style={{ marginTop: 24 }}>
              응답 불러오는 중...
            </div>
          ) : (
            <>
              <div className="card" style={{ marginTop: 24, maxWidth: 560 }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      {["사이즈", "신청 건수", "수량 합계"].map((h) => (
                        <th
                          key={h}
                          style={{
                            textAlign: "left",
                            fontFamily: "var(--font-mono)",
                            fontSize: 12,
                            letterSpacing: "0.08em",
                            color: "var(--text-muted)",
                            padding: "8px 12px",
                            borderBottom: "1px solid var(--hairline)",
                          }}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.map((m) => (
                      <tr key={m.size}>
                        <td style={{ padding: "8px 12px", fontWeight: 700 }}>
                          {m.size}
                        </td>
                        <td
                          style={{
                            padding: "8px 12px",
                            fontFamily: "var(--font-mono)",
                          }}
                        >
                          {m.count}
                        </td>
                        <td
                          style={{
                            padding: "8px 12px",
                            fontFamily: "var(--font-mono)",
                          }}
                        >
                          {m.quantity}
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <td
                        style={{
                          padding: "10px 12px",
                          borderTop: "1px solid var(--hairline)",
                          color: "var(--red)",
                          fontWeight: 700,
                        }}
                      >
                        합계
                      </td>
                      <td
                        style={{
                          padding: "10px 12px",
                          borderTop: "1px solid var(--hairline)",
                          fontFamily: "var(--font-mono)",
                          color: "var(--red)",
                        }}
                      >
                        {totalCount}
                      </td>
                      <td
                        style={{
                          padding: "10px 12px",
                          borderTop: "1px solid var(--hairline)",
                          fontFamily: "var(--font-mono)",
                          color: "var(--red)",
                        }}
                      >
                        {totalQuantity}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                className="btn btn--primary"
                style={{ marginTop: 20 }}
                onClick={downloadCsv}
                disabled={responses.length === 0}
              >
                CSV 다운로드 (업체 견적용)
              </button>
              {responses.length === 0 ? (
                <p style={{ marginTop: 12, color: "var(--text-muted)", fontSize: 13 }}>
                  아직 응답이 없습니다.
                </p>
              ) : null}
            </>
          )}
        </>
      )}
    </>
  );
}
