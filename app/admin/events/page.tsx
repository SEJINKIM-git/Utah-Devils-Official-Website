"use client";

import { useCallback, useEffect, useState } from "react";
import { revalidateContent } from "@/app/actions/admin-crud";
import { getBrowserSupabase } from "@/lib/supabase-browser";
import ImageUploader from "@/app/components/ImageUploader";

const CATEGORIES = [
  { key: "baseball_night", label: "Utah Baseball Night" },
  { key: "booth", label: "부스" },
  { key: "competition", label: "대회" },
  { key: "exchange", label: "교류전" },
  { key: "club", label: "동아리" },
  { key: "media", label: "미디어" },
];

type ArchiveEvent = {
  id: string;
  title: string;
  category: string;
  event_date: string | null;
  description: string | null;
  photo_urls: string[] | null;
  external_link: string | null;
  is_featured: boolean;
};

type Draft = {
  title: string;
  category: string;
  event_date: string;
  description: string;
  photo_urls: string;
  external_link: string;
  is_featured: boolean;
};

const EMPTY_DRAFT: Draft = {
  title: "",
  category: "booth",
  event_date: "",
  description: "",
  photo_urls: "",
  external_link: "",
  is_featured: false,
};

export default function AdminEventsPage() {
  const [events, setEvents] = useState<ArchiveEvent[] | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  // 새 행사도 저장 전에 사진을 올릴 수 있도록 id를 브라우저에서 미리 만든다.
  const [draftId, setDraftId] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null
  );

  const load = useCallback(async () => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data, error } = await supabase
      .from("archive_events")
      .select(
        "id, title, category, event_date, description, photo_urls, external_link, is_featured"
      )
      .order("event_date", { ascending: false, nullsFirst: false })
      .order("title", { ascending: true });
    if (error) {
      setMsg({ kind: "err", text: "행사 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." });
      return;
    }
    setEvents(data as ArchiveEvent[]);
  }, []);

  useEffect(() => {
    load();
    setDraftId(crypto.randomUUID());
  }, [load]);

  function startEdit(e: ArchiveEvent) {
    setEditingId(e.id);
    setDraft({
      title: e.title,
      category: e.category,
      event_date: e.event_date ?? "",
      description: e.description ?? "",
      photo_urls: (e.photo_urls ?? []).join("\n"),
      external_link: e.external_link ?? "",
      is_featured: e.is_featured,
    });
    setMsg(null);
    window.scrollTo({ top: 0 });
  }

  function resetForm() {
    setEditingId(null);
    setDraftId(crypto.randomUUID());
    setDraft(EMPTY_DRAFT);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    // 사진은 한 줄에 URL 하나 — http(s)만 허용
    const urls = draft.photo_urls
      .split("\n")
      .map((u) => u.trim())
      .filter(Boolean);
    const invalid = urls.find((u) => !/^https?:\/\//.test(u));
    if (invalid) {
      setMsg({ kind: "err", text: "사진 주소 형식을 확인해 주세요." });
      return;
    }
    const row = {
      title: draft.title.trim(),
      category: draft.category,
      event_date: draft.event_date || null,
      description: draft.description.trim() || null,
      photo_urls: urls.length > 0 ? urls : null,
      external_link: draft.external_link.trim() || null,
      is_featured: draft.is_featured,
    };
    setBusy(true);
    const { error } = editingId
      ? await supabase.from("archive_events").update(row).eq("id", editingId)
      : await supabase.from("archive_events").insert({ id: draftId, ...row });
    setBusy(false);
    if (error) {
      setMsg({
        kind: "err",
        text: "행사를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      });
      return;
    }
    await revalidateContent("archive_events").catch(() => null);
    setMsg({ kind: "ok", text: editingId ? "수정되었습니다." : "추가되었습니다." });
    resetForm();
    load();
  }

  function appendPhotoUrl(url: string) {
    setDraft((current) => ({
      ...current,
      photo_urls: current.photo_urls
        ? `${current.photo_urls}\n${url}`
        : url,
    }));
  }

  async function deleteEvent(event: ArchiveEvent) {
    if (!window.confirm(`'${event.title}'을(를) 삭제합니다. 되돌릴 수 없습니다.`)) return;
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setDeleting(event.id); setMsg(null);
    const { error } = await supabase.from("archive_events").delete().eq("id", event.id);
    setDeleting(null);
    if (error) { setMsg({ kind: "err", text: "행사를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요." }); return; }
    await revalidateContent("archive_events").catch(() => null);
    if (editingId === event.id) resetForm();
    setMsg({ kind: "ok", text: "행사를 삭제했습니다." }); load();
  }

  return (
    <>
      <h1 className="wordmark" style={{ fontSize: 32 }}>
        행사 <span className="outline">관리</span>
      </h1>
      <p style={{ marginTop: 8, color: "var(--text-muted)", fontSize: 13 }}>
        사진은 아래 &lsquo;행사 사진&rsquo;에서 올린 뒤 저장 버튼을 눌러야 반영됩니다. 새 행사도
        저장 전에 바로 사진을 올릴 수 있습니다.
      </p>

      <form
        className="form"
        style={{ marginTop: 24, maxWidth: 640 }}
        onSubmit={handleSubmit}
      >
        <div>
          <label htmlFor="ev-title">행사명</label>
          <input
            id="ev-title"
            required
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <div style={{ width: 160 }}>
            <label htmlFor="ev-category">카테고리</label>
            <select
              id="ev-category"
              value={draft.category}
              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
            >
              {CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div style={{ width: 170 }}>
            <label htmlFor="ev-date">날짜</label>
            <input
              id="ev-date"
              type="date"
              value={draft.event_date}
              onChange={(e) =>
                setDraft({ ...draft, event_date: e.target.value })
              }
            />
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 10 }}>
            <label
              htmlFor="ev-featured"
              style={{ display: "flex", alignItems: "center", gap: 8, margin: 0 }}
            >
              <input
                id="ev-featured"
                type="checkbox"
                style={{ width: "auto" }}
                checked={draft.is_featured}
                onChange={(e) =>
                  setDraft({ ...draft, is_featured: e.target.checked })
                }
              />
              FEATURED
            </label>
          </div>
        </div>
        <div>
          <label htmlFor="ev-desc">설명</label>
          <textarea
            id="ev-desc"
            rows={2}
            value={draft.description}
            onChange={(e) =>
              setDraft({ ...draft, description: e.target.value })
            }
          />
        </div>
        <div>
          <label htmlFor="ev-photos">사진 URL (한 줄에 하나)</label>
          <textarea
            id="ev-photos"
            rows={3}
            placeholder="https://..."
            value={draft.photo_urls}
            onChange={(e) => setDraft({ ...draft, photo_urls: e.target.value })}
          />
        </div>
        {editingId || draftId ? (
          <ImageUploader
            path={`events/${editingId ?? draftId}/${Date.now()}.jpg`}
            mode="event"
            label="행사 사진"
            onUploaded={({ url }) => appendPhotoUrl(url)}
          />
        ) : null}
        <div>
          <label htmlFor="ev-link">외부 링크</label>
          <input
            id="ev-link"
            type="url"
            placeholder="https://..."
            value={draft.external_link}
            onChange={(e) =>
              setDraft({ ...draft, external_link: e.target.value })
            }
          />
        </div>
        {msg ? (
          <div className={`form-msg form-msg--${msg.kind}`}>{msg.text}</div>
        ) : null}
        <div style={{ display: "flex", gap: 10 }}>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {editingId ? "수정 저장" : "행사 추가"}
          </button>
          {editingId ? (
            <button type="button" className="btn" onClick={resetForm}>
              취소
            </button>
          ) : null}
        </div>
      </form>

      <div style={{ marginTop: 40 }}>
        {events === null ? (
          <div className="notice">불러오는 중...</div>
        ) : events.length === 0 ? (
          <div className="notice">등록된 행사가 없습니다.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {events.map((e) => (
              <div
                key={e.id}
                className="card"
                style={{
                  padding: "14px 20px",
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  flexWrap: "wrap",
                }}
              >
                <span
                  className="pill pill--muted"
                  style={{ minWidth: 84, textAlign: "center" }}
                >
                  {CATEGORIES.find((c) => c.key === e.category)?.label ??
                    e.category}
                </span>
                <span style={{ flex: 1, fontSize: 14 }}>{e.title}</span>
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: 12,
                    color: "var(--text-muted)",
                  }}
                >
                  {e.event_date ?? "날짜 미정"} · 사진{" "}
                  {e.photo_urls?.length ?? 0}장
                </span>
                {e.is_featured ? <span className="pill">FEATURED</span> : null}
                <button type="button" className="tab" onClick={() => startEdit(e)}>
                  수정
                </button>
                <button type="button" className="tab" onClick={() => deleteEvent(e)} disabled={deleting === e.id}>
                  {deleting === e.id ? "삭제 중..." : "삭제"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
