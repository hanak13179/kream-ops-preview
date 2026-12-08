-- 태민씨 (Tm, tmlee9480@gmail.com) 공장 추가
-- 먼저 account-admin-invites.sql 을 적용한 뒤 이 파일을 실행해 주세요.
-- 4호점(Finch) 근무는 그대로 두고 공장을 더해요 (역할: 공장).
-- 여러 번 실행해도 결과는 같아요.
do $$
declare tm uuid; owner_id uuid;
begin
 select id into tm from auth.users where lower(email)='tmlee9480@gmail.com' and deleted_at is null;
 if tm is null then raise notice 'Tm 계정을 찾지 못했어요'; return; end if;
 select user_id into owner_id from public.kream_profiles where role='owner' order by user_id limit 1;
 if not kream_private.apply_access_invite(tm, array['factory','finch'], 'employee_factory', owner_id) then
  raise notice 'Tm 계정은 보호된 계정이라 바꾸지 않았어요';
 end if;
end$$;
