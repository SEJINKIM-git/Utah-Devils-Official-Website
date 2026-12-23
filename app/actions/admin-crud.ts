"use server";

import { revalidatePath } from "next/cache";
import { getAuthenticatedUser, getServerSupabase, isApprovedAdmin } from "@/lib/supabase-server";

/**
 * /admin 생성·수정·삭제 공용 서버 액션.
 * - 로그인 세션(anon 키 + 쿠키) + RLS 경로로만 쓴다. service role은 쓰지 않는다.
 * - 아래 화이트리스트에 없는 테이블·컬럼은 거부한다.
 *   games 등 분석 플랫폼 테이블은 절대 추가하지 않는다.
 */

type Rule = { label: string } & (
  | { kind: "text"; max: number; required?: boolean; pattern?: RegExp; patternMessage?: string }
  | { kind: "int"; min: number; max: number; required?: boolean }
  | { kind: "decimal"; max: number }
  | { kind: "enum"; values: readonly string[]; required?: boolean }
  | { kind: "bool" }
  | { kind: "date" }
  | { kind: "list"; maxItems: number; maxLength: number }
  | { kind: "photo" }
  | { kind: "photos"; maxItems: number }
);

type TableConfig = {
  fields: Record<string, Rule>;
  paths: string[];
  duplicateMessage?: string;
};

const SEASON_RULE = {
  kind: "text",
  max: 4,
  required: true,
  pattern: /^\d{4}$/,
  patternMessage: "시즌은 네 자리 연도(예: 2026)로 입력해 주세요.",
} as const;

const TABLES: Record<string, TableConfig> = {
  products: {
    paths: ["/shop", "/"],
    fields: {
      name: { label: "상품명", kind: "text", max: 60, required: true },
      type: { label: "종류", kind: "enum", values: ["giveaway", "apparel"], required: true },
      status: {
        label: "상태",
        kind: "enum",
        values: ["planning", "survey", "ordered", "distributing", "closed"],
        required: true,
      },
      description: { label: "설명", kind: "text", max: 400 },
      price_estimate: { label: "예상 가격", kind: "int", min: 0, max: 9999999 },
      season: { label: "시즌", kind: "text", max: 20 },
      photo_urls: { label: "사진", kind: "photos", maxItems: 10 },
    },
  },
  roster_members: {
    paths: ["/players", "/"],
    duplicateMessage: "같은 시즌에 같은 등번호 선수가 이미 있습니다. 등번호를 확인해 주세요.",
    fields: {
      season: { label: "시즌", ...SEASON_RULE },
      name_ko: { label: "이름(한글)", kind: "text", max: 40, required: true },
      name_en: { label: "이름(영문)", kind: "text", max: 60 },
      number: { label: "등번호", kind: "int", min: 0, max: 999 },
      birth_date: { label: "생년월일", kind: "date" },
      joined: { label: "입부 시기", kind: "text", max: 20 },
      is_captain: { label: "주장", kind: "bool" },
      positions: { label: "포지션", kind: "list", maxItems: 6, maxLength: 20 },
      photo_url: { label: "사진", kind: "photo" },
      sort_order: { label: "정렬 순서", kind: "int", min: 0, max: 9999 },
    },
  },
  season_awards: {
    paths: ["/archive", "/"],
    duplicateMessage:
      "이 시즌의 해당 부문 수상자가 이미 등록되어 있습니다. 목록에서 기존 항목을 수정해 주세요.",
    fields: {
      season: { label: "시즌", ...SEASON_RULE },
      award_type: {
        label: "부문",
        kind: "enum",
        values: ["MVP", "BEST_BATTER", "BEST_PITCHER", "MOST_IMPROVED", "ROOKIE", "MANAGER"],
        required: true,
      },
      player_name: { label: "수상자 이름", kind: "text", max: 40, required: true },
      player_name_en: { label: "수상자 영문명", kind: "text", max: 60 },
      player_number: { label: "등번호", kind: "int", min: 0, max: 999 },
      photo_url: { label: "사진", kind: "photo" },
    },
  },
  hall_of_fame: {
    paths: ["/archive", "/"],
    fields: {
      name_ko: { label: "이름(한글)", kind: "text", max: 40, required: true },
      name_en: { label: "이름(영문)", kind: "text", max: 60, required: true },
      inducted_year: { label: "헌액 연도", kind: "int", min: 2000, max: 2100, required: true },
      hof_category: { label: "구분", kind: "enum", values: ["batter", "pitcher", "manager", "faculty"] },
      number: { label: "등번호", kind: "int", min: 0, max: 999 },
      birth_date: { label: "생년월일", kind: "date" },
      active_period: { label: "활동 기간", kind: "text", max: 80 },
      roles: { label: "역할", kind: "list", maxItems: 12, maxLength: 120 },
      achievements: { label: "업적", kind: "list", maxItems: 20, maxLength: 160 },
      hof_points: { label: "HOF 포인트", kind: "decimal", max: 100000 },
      photo_url: { label: "사진", kind: "photo" },
      sort_order: { label: "정렬 순서", kind: "int", min: 0, max: 9999 },
    },
  },
};

