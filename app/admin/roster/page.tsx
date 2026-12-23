"use client";

import CrudManager, { type CrudField } from "../CrudManager";

const FIELDS: CrudField[] = [
  {
    name: "season",
    label: "시즌",
    kind: "text",
    required: true,
    maxLength: 4,
    defaultValue: String(new Date().getFullYear()),
    placeholder: "2026",
    width: 110,
  },
  { name: "number", label: "등번호", kind: "int", maxLength: 3, width: 110 },
  { name: "name_ko", label: "이름(한글)", kind: "text", required: true, maxLength: 40, width: 180 },
  { name: "name_en", label: "이름(영문)", kind: "text", maxLength: 60, width: 200 },
  { name: "joined", label: "입부 시기", kind: "text", maxLength: 20, placeholder: "예: 24 FALL", width: 150 },
  { name: "birth_date", label: "생년월일", kind: "date", width: 180 },
  {
    name: "positions",
    label: "포지션 (쉼표로 구분)",
    kind: "csv",
    placeholder: "예: P, SS",
  },
  { name: "is_captain", label: "주장으로 지정", kind: "checkbox" },
  {
    name: "sort_order",
    label: "정렬 순서",
    kind: "int",
    maxLength: 4,
    defaultValue: "0",
    help: "등번호가 같거나 없을 때만 쓰입니다. 보통 0으로 둡니다.",
    width: 130,
  },
  {
    name: "photo_url",
    label: "선수 사진",
    kind: "photo",
    uploadFolder: "roster",
    uploadMode: "portrait",
    help: "업로드한 뒤 아래 저장 버튼을 눌러야 반영됩니다.",
  },
];

export default function AdminRosterPage() {
  return (
    <CrudManager
      table="roster_members"
      heading={["로스터", "관리"]}
      intro="/players에 표시되는 선수 명단입니다. 새 시즌에는 시즌 칸에 새 연도를 넣어 선수를 추가합니다. 같은 시즌에는 같은 등번호를 두 번 쓸 수 없습니다."
      noun="선수"
      fields={FIELDS}
      orderBy={[
        { column: "season", ascending: false },
        { column: "number", ascending: true },
        { column: "sort_order", ascending: true },
      ]}
      filterField={{ name: "season", label: "시즌" }}
      rowTitle={(row) => `${row.number != null ? `#${row.number} ` : ""}${row.name_ko}`}
      rowBadges={(row) => (row.is_captain ? ["주장"] : [])}
      rowMeta={(row) => `${row.season} 시즌${row.joined ? ` · ${row.joined}` : ""}`}
      thumbnail={(row) => (row.photo_url as string | null) ?? null}
    />
  );
}
