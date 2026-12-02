-- 매장 매니저가 직원 가능 시간을 볼 수 있게: 공장 겸 매장 매니저(role='factory' + store_manager)도 그 매장 팀 매니저예요.
-- 앱(staff/team.mjs)의 매니저 기준(최종관리자·매니저·총괄 매니저·매장 매니저 겸 공장)과 같게 맞춰요.
create or replace function kream_private.team_manager(s text) returns boolean language sql stable security definer set search_path='' as $$
 select kream_private.team_active() and kream_private.is_team_store(s) and (
  kream_private.can_manage_store(s)
  or exists(select 1 from public.kream_profiles p
   join public.kream_memberships m on m.user_id=p.user_id and m.store_id=s
   where p.user_id=auth.uid() and p.active and not coalesce(p.access_blocked,false)
    and p.role='factory' and coalesce(p.store_manager,false))
 )
$$;
revoke all on function kream_private.team_manager(text) from public,anon;
grant execute on function kream_private.team_manager(text) to authenticated;

-- 시트 'Availability' 탭: kream-team-sheet 서버 함수(service_role)가 1·3·4호점 직원 가능 시간을 읽어요.
grant select on public.kream_team_availability,public.kream_team_prefs to service_role;

-- 가능 시간·원하는 시간·휴가 읽기: "그 사람이 속한 매장의 매니저"인지 서버 안에서 확인해요.
-- 예전 정책은 kream_memberships를 읽는 사람 권한으로 확인해서, 매니저가 다른 직원의 소속을 못 읽으면
-- 본인 것만 보였어요 (매니저 화면에 직원들이 전부 '언제든'으로 보이던 문제).
create or replace function kream_private.team_manages_user(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.kream_memberships m where m.user_id=target and kream_private.team_manager(m.store_id))
$$;
revoke all on function kream_private.team_manages_user(uuid) from public,anon;
grant execute on function kream_private.team_manages_user(uuid) to authenticated;
drop policy if exists team_availability_read on public.kream_team_availability;
create policy team_availability_read on public.kream_team_availability for select to authenticated using(kream_private.team_active() and (user_id=auth.uid() or kream_private.team_manages_user(user_id)));
drop policy if exists team_prefs_read on public.kream_team_prefs;
create policy team_prefs_read on public.kream_team_prefs for select to authenticated using(kream_private.team_active() and (user_id=auth.uid() or kream_private.team_manages_user(user_id)));
drop policy if exists team_time_off_read on public.kream_team_time_off;
create policy team_time_off_read on public.kream_team_time_off for select to authenticated using(kream_private.team_active() and (user_id=auth.uid() or kream_private.team_manages_user(user_id)));
