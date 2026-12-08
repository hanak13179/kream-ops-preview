begin;
-- 계정 관리자는 공장 초대·권한 바꾸기 가능, 일반 매장 매니저는 자기 매장 직원 초대만. 초대한 이메일로 가입·인증하면 자동으로 들어와요.
insert into auth.users(id,email,email_confirmed_at) values
 ('ab000000-0000-4000-8000-000000000001','acct-admin@example.invalid',now()),
 ('ab000000-0000-4000-8000-000000000002','plain-manager@example.invalid',now()),
 ('ab000000-0000-4000-8000-000000000003','existing-staff@example.invalid',now());
insert into public.kream_profiles(user_id,display_name,role,active,account_admin) values
 ('ab000000-0000-4000-8000-000000000001','Admin','manager',true,true),('ab000000-0000-4000-8000-000000000002','Mgr','manager',true,false)
 on conflict(user_id) do update set role=excluded.role,active=true,account_admin=excluded.account_admin;
insert into public.kream_memberships(user_id,store_id) values('ab000000-0000-4000-8000-000000000001','finch'),('ab000000-0000-4000-8000-000000000002','finch') on conflict do nothing;
select set_config('request.jwt.claim.sub','ab000000-0000-4000-8000-000000000002',true);
set local role authenticated;
do $$begin
 begin perform public.kream_invite_access('x@example.invalid',array['factory'],'employee'); raise exception 'FAIL manager invited to factory'; exception when insufficient_privilege then null; end;
 if public.kream_invite_access('new-person@example.invalid',array['finch'],'employee')<>'invited' then raise exception 'FAIL invite'; end if;
 begin update public.kream_profiles set account_admin=true where user_id=auth.uid(); raise exception 'FAIL self promote'; exception when insufficient_privilege then null; end;
end$$;
reset role;
select set_config('request.jwt.claim.sub','ab000000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$begin
 if public.kream_invite_access('existing-staff@example.invalid',array['finch','factory'],'employee')<>'applied' then raise exception 'FAIL apply existing'; end if;
end$$;
reset role;
do $$begin
 if (select role from public.kream_profiles where user_id='ab000000-0000-4000-8000-000000000003')<>'factory' then raise exception 'FAIL factory role'; end if;
 if not exists(select 1 from public.kream_memberships where user_id='ab000000-0000-4000-8000-000000000003' and store_id='finch') then raise exception 'FAIL membership'; end if;
end$$;
-- 초대받은 이메일로 가입 → 인증되면 자동
insert into auth.users(id,email) values('ab000000-0000-4000-8000-000000000004','new-person@example.invalid');
update auth.users set email_confirmed_at=now() where id='ab000000-0000-4000-8000-000000000004';
do $$begin
 if not exists(select 1 from public.kream_memberships where user_id='ab000000-0000-4000-8000-000000000004' and store_id='finch') then raise exception 'FAIL invite on confirm'; end if;
 if not (select active from public.kream_profiles where user_id='ab000000-0000-4000-8000-000000000004') then raise exception 'FAIL active'; end if;
end$$;
rollback;
