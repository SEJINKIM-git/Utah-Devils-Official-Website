-- ============================================================
-- 11. 보안 정리 (Phase 8 Part C)
-- ✅ 2026-12-24 운영 DB 적용 완료 (마이그레이션: security_cleanup_rls_and_storage).
--    적용 후 운영 DB의 정책 이름·내용이 이 파일과 일치함을 확인했다.
--    다시 실행해도 같은 이름을 drop 후 재생성하므로 중복 정책이 생기지 않는다.
-- 실행: Supabase 대시보드 → SQL Editor에 이 파일 전체를 붙여넣고 Run.
-- 시점: 굿즈·수요조사 관리 화면 배포와 같은 시점. 수요조사를 공개하기 전에 반드시 실행한다.
-- 재실행해도 안전하다(drop ... if exists 후 재생성, revoke는 여러 번 실행해도 무해).
-- 전체가 하나의 트랜잭션이라 중간에 실패하면 아무것도 바뀌지 않는다.
--
-- 배경
--   sql/08 에서 "승인된 운영진만 쓰기(is_approved_admin())" 정책을 추가했지만,
--   그 전에 만든 using (true) 정책이 운영 DB에 다른 이름으로 남아 있었다.
--   RLS 정책은 OR로 합쳐지므로, 로그인만 하면 운영진이 아니어도
--   콘텐츠를 고치고 수요조사 응답(이름·학번·연락처)을 읽을 수 있는 상태였다.
--
-- ⚠️ 분석 플랫폼 소유 테이블(games, players, batting_stats, pitching_stats)은 건드리지 않는다.
-- ⚠️ survey_responses 의 "anyone can submit survey response"(방문자 신청) 정책은 그대로 둔다.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1) product_surveys: 운영진 쓰기 정책을 "먼저" 추가한 뒤 옛 정책을 지운다.
--    (읽기 정책 "public read surveys" 는 그대로 — /shop 이 읽는다)
-- ------------------------------------------------------------
drop policy if exists "admin write product_surveys" on public.product_surveys;
create policy "admin write product_surveys"
  on public.product_surveys for all to authenticated
  using (public.is_approved_admin()) with check (public.is_approved_admin());

drop policy if exists "admin write surveys" on public.product_surveys;

-- ------------------------------------------------------------
-- 2) survey_responses: 수정·삭제를 운영진 전용으로 새로 만들고,
--    using (true) 읽기·수정·삭제 정책 3개를 지운다.
--    읽기는 sql/08 의 "admin read survey_responses"(is_approved_admin) 가 계속 담당한다.
-- ------------------------------------------------------------
drop policy if exists "admin read survey_responses" on public.survey_responses;
create policy "admin read survey_responses"
  on public.survey_responses for select to authenticated
  using (public.is_approved_admin());

drop policy if exists "admin update survey_responses" on public.survey_responses;
create policy "admin update survey_responses"
  on public.survey_responses for update to authenticated
  using (public.is_approved_admin()) with check (public.is_approved_admin());

drop policy if exists "admin delete survey_responses" on public.survey_responses;
create policy "admin delete survey_responses"
  on public.survey_responses for delete to authenticated
  using (public.is_approved_admin());

drop policy if exists "admin read responses" on public.survey_responses;
drop policy if exists "admin manage responses" on public.survey_responses;
drop policy if exists "admin delete responses" on public.survey_responses;

-- ------------------------------------------------------------
-- 3) 콘텐츠 테이블: 옛 using (true) 쓰기 정책 삭제.
--    각 테이블에는 sql/08·09 의 "admin write <테이블명>"(is_approved_admin) 정책이
--    이미 있다. 혹시 없는 환경을 대비해 먼저 다시 만들어 둔다.
-- ------------------------------------------------------------
drop policy if exists "admin write timeline_events" on public.timeline_events;
create policy "admin write timeline_events"
  on public.timeline_events for all to authenticated
  using (public.is_approved_admin()) with check (public.is_approved_admin());
drop policy if exists "admin write timeline" on public.timeline_events;

drop policy if exists "admin write archive_events" on public.archive_events;
create policy "admin write archive_events"
  on public.archive_events for all to authenticated
  using (public.is_approved_admin()) with check (public.is_approved_admin());
drop policy if exists "admin write archive" on public.archive_events;

drop policy if exists "admin write roster_members" on public.roster_members;
create policy "admin write roster_members"
  on public.roster_members for all to authenticated
  using (public.is_approved_admin()) with check (public.is_approved_admin());
drop policy if exists "admin write roster" on public.roster_members;
drop policy if exists "roster_members authenticated write" on public.roster_members;

drop policy if exists "admin write season_awards" on public.season_awards;
create policy "admin write season_awards"
  on public.season_awards for all to authenticated
  using (public.is_approved_admin()) with check (public.is_approved_admin());
drop policy if exists "admin write awards" on public.season_awards;

drop policy if exists "admin write hall_of_fame" on public.hall_of_fame;
create policy "admin write hall_of_fame"
  on public.hall_of_fame for all to authenticated
  using (public.is_approved_admin()) with check (public.is_approved_admin());
drop policy if exists "admin write hof" on public.hall_of_fame;

-- ------------------------------------------------------------
-- 4) 함수 실행 권한 회수
--    create_member_profile(): auth.users 의 트리거(on_auth_user_created_member_profile)가
--      쓰는 함수라 삭제하지 않는다. 트리거는 실행 권한과 무관하게 동작하므로
--      직접 호출 권한만 회수한다.
--    is_approved_admin(): 이 함수를 쓰는 RLS 정책은 전부 "to authenticated" 이므로
--      anon 의 실행 권한을 회수해도 정책이 깨지지 않는다. authenticated 는 유지한다.
-- ------------------------------------------------------------
revoke execute on function public.create_member_profile() from public, anon, authenticated;

revoke execute on function public.is_approved_admin() from public, anon;
grant execute on function public.is_approved_admin() to authenticated;

commit;

-- ============================================================
-- 검증 (commit 뒤에 실행됨 — 결과 표를 확인한다)
-- ============================================================

-- [검증 1] 대상 테이블에 조건이 true 인 쓰기 정책이 남아 있는지. → 0행이어야 한다.
--   (방문자 신청용 INSERT 정책은 with_check 가 조건식이라 여기에 걸리지 않는다)
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'timeline_events', 'archive_events', 'roster_members', 'season_awards',
    'hall_of_fame', 'products', 'product_surveys', 'survey_responses',
    'site_settings', 'site_content'
  )
  and cmd <> 'SELECT'
  and (qual = 'true' or with_check = 'true');

-- [검증 2] survey_responses 를 조건 없이 읽을 수 있는 정책이 남아 있는지. → 0행이어야 한다.
select policyname, cmd, roles, qual
from pg_policies
where schemaname = 'public' and tablename = 'survey_responses'
  and cmd = 'SELECT' and qual = 'true';

-- [검증 3] 함수 실행 권한. 기대값:
--   create_member_profile → anon=false, authenticated=false
--   is_approved_admin     → anon=false, authenticated=true
select p.proname as function_name,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('create_member_profile', 'is_approved_admin');

-- [검증 4] 신규 계정 자동 등록 트리거가 그대로 있는지. → 1행이어야 한다.
select tgname from pg_trigger
where tgname = 'on_auth_user_created_member_profile' and not tgisinternal;
