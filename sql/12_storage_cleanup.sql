-- ============================================================
-- 12. Storage 보안 정리 (Phase 8 Part C)
-- ✅ 2026-12-24 운영 DB 적용 완료 (마이그레이션: security_cleanup_rls_and_storage).
--    적용 후 운영 DB의 정책 이름·내용이 이 파일과 일치함을 확인했다.
--    다시 실행해도 같은 이름을 drop 후 재생성하므로 중복 정책이 생기지 않는다.
-- 실행: Supabase 대시보드 → SQL Editor에 이 파일 전체를 붙여넣고 Run.
-- 재실행해도 안전하다(drop policy if exists 후 재생성).
-- 전체가 하나의 트랜잭션이라 중간에 실패하면 아무것도 바뀌지 않는다.
--
-- 배경
--   사진 버킷(official-site)에 "로그인만 하면 누구나" 사진을 덮어쓰거나 지울 수 있는
--   옛 정책 2개가 남아 있었다. 승인된 운영진(is_approved_admin())만 가능하도록 정리한다.
--
-- 유지하는 정책 (건드리지 않음)
--   "public read official-site"    — 방문자 사진 보기
--   "admin upload official-site"   — 운영진 업로드 (is_approved_admin)
--   "admin replace official-site"  — 운영진 덮어쓰기 (is_approved_admin)
-- ============================================================

begin;

-- 1) 삭제 권한: 운영진 전용 정책을 "먼저" 추가한다.
drop policy if exists "admin remove official-site" on storage.objects;
create policy "admin remove official-site"
  on storage.objects for delete to authenticated
  using (bucket_id = 'official-site' and public.is_approved_admin());

-- 2) 옛 using (bucket_id = 'official-site') 정책 삭제.
--    update 는 "admin replace official-site" 가 이미 운영진 전용으로 담당한다.
drop policy if exists "admin update official-site" on storage.objects;
drop policy if exists "admin delete official-site" on storage.objects;

commit;

-- ============================================================
-- 검증 (commit 뒤에 실행됨 — 결과 표를 확인한다)
-- ============================================================

-- [검증 1] official-site 버킷의 쓰기 정책 중 is_approved_admin() 이 없는 것. → 0행이어야 한다.
select policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
  and cmd <> 'SELECT'
  and (coalesce(qual, '') like '%official-site%' or coalesce(with_check, '') like '%official-site%')
  and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) not like '%is_approved_admin()%';

-- [검증 2] 남아 있어야 하는 정책 4개. → 아래 4행이어야 한다.
--   admin remove official-site  (DELETE)
--   admin replace official-site (UPDATE)
--   admin upload official-site  (INSERT)
--   public read official-site   (SELECT)
select policyname, cmd
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
order by policyname;
