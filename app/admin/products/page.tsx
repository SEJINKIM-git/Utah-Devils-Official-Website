"use client";

import CrudManager, { type CrudField, type Row } from "../CrudManager";
import { getBrowserSupabase } from "@/lib/supabase-browser";

const TYPES = [
  { value: "giveaway", label: "배포용" },
  { value: "apparel", label: "의류" },
];

const STATUSES = [
  { value: "planning", label: "기획중" },
  { value: "survey", label: "수요조사 진행중" },
  { value: "ordered", label: "업체 주문 완료" },
  { value: "distributing", label: "배포중" },
  { value: "closed", label: "종료" },
];

const FIELDS: CrudField[] = [
  { name: "name", label: "상품명", kind: "text", required: true, maxLength: 60 },
  { name: "type", label: "종류", kind: "select", required: true, options: TYPES, defaultValue: "apparel", width: 160 },
  {
    name: "status",
    label: "상태",
    kind: "select",
    required: true,
    options: STATUSES,
    defaultValue: "planning",
    width: 220,
  },
  { name: "season", label: "시즌", kind: "text", maxLength: 20, placeholder: "예: 2026", width: 130 },
  {
    name: "price_estimate",
    label: "예상 가격 (원)",
    kind: "int",
    maxLength: 7,
    placeholder: "숫자만",
    width: 160,
  },
  { name: "description", label: "설명", kind: "textarea", maxLength: 400 },
  {
    name: "photo_urls",
    label: "사진",
    kind: "photos",
    uploadFolder: "products",
    uploadMode: "event",
    help: "첫 번째 사진이 대표 사진입니다. 업로드한 뒤 아래 저장 버튼을 눌러야 반영됩니다.",
  },
];

function label(options: { value: string; label: string }[], value: unknown) {
  return options.find((option) => option.value === value)?.label ?? String(value ?? "");
}

/** 연결된 수요조사가 있으면 개수(와 응답 수)를 보여주고 한 번 더 확인한다. */
async function confirmProductDelete(row: Row) {
  const supabase = getBrowserSupabase();
  if (!supabase) return false;
  const { data: surveys, error } = await supabase.from("product_surveys").select("id").eq("product_id", row.id);
  if (error) {
    window.alert("연결된 수요조사를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    return false;
  }
  if (!surveys || surveys.length === 0) return true;
  const { count } = await supabase
    .from("survey_responses")
    .select("id", { count: "exact", head: true })
    .in("survey_id", surveys.map((survey) => survey.id));
  return window.confirm(
    `이 상품에는 수요조사 ${surveys.length}개와 신청 응답 ${count ?? 0}건이 연결되어 있습니다.\n` +
      "상품을 삭제하면 수요조사와 응답(이름·학번·연락처)이 모두 함께 삭제됩니다.\n\n정말 삭제할까요?"
  );
}

export default function AdminProductsPage() {
  return (
    <CrudManager
      table="products"
      heading={["굿즈", "관리"]}
      intro="/shop에 표시되는 굿즈를 등록·수정·삭제합니다. 신청을 받으려면 상품을 등록한 뒤 '수요조사' 탭에서 수요조사를 만드세요."
      noun="굿즈"
      fields={FIELDS}
      orderBy={[{ column: "created_at", ascending: false }]}
      rowTitle={(row) => String(row.name)}
      rowBadges={(row) => [label(TYPES, row.type), label(STATUSES, row.status)]}
      rowMeta={(row) => `등록일 ${String(row.created_at ?? "").slice(0, 10)}`}
      thumbnail={(row) => (Array.isArray(row.photo_urls) ? (row.photo_urls[0] as string) ?? null : null)}
      confirmDelete={confirmProductDelete}
    />
  );
}
