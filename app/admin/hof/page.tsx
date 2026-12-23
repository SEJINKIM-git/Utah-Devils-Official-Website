"use client";

import CrudManager, { type CrudField } from "../CrudManager";

const CATEGORIES = [
  { value: "batter", label: "타자 (batter)" },
  { value: "pitcher", label: "투수 (pitcher)" },
  { value: "manager", label: "매니저 (manager)" },
  { value: "faculty", label: "교직원 (faculty)" },
];

const FIELDS: CrudField[] = [
  { name: "name_ko", label: "이름(한글)", kind: "text", required: true, maxLength: 40, width: 180 },
  { name: "name_en", label: "이름(영문)", kind: "text", required: true, maxLength: 60, width: 220 },
  {
    name: "inducted_year",
    label: "헌액 연도",
    kind: "int",
    required: true,
    maxLength: 4,
    defaultValue: String(new Date().getFullYear()),
    width: 130,
  },
  { name: "hof_category", label: "구분", kind: "select", options: CATEGORIES, emptyOption: "(선택 안 함)", width: 200 },
  { name: "number", label: "등번호", kind: "int", maxLength: 3, width: 110 },
  { name: "birth_date", label: "생년월일", kind: "date", width: 180 },
  { name: "active_period", label: "활동 기간", kind: "text", maxLength: 80, placeholder: "예: 2022 Spring - 2024 Spring" },
  {
    name: "roles",
    label: "역할 (한 줄 = 한 항목)",
    kind: "lines",
    placeholder: "2023 Fall - 2024 Spring | Head Manager",
  },
  {
    name: "achievements",
    label: "업적 (한 줄 = 한 항목)",
    kind: "lines",
    placeholder: "2023 Season MVP",
  },
  { name: "hof_points", label: "HOF 포인트", kind: "decimal", maxLength: 8, placeholder: "없으면 비워 두기", width: 170 },
  {
    name: "sort_order",
    label: "정렬 순서",
    kind: "int",
    maxLength: 4,
    defaultValue: "0",
    help: "같은 헌액 연도 안에서 작은 숫자가 먼저 나옵니다.",
    width: 130,
  },
  {
    name: "photo_url",
    label: "헌액자 사진",
    kind: "photo",
    uploadFolder: "hof",
    uploadMode: "portrait",
    help: "업로드한 뒤 아래 저장 버튼을 눌러야 반영됩니다.",
  },
];

export default function AdminHallOfFamePage() {
  return (
    <CrudManager
      table="hall_of_fame"
      heading={["명예의 전당", "관리"]}
      intro="/archive HALL OF FAME에 표시되는 헌액자입니다. 구분을 '교직원'으로 하면 Faculty 영역에 표시됩니다."
      noun="헌액자"
      fields={FIELDS}
      orderBy={[
        { column: "inducted_year", ascending: false },
        { column: "sort_order", ascending: true },
      ]}
      rowTitle={(row) => `${row.name_ko}${row.name_ko !== row.name_en ? ` (${row.name_en})` : ""}`}
      rowBadges={(row) => (row.hof_category ? [String(row.hof_category)] : [])}
      rowMeta={(row) => `${row.inducted_year} 헌액`}
      thumbnail={(row) => (row.photo_url as string | null) ?? null}
    />
  );
}
