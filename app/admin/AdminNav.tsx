"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase-browser";

const LINKS = [
  { href: "/admin", label: "DASHBOARD" },
  { href: "/admin/timeline", label: "연혁" },
  { href: "/admin/events", label: "행사" },
  { href: "/admin/roster", label: "로스터" },
  { href: "/admin/awards", label: "어워즈" },
  { href: "/admin/hof", label: "명예의 전당" },
  { href: "/admin/products", label: "굿즈" },
  { href: "/admin/survey", label: "수요조사" },
  { href: "/admin/games", label: "경기 상태" },
  { href: "/admin/members", label: "운영진" },
  { href: "/admin/settings", label: "설정" },
];

export default function AdminNav() {
  const pathname = usePathname();
  const router = useRouter();

  if (pathname === "/admin/login") return null;

  async function handleLogout() {
    const supabase = getBrowserSupabase();
    if (supabase) await supabase.auth.signOut();
    router.push("/admin/login");
    router.refresh();
  }

  return (
    <div
      className="tabs"
      style={{ alignItems: "center", justifyContent: "space-between" }}
    >
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={`tab${pathname === l.href ? " active" : ""}`}
          >
            {l.label}
          </Link>
        ))}
      </div>
      <button type="button" className="tab" onClick={handleLogout}>
        로그아웃
      </button>
    </div>
  );
}
