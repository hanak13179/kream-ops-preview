begin;
insert into auth.users(id,email) values
 ('a8000000-0000-4000-8000-000000000001','avail-employee@example.invalid'),
 ('a8000000-0000-4000-8000-000000000002','avail-combined-manager@example.invalid'),
 ('a8000000-0000-4000-8000-000000000003','avail-other-store-factory@example.invalid'),
 ('a8000000-0000-4000-8000-000000000004','avail-plain-manager@example.invalid');
insert into public.kream_profiles(user_id,display_name,role,active,access_blocked,store_manager,factory_manager) values
 ('a8000000-0000-4000-8000-000000000001','Avail employee','employee',true,false,false,false),
 ('a8000000-0000-4000-8000-000000000002','Avail combined manager','factory',true,false,true,true),
 ('a8000000-0000-4000-8000-000000000003','Avail factory staff','factory',true,false,false,false),
 ('a8000000-0000-4000-8000-000000000004','Avail plain manager','manager',true,false,false,false)
 on conflict(user_id) do update set role=excluded.role,active=excluded.active,access_blocked=excluded.access_blocked,store_manager=excluded.store_manager,factory_manager=excluded.factory_manager;
insert into public.kream_memberships(user_id,store_id) values
 ('a8000000-0000-4000-8000-000000000001','finch'),('a8000000-0000-4000-8000-000000000002','finch'),('a8000000-0000-4000-8000-000000000003','finch'),('a8000000-0000-4000-8000-000000000004','finch');
select set_config('request.jwt.claim.sub','a8000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select public.kream_team_save_availability('[{"weekday":1,"kind":"none"}]',30,'school',20,false);
reset role;
-- 공장 겸 매장 매니저: 자기 매장 직원 가능 시간이 보여요
select set_config('request.jwt.claim.sub','a8000000-0000-4000-8000-000000000002',true);
set local role authenticated;
do $$begin
 if not exists(select 1 from public.kream_team_availability where user_id='a8000000-0000-4000-8000-000000000001') then raise exception 'FAIL combined manager cannot see staff availability'; end if;
 if not exists(select 1 from public.kream_team_prefs where user_id='a8000000-0000-4000-8000-000000000001') then raise exception 'FAIL combined manager cannot see staff hours'; end if;
end$$;
reset role;
-- 일반 매장 매니저: 자기 매장 직원 가능 시간·휴가가 보여요
select set_config('request.jwt.claim.sub','a8000000-0000-4000-8000-000000000004',true);
set local role authenticated;
do $$begin
 if not exists(select 1 from public.kream_team_availability where user_id='a8000000-0000-4000-8000-000000000001') then raise exception 'FAIL store manager cannot see staff availability'; end if;
end$$;
reset role;
-- 매니저가 아닌 공장 직원: 안 보여요
select set_config('request.jwt.claim.sub','a8000000-0000-4000-8000-000000000003',true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.kream_team_availability where user_id='a8000000-0000-4000-8000-000000000001') then raise exception 'FAIL factory staff saw availability'; end if;
end$$;
reset role;

-- New and cached clients both preserve a valid preferred store.
select set_config('request.jwt.claim.sub','a8000000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$begin
 perform public.kream_team_save_availability('[{"weekday":1,"kind":"none"}]',30,'school',20,false,'finch');
 perform public.kream_team_save_availability('[{"weekday":1,"kind":"all"}]',30,'cached',20,false);
 if (select preferred_store from public.kream_team_prefs where user_id=auth.uid())<>'finch' then raise exception 'FAIL cached client removed preferred store';end if;
 begin perform public.kream_team_save_availability('[]',30,'bad store',20,false,'downtown');raise exception 'FAIL nonmember preferred store accepted';exception when invalid_parameter_value then null;end;
end$$;
reset role;
-- Same manager loses visibility when the employee moves to another store.
update public.kream_memberships set store_id='downtown' where user_id='a8000000-0000-4000-8000-000000000001';
select set_config('request.jwt.claim.sub','a8000000-0000-4000-8000-000000000004',true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.kream_team_availability where user_id='a8000000-0000-4000-8000-000000000001') then raise exception 'FAIL manager sees other store';end if;
end$$;
reset role;

rollback;