/** 브라우저에서 직접 쓰는 기존 화면(연혁·행사)이 저장 후 캐시만 비울 때 쓰는 경로 목록. */
const REVALIDATE_ONLY: Record<string, string[]> = {
  timeline_events: ["/devils", "/"],
  archive_events: ["/archive", "/"],
};

type RawValue = string | boolean | string[] | null | undefined;
type Result = { ok: boolean; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SERVER_ERROR = "저장 설정을 확인할 수 없습니다. 운영진에게 문의해 주세요.";
const DENIED = "권한이 없거나 이미 삭제된 항목입니다. 새로고침 후 다시 시도해 주세요.";

async function requireAdmin(): Promise<string | null> {
  const user = await getAuthenticatedUser();
  if (!user) return "로그인이 필요합니다. 다시 로그인해 주세요.";
  if (!(await isApprovedAdmin(user.id))) return "승인된 운영진 계정이 필요합니다.";
  return null;
}

function isAllowedPhoto(url: string) {
  const storagePrefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/official-site/`;
  return url.startsWith(storagePrefix) || url.startsWith("/images/");
}

function hasBatchim(word: string) {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
}

function requiredMessage(label: string) {
  return `${label}${hasBatchim(label) ? "을" : "를"} 입력해 주세요.`;
}

function parseField(rule: Rule, raw: RawValue): { value: unknown } | { error: string } {
  if (rule.kind === "bool") return { value: raw === true || raw === "true" };

  if (rule.kind === "list" || rule.kind === "photos") {
    const items = (Array.isArray(raw) ? raw : [])
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);
    if (items.length > rule.maxItems) {
      return { error: `${rule.label}은(는) 최대 ${rule.maxItems}개까지 입력할 수 있습니다.` };
    }
    if (rule.kind === "photos") {
      if (!items.every(isAllowedPhoto)) return { error: "사진 주소를 확인해 주세요. 업로더로 올린 사진만 쓸 수 있습니다." };
    } else if (items.some((item) => item.length > rule.maxLength)) {
      return { error: `${rule.label}의 한 항목은 ${rule.maxLength}자 이하로 입력해 주세요.` };
    }
    return { value: items.length > 0 ? items : null };
  }

  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) {
    if ("required" in rule && rule.required) return { error: requiredMessage(rule.label) };
    return { value: null };
  }
  switch (rule.kind) {
    case "text":
      if (text.length > rule.max) return { error: `${rule.label}은(는) ${rule.max}자 이하로 입력해 주세요.` };
      if (rule.pattern && !rule.pattern.test(text)) {
        return { error: rule.patternMessage ?? `${rule.label} 형식을 확인해 주세요.` };
      }
      return { value: text };
    case "int": {
      if (!/^\d+$/.test(text)) return { error: `${rule.label}은(는) 숫자만 입력할 수 있습니다.` };
      const number = Number(text);
      if (number < rule.min || number > rule.max) {
        return { error: `${rule.label}은(는) ${rule.min}~${rule.max} 사이로 입력해 주세요.` };
      }
      return { value: number };
    }
    case "decimal": {
      if (!/^\d+(\.\d+)?$/.test(text) || Number(text) > rule.max) {
        return { error: `${rule.label}은(는) 숫자만 입력할 수 있습니다.` };
      }
      return { value: Number(text) };
    }
    case "enum":
      if (!rule.values.includes(text)) return { error: `${rule.label}에서 선택할 수 없는 값입니다.` };
      return { value: text };
    case "date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) {
        return { error: `${rule.label}은(는) YYYY-MM-DD 형식으로 입력해 주세요.` };
      }
      return { value: text };
    case "photo":
      if (!isAllowedPhoto(text)) return { error: "사진 주소를 확인해 주세요. 업로더로 올린 사진만 쓸 수 있습니다." };
      return { value: text };
  }
}

function revalidateAll(paths: string[]) {
  paths.forEach((path) => revalidatePath(path));
  revalidatePath("/", "layout");
}

/** 새 행은 브라우저가 만든 uuid로 insert한다(사진 업로드 경로에 같은 id를 쓰기 위해). */
export async function saveRow(input: {
  table: string;
  id: string;
  isNew: boolean;
  values: Record<string, RawValue>;
}): Promise<Result> {
  const denied = await requireAdmin();
  if (denied) return { ok: false, message: denied };
  const config = TABLES[input.table];
  if (!config || !UUID.test(input.id)) return { ok: false, message: "저장할 수 없는 항목입니다." };

  const row: Record<string, unknown> = {};
  for (const [column, rule] of Object.entries(config.fields)) {
    const parsed = parseField(rule, input.values[column]);
    if ("error" in parsed) return { ok: false, message: parsed.error };
    row[column] = parsed.value;
  }
  // NOT NULL + default 컬럼은 비워 두면 기본값으로 저장한다.
  if (row.sort_order === null) row.sort_order = 0;

  const supabase = getServerSupabase();
  if (!supabase) return { ok: false, message: SERVER_ERROR };
  const { data, error } = input.isNew
    ? await supabase.from(input.table).insert({ id: input.id, ...row }).select("id")
    : await supabase.from(input.table).update(row).eq("id", input.id).select("id");
  if (error) {
    console.error(`[admin-crud] ${input.table} 저장 실패:`, error.message);
    if (error.code === "23505") {
      return { ok: false, message: config.duplicateMessage ?? "이미 같은 항목이 있습니다." };
    }
    if (error.code === "42501") return { ok: false, message: DENIED };
    return { ok: false, message: "저장하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  if (!data || data.length === 0) return { ok: false, message: DENIED };
  revalidateAll(config.paths);
  return { ok: true, message: input.isNew ? "추가되었습니다." : "수정되었습니다." };
}

export async function deleteRow(input: { table: string; id: string }): Promise<Result> {
  const denied = await requireAdmin();
  if (denied) return { ok: false, message: denied };
  const config = TABLES[input.table];
  if (!config || !UUID.test(input.id)) return { ok: false, message: "삭제할 수 없는 항목입니다." };

  const supabase = getServerSupabase();
  if (!supabase) return { ok: false, message: SERVER_ERROR };
  const { data, error } = await supabase.from(input.table).delete().eq("id", input.id).select("id");
  if (error) {
    console.error(`[admin-crud] ${input.table} 삭제 실패:`, error.message);
    return { ok: false, message: "삭제하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  if (!data || data.length === 0) return { ok: false, message: DENIED };
  revalidateAll(config.paths);
  return { ok: true, message: "삭제되었습니다." };
}

/** 연혁·행사처럼 브라우저에서 직접 저장하는 화면이 저장 직후 공개 화면 캐시를 비운다. */
export async function revalidateContent(table: string): Promise<Result> {
  const denied = await requireAdmin();
  if (denied) return { ok: false, message: denied };
  const paths = REVALIDATE_ONLY[table] ?? TABLES[table]?.paths;
  if (!paths) return { ok: false, message: "알 수 없는 항목입니다." };
  revalidateAll(paths);
  return { ok: true, message: "반영되었습니다." };
}

// ---------- 수요조사 ----------

export async function saveSurvey(input: {
  id: string;
  isNew: boolean;
  productId: string;
  title: string;
  notes: string;
  sizeOptions: string[];
  /** ISO 문자열 또는 빈 값(마감일 없음) */
  closesAt: string;
  isOpen: boolean;
  /** 운영자가 확인 창에서 승인한 경우에만 true — 연결 상품을 '수요조사 진행중'으로 함께 바꾼다. */
  setProductToSurvey: boolean;
}): Promise<Result> {
  const denied = await requireAdmin();
  if (denied) return { ok: false, message: denied };
  if (!UUID.test(input.id)) return { ok: false, message: "저장할 수 없는 항목입니다." };
  if (!UUID.test(input.productId)) return { ok: false, message: "연결할 상품을 선택해 주세요." };

  const title = input.title.trim();
  if (!title) return { ok: false, message: "제목을 입력해 주세요." };
  if (title.length > 80) return { ok: false, message: "제목은 80자 이하로 입력해 주세요." };
  const notes = input.notes.trim();
  if (notes.length > 600) return { ok: false, message: "안내문은 600자 이하로 입력해 주세요." };

  const sizes = Array.from(
    new Set((Array.isArray(input.sizeOptions) ? input.sizeOptions : []).map((s) => String(s).trim()).filter(Boolean))
  );
  if (sizes.length > 12) return { ok: false, message: "사이즈 옵션은 최대 12개까지 입력할 수 있습니다." };
  if (sizes.some((size) => size.length > 12)) {
    return { ok: false, message: "사이즈 옵션 하나는 12자 이하로 입력해 주세요." };
  }

  let closesAt: string | null = null;
  if (input.closesAt) {
    const time = Date.parse(input.closesAt);
    if (Number.isNaN(time)) return { ok: false, message: "마감일 형식을 확인해 주세요." };
    closesAt = new Date(time).toISOString();
  }

  const supabase = getServerSupabase();
  if (!supabase) return { ok: false, message: SERVER_ERROR };
  const row = {
    product_id: input.productId,
    title,
    notes: notes || null,
    size_options: sizes,
    closes_at: closesAt,
    is_open: input.isOpen === true,
  };
  const { data, error } = input.isNew
    ? await supabase.from("product_surveys").insert({ id: input.id, ...row }).select("id")
    : await supabase.from("product_surveys").update(row).eq("id", input.id).select("id");
  if (error) {
    console.error("[admin-crud] product_surveys 저장 실패:", error.message);
    if (error.code === "23503") return { ok: false, message: "연결한 상품을 찾을 수 없습니다. 굿즈 목록을 확인해 주세요." };
    if (error.code === "42501") return { ok: false, message: DENIED };
    return { ok: false, message: "수요조사를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  if (!data || data.length === 0) return { ok: false, message: DENIED };

  let message = input.isNew ? "수요조사가 만들어졌습니다." : "수요조사가 수정되었습니다.";
  if (input.setProductToSurvey) {
    const product = await supabase
      .from("products")
      .update({ status: "survey" })
      .eq("id", input.productId)
      .select("id");
    if (product.error || !product.data?.length) {
      console.error("[admin-crud] 상품 상태 전환 실패:", product.error?.message);
      message += " 단, 상품 상태를 바꾸지 못했습니다. 굿즈 탭에서 상태를 '수요조사 진행중'으로 직접 바꿔 주세요.";
      revalidateAll(["/shop", "/"]);
      return { ok: false, message };
    }
    message += " 상품 상태도 '수요조사 진행중'으로 바꿨습니다.";
  }
  revalidateAll(["/shop", "/"]);
  return { ok: true, message };
}

/** 목록의 '마감하기 / 다시 열기' 버튼. */
export async function setSurveyOpen(input: { id: string; isOpen: boolean }): Promise<Result> {
  const denied = await requireAdmin();
  if (denied) return { ok: false, message: denied };
  if (!UUID.test(input.id)) return { ok: false, message: "변경할 수 없는 항목입니다." };
  const supabase = getServerSupabase();
  if (!supabase) return { ok: false, message: SERVER_ERROR };
  const { data, error } = await supabase
    .from("product_surveys")
    .update({ is_open: input.isOpen === true })
    .eq("id", input.id)
    .select("id");
  if (error || !data?.length) {
    console.error("[admin-crud] 수요조사 상태 변경 실패:", error?.message);
    return { ok: false, message: error ? "상태를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요." : DENIED };
  }
  revalidateAll(["/shop", "/"]);
  return { ok: true, message: input.isOpen ? "수요조사를 다시 열었습니다." : "수요조사를 마감했습니다." };
}

/** 응답(survey_responses)은 FK on delete cascade로 함께 삭제된다. */
export async function deleteSurvey(input: { id: string }): Promise<Result> {
  const denied = await requireAdmin();
  if (denied) return { ok: false, message: denied };
  if (!UUID.test(input.id)) return { ok: false, message: "삭제할 수 없는 항목입니다." };
  const supabase = getServerSupabase();
  if (!supabase) return { ok: false, message: SERVER_ERROR };
  const { data, error } = await supabase.from("product_surveys").delete().eq("id", input.id).select("id");
  if (error) {
    console.error("[admin-crud] product_surveys 삭제 실패:", error.message);
    return { ok: false, message: "수요조사를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  if (!data?.length) return { ok: false, message: DENIED };
  revalidateAll(["/shop", "/"]);
  return { ok: true, message: "수요조사와 응답을 삭제했습니다." };
}
