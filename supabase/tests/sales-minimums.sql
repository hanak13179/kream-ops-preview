begin;
insert into auth.users(id,email) values('a8100000-0000-4000-8000-000000000001','sales-manager-test@example.invalid'),('a8100000-0000-4000-8000-000000000002','sales-staff-test@example.invalid');
insert into public.kream_profiles(user_id,display_name,role,active,access_blocked,factory_manager) values
('a8100000-0000-4000-8000-000000000001','Test factory manager','factory',true,false,true),
('a8100000-0000-4000-8000-000000000002','Test employee','employee',true,false,false)
on conflict(user_id) do update set role=excluded.role,active=excluded.active,access_blocked=excluded.access_blocked,factory_manager=excluded.factory_manager;
insert into public.kream_memberships(user_id,store_id) values('a8100000-0000-4000-8000-000000000002','finch');
set local role anon;
do $$begin
 begin perform public.kream_sales_minimums('finch',current_date+1);raise exception 'FAIL anonymous sales read';exception when insufficient_privilege then null;end;
end$$;
reset role;
select set_config('request.jwt.claim.sub','a8100000-0000-4000-8000-000000000002',true);
set local role authenticated;
do $$begin
 perform public.kream_sales_minimums('finch',current_date+1);
 begin perform public.kream_sales_minimums('downtown',current_date+1);raise exception 'FAIL other store sales read';exception when insufficient_privilege then null;end;
end$$;
reset role;
select set_config('request.jwt.claim.sub','a8100000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$begin
 perform public.kream_sales_minimums('downtown',current_date+1);
 perform public.kream_sales_minimums('richmond-hill',current_date+1);
 perform public.kream_sales_minimums('finch',current_date+1);
end$$;
reset role;
update public.kream_profiles set access_blocked=true where user_id='a8100000-0000-4000-8000-000000000001';
set local role authenticated;
do $$begin
 begin perform public.kream_sales_minimums('finch',current_date+1);raise exception 'FAIL blocked manager sales read';exception when insufficient_privilege then null;end;
end$$;
reset role;
rollback;
