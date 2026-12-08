-- 확인: account-admin-invites.sql, add-taemin-factory.sql 적용 후
select p.role='factory' as is_factory,
 exists(select 1 from public.kream_memberships m where m.user_id=p.user_id and m.store_id='finch') as keeps_finch,
 p.active as active
from public.kream_profiles p join auth.users u on u.id=p.user_id
where lower(u.email)='tmlee9480@gmail.com';
-- 기대값: true, true, true
