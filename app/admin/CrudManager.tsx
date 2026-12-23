"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { deleteRow, saveRow } from "@/app/actions/admin-crud";
import ImageUploader from "@/app/components/ImageUploader";
import { getBrowserSupabase } from "@/lib/supabase-browser";

export type Row = Record<string, unknown> & { id: string };

export type CrudField = {
  name: string;
  label: string;
  kind: "text" | "textarea" | "int" | "decimal" | "select" | "checkbox" | "date" | "lines" | "csv" | "photo" | "photos";
  required?: boolean;
  options?: { value: string; label: string }[];
  /** select에서 "선택 안 함"을 허용할 때의 표시 문구 */
  emptyOption?: string;
  placeholder?: string;
  help?: string;
  maxLength?: number;
  defaultValue?: string | boolean;
  width?: number;
  /** 사진 필드 전용 */
  uploadFolder?: string;
  uploadMode?: "portrait" | "event";
};

type FormValue = string | boolean | string[];

type Props = {
  table: string;
  /** 제목의 흰 글씨 / 외곽선 글씨 */
  heading: [string, string];
  intro?: string;
  /** "+ 새 {noun} 추가" 버튼과 안내 문구에 쓰는 이름 */
  noun: string;
  fields: CrudField[];
  orderBy: { column: string; ascending: boolean }[];
  rowTitle: (row: Row) => string;
  rowMeta?: (row: Row) => string;
  rowBadges?: (row: Row) => string[];
  thumbnail?: (row: Row) => string | null;
  /** 목록 상단 필터(예: 시즌) */
  filterField?: { name: string; label: string };
  /** 기본 확인 창 뒤에 추가 확인이 필요할 때. false를 돌려주면 삭제하지 않는다. */
  confirmDelete?: (row: Row) => Promise<boolean>;
};

function emptyValues(fields: CrudField[]): Record<string, FormValue> {
  const values: Record<string, FormValue> = {};
  for (const field of fields) {
    if (field.kind === "checkbox") values[field.name] = field.defaultValue === true;
    else if (field.kind === "photos") values[field.name] = [];
    else values[field.name] = typeof field.defaultValue === "string" ? field.defaultValue : "";
  }
  return values;
}

function rowToValues(fields: CrudField[], row: Row): Record<string, FormValue> {
  const values: Record<string, FormValue> = {};
  for (const field of fields) {
    const raw = row[field.name];
    if (field.kind === "checkbox") values[field.name] = raw === true;
    else if (field.kind === "photos") values[field.name] = Array.isArray(raw) ? (raw as string[]) : [];
    else if (field.kind === "lines") values[field.name] = Array.isArray(raw) ? (raw as string[]).join("\n") : "";
    else if (field.kind === "csv") values[field.name] = Array.isArray(raw) ? (raw as string[]).join(", ") : "";
    else values[field.name] = raw == null ? "" : String(raw);
  }
  return values;
}

function particle(word: string) {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return "을(를)";
  return (code - 0xac00) % 28 === 0 ? "를" : "을";
}

