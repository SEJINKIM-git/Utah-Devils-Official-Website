"use client";

import CrudManager, { type CrudField } from "../CrudManager";

const AWARD_TYPES = [
  { value: "MVP", label: "MVP" },
  { value: "BEST_BATTER", label: "BEST BATTER (타격상)" },
  { value: "BEST_PITCHER", label: "BEST PITCHER (투수상)" },
  { value: "MOST_IMPROVED", label: "MOST IMPROVED (기량발전상)" },
  { value: "ROOKIE", label: "ROOKIE (신인상)" },
  { value: "MANAGER", label: "MANAGER (매니저상)" },
];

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
  { name: "award_type", label: "부문", kind: "select", required: true, options: AWARD_TYPES, defaultValue: "MVP", width: 280 },
  { name: "player_name", label: "수상자 이름", kind: "text", required: true, maxLength: 40, width: 180 },
  { name: "player_name_en", label: "수상자 영문명", kind: "text", maxLength: 60, width: 200 },
  { name: "player_number", label: "등번호", kind: "int", maxLength: 3, width: 110 },
  {
    name: "photo_url",
    label: "수상자 사진",
    kind: "photo",
    uploadFolder: "awards",
    uploadMode: "portrait",
    help: "업로드한 뒤 아래 저장 버튼을 눌러야 반영됩니다.",
  },
];

export default function AdminAwardsPage() {
  return (
    <CrudManager
      table="season_awards"
      heading={["어워즈", "관리"]}
      intro="/archive AWARDS에 표시되는 시즌별 수상자입니다. 한 시즌의 한 부문에는 수상자를 한 명만 등록할 수 있습니다."
      noun="수상자"
      fields={FIELDS}
      orderBy={[
        { column: "season", ascending: false },
        { column: "award_type", ascending: true },
      ]}
      filterField={{ name: "season", label: "시즌" }}
      rowTitle={(row) => `${row.player_name}${row.player_number != null ? ` #${row.player_number}` : ""}`}
      rowBadges={(row) => [String(row.award_type).replaceAll("_", " ")]}
      rowMeta={(row) => `${row.season} 시즌`}
      thumbnail={(row) => (row.photo_url as string | null) ?? null}
    />
  );
}