export default function CrudManager({
  table,
  heading,
  intro,
  noun,
  fields,
  orderBy,
  rowTitle,
  rowMeta,
  rowBadges,
  thumbnail,
  filterField,
  confirmDelete,
}: Props) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftId, setDraftId] = useState("");
  const [values, setValues] = useState<Record<string, FormValue>>(() => emptyValues(fields));
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setMsg({ kind: "err", text: "서버 설정을 확인할 수 없습니다. 운영진에게 문의해 주세요." });
      return;
    }
    let query = supabase.from(table).select("*");
    for (const order of orderBy) {
      query = query.order(order.column, { ascending: order.ascending, nullsFirst: false });
    }
    const { data, error } = await query;
    if (error) {
      setMsg({ kind: "err", text: "목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." });
      return;
    }
    setRows((data ?? []) as Row[]);
    // orderBy는 페이지 상수라 의존성에서 제외한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table]);

  useEffect(() => {
    load();
  }, [load]);

  const filterOptions = useMemo(() => {
    if (!filterField || !rows) return [];
    return Array.from(new Set(rows.map((row) => String(row[filterField.name] ?? "")))).filter(Boolean).sort().reverse();
  }, [rows, filterField]);

  const visibleRows = (rows ?? []).filter(
    (row) => !filterField || !filter || String(row[filterField.name] ?? "") === filter
  );

  function openCreate() {
    setEditingId(null);
    setDraftId(crypto.randomUUID());
    setValues(emptyValues(fields));
    setFormOpen(true);
    setMsg(null);
    window.scrollTo({ top: 0 });
  }

  function openEdit(row: Row) {
    setEditingId(row.id);
    setDraftId(row.id);
    setValues(rowToValues(fields, row));
    setFormOpen(true);
    setMsg(null);
    window.scrollTo({ top: 0 });
  }

  function closeForm() {
    setFormOpen(false);
    setEditingId(null);
  }

  function setValue(name: string, value: FormValue) {
    setValues((current) => ({ ...current, [name]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setMsg(null);
    const payload: Record<string, string | boolean | string[]> = {};
    for (const field of fields) {
      const value = values[field.name];
      if (field.kind === "lines") payload[field.name] = String(value).split(/\r?\n/);
      else if (field.kind === "csv") payload[field.name] = String(value).split(",");
      else payload[field.name] = value;
    }
    setBusy(true);
    const result = await saveRow({ table, id: draftId, isNew: editingId === null, values: payload }).catch(() => ({
      ok: false,
      message: "저장하지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.",
    }));
    setBusy(false);
    setMsg({ kind: result.ok ? "ok" : "err", text: result.message });
    if (!result.ok) return;
    closeForm();
    load();
  }

  async function handleDelete(row: Row) {
    const title = rowTitle(row);
    if (!window.confirm(`'${title}'${particle(title)} 삭제합니다. 되돌릴 수 없습니다.`)) return;
    if (confirmDelete && !(await confirmDelete(row))) return;
    setDeletingId(row.id);
    setMsg(null);
    const result = await deleteRow({ table, id: row.id }).catch(() => ({
      ok: false,
      message: "삭제하지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.",
    }));
    setDeletingId(null);
    setMsg({ kind: result.ok ? "ok" : "err", text: result.message });
    if (!result.ok) return;
    if (editingId === row.id) closeForm();
    load();
  }

  function renderField(field: CrudField) {
    const id = `crud-${table}-${field.name}`;
    const value = values[field.name];
    const label = (
      <label htmlFor={id}>
        {field.label}
        {field.required ? " *" : ""}
      </label>
    );
    const help = field.help ? <small style={{ color: "var(--text-muted)" }}>{field.help}</small> : null;

    if (field.kind === "checkbox") {
      return (
        <div key={field.name}>
          <label htmlFor={id} style={{ display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
            <input
              id={id}
              type="checkbox"
              style={{ width: "auto" }}
              checked={value === true}
              onChange={(event) => setValue(field.name, event.target.checked)}
            />
            {field.label}
          </label>
          {help}
        </div>
      );
    }

    if (field.kind === "photo" || field.kind === "photos") {
      const urls = field.kind === "photos" ? (value as string[]) : value ? [String(value)] : [];
      return (
        <div key={field.name}>
          <label>{field.label}</label>
          {urls.length > 0 ? (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
              {urls.map((url, index) => (
                <div key={url} style={{ display: "grid", gap: 6, justifyItems: "center" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt=""
                    style={{
                      width: 96,
                      height: 96,
                      objectFit: "cover",
                      borderRadius: 10,
                      border: "1px solid var(--hairline)",
                    }}
                  />
                  <button
                    type="button"
                    className="tab"
                    style={{ padding: "4px 12px", fontSize: 11 }}
                    onClick={() =>
                      setValue(
                        field.name,
                        field.kind === "photos" ? urls.filter((_, i) => i !== index) : ""
                      )
                    }
                  >
                    {field.kind === "photos" && index === 0 ? "대표 · 빼기" : "빼기"}
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <ImageUploader
            path={`${field.uploadFolder ?? table}/${draftId}/${Date.now()}.jpg`}
            mode={field.uploadMode ?? "event"}
            label={field.label}
            onUploaded={({ url }) =>
              setValues((current) => ({
                ...current,
                [field.name]:
                  field.kind === "photos" ? [...((current[field.name] as string[]) ?? []), url] : url,
              }))
            }
          />
          {help}
        </div>
      );
    }

    if (field.kind === "select") {
      return (
        <div key={field.name} style={field.width ? { width: field.width } : undefined}>
          {label}
          <select id={id} value={String(value)} required={field.required} onChange={(event) => setValue(field.name, event.target.value)}>
            {field.emptyOption != null ? <option value="">{field.emptyOption}</option> : null}
            {(field.options ?? []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {help}
        </div>
      );
    }

    if (field.kind === "textarea" || field.kind === "lines") {
      return (
        <div key={field.name}>
          {label}
          <textarea
            id={id}
            rows={field.kind === "lines" ? 4 : 3}
            maxLength={field.maxLength}
            placeholder={field.placeholder}
            value={String(value)}
            onChange={(event) => setValue(field.name, event.target.value)}
          />
          {help}
        </div>
      );
    }

    return (
      <div key={field.name} style={field.width ? { width: field.width } : undefined}>
        {label}
        <input
          id={id}
          type={field.kind === "date" ? "date" : "text"}
          inputMode={field.kind === "int" ? "numeric" : field.kind === "decimal" ? "decimal" : undefined}
          required={field.required}
          maxLength={field.maxLength}
          placeholder={field.placeholder}
          value={String(value)}
          onChange={(event) =>
            setValue(
              field.name,
              field.kind === "int" ? event.target.value.replace(/\D/g, "") : event.target.value
            )
          }
        />
        {help}
      </div>
    );
  }

  // 폭이 지정된 필드는 한 줄에 나란히 놓는다.
  const groups: CrudField[][] = [];
  for (const field of fields) {
    const last = groups[groups.length - 1];
    if (field.width && last && last[0].width) last.push(field);
    else groups.push([field]);
  }

  return (
    <>
      <h1 className="wordmark" style={{ fontSize: 32 }}>
        {heading[0]} <span className="outline">{heading[1]}</span>
      </h1>
      {intro ? <p style={{ marginTop: 8, color: "var(--text-muted)", fontSize: 13 }}>{intro}</p> : null}

      {!formOpen ? (
        <button type="button" className="btn btn--primary" style={{ marginTop: 24 }} onClick={openCreate}>
          + 새 {noun} 추가
        </button>
      ) : (
        <form className="form" style={{ marginTop: 24, maxWidth: 640 }} onSubmit={handleSubmit}>
          <h2 style={{ fontSize: 20 }}>{editingId ? `${noun} 수정` : `새 ${noun} 추가`}</h2>
          {groups.map((group) =>
            group.length === 1 && !group[0].width ? (
              renderField(group[0])
            ) : (
              <div key={group[0].name} style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                {group.map(renderField)}
              </div>
            )
          )}
          {msg && msg.kind === "err" ? <div className="form-msg form-msg--err">{msg.text}</div> : null}
          <div style={{ display: "flex", gap: 10 }}>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? "저장 중..." : editingId ? "수정 저장" : `${noun} 추가`}
            </button>
            <button type="button" className="btn" onClick={closeForm} disabled={busy}>
              취소
            </button>
          </div>
        </form>
      )}

      {msg && !(formOpen && msg.kind === "err") ? (
        <div className={`form-msg form-msg--${msg.kind}`} style={{ marginTop: 16, maxWidth: 640 }} role="status">
          {msg.text}
        </div>
      ) : null}

      <div style={{ marginTop: 40 }}>
        {filterField && filterOptions.length > 1 ? (
          <div className="form" style={{ maxWidth: 220, marginBottom: 16 }}>
            <div>
              <label htmlFor={`crud-${table}-filter`}>{filterField.label}</label>
              <select id={`crud-${table}-filter`} value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="">전체</option>
                {filterOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
        {rows === null ? (
          <div className="notice">불러오는 중...</div>
        ) : visibleRows.length === 0 ? (
          <div className="notice">
            등록된 {noun}
            {particle(noun) === "를" ? "가" : "이"} 없습니다. 위의 &lsquo;+ 새 {noun} 추가&rsquo;를 눌러 등록해 주세요.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {visibleRows.map((row) => {
              const thumb = thumbnail?.(row) ?? null;
              return (
                <div
                  key={row.id}
                  className="card"
                  style={{ padding: "14px 20px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}
                >
                  {thumbnail ? (
                    thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumb}
                        alt=""
                        style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8, border: "1px solid var(--hairline)" }}
                      />
                    ) : (
                      <span
                        aria-hidden
                        style={{ width: 48, height: 48, borderRadius: 8, border: "1px dashed var(--hairline)" }}
                      />
                    )
                  ) : null}
                  <span style={{ flex: 1, minWidth: 140, fontSize: 14, fontWeight: 700 }}>{rowTitle(row)}</span>
                  {(rowBadges?.(row) ?? []).map((badge) => (
                    <span key={badge} className="pill pill--muted">
                      {badge}
                    </span>
                  ))}
                  {rowMeta ? (
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-muted)" }}>
                      {rowMeta(row)}
                    </span>
                  ) : null}
                  <button type="button" className="tab" onClick={() => openEdit(row)}>
                    수정
                  </button>
                  <button
                    type="button"
                    className="tab"
                    style={{ color: "var(--red)", borderColor: "var(--red)" }}
                    onClick={() => handleDelete(row)}
                    disabled={deletingId === row.id}
                  >
                    {deletingId === row.id ? "삭제 중..." : "삭제"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
