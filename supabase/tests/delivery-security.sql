begin;
insert into auth.users(id,email) values('42000000-0000-4000-8000-000000000001','delivery-driver@example.invalid'),('42000000-0000-4000-8000-000000000002','delivery-store@example.invalid'),('42000000-0000-4000-8000-000000000003','delivery-driver2@example.invalid');
insert into public.kream_profiles(user_id,display_name,role,active) values('42000000-0000-4000-8000-000000000001','Driver','factory',true),('42000000-0000-4000-8000-000000000002','Store','employee',true),('42000000-0000-4000-8000-000000000003','Driver two','factory',true) on conflict(user_id) do update set display_name=excluded.display_name,role=excluded.role,active=excluded.active,access_blocked=false;
set local role anon;
do $$ begin
 begin perform count(*) from public.kream_delivery_runs;raise exception 'FAIL anon read';exception when insufficient_privilege then null;end;
 begin perform public.kream_start_delivery(gen_random_uuid());raise exception 'FAIL anon start';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- 매장 직원은 배달을 시작할 수 없어요
select set_config('request.jwt.claim.sub','42000000-0000-4000-8000-000000000002',true);
set local role authenticated;
do $$ begin
 begin perform public.kream_start_delivery(gen_random_uuid());raise exception 'FAIL store starts delivery';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- 기사: 시작 → 위치 → 끝
select set_config('request.jwt.claim.sub','42000000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$ declare rid uuid:='43000000-0000-4000-8000-000000000001';r jsonb;begin
 if public.kream_start_delivery(rid)<>rid then raise exception 'FAIL start';end if;
 if public.kream_start_delivery(gen_random_uuid())<>rid then raise exception 'FAIL second start should resume the active run';end if;
 perform public.kream_update_delivery(rid,43.7,-79.4,12,3.456);
 perform public.kream_update_delivery(rid,43.71,-79.41,12,2);   -- km는 줄지 않아요
 if (select km from public.kream_delivery_runs where id=rid)<>3.46 then raise exception 'FAIL km went down or not rounded';end if;
 begin perform public.kream_update_delivery(rid,95,0,1,1);raise exception 'FAIL bad lat';exception when invalid_parameter_value then null;end;
 begin perform public.kream_update_delivery(rid,43.7,-79.4,1,-1);raise exception 'FAIL negative km';exception when invalid_parameter_value then null;end;
 begin update public.kream_delivery_runs set km=999 where id=rid;raise exception 'FAIL direct write';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- 다른 기사는 남의 배달을 못 고쳐요
select set_config('request.jwt.claim.sub','42000000-0000-4000-8000-000000000003',true);
set local role authenticated;
do $$ begin
 begin perform public.kream_update_delivery('43000000-0000-4000-8000-000000000001',43.7,-79.4,1,50);raise exception 'FAIL other driver updates';exception when serialization_failure then null;end;
 begin perform public.kream_end_delivery('43000000-0000-4000-8000-000000000001',50);raise exception 'FAIL other driver ends';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- 매장: 배달 중일 때 위치가 보여요
select set_config('request.jwt.claim.sub','42000000-0000-4000-8000-000000000002',true);
set local role authenticated;
do $$ begin
 if (select last_lat from public.kream_delivery_runs where id='43000000-0000-4000-8000-000000000001') is null then raise exception 'FAIL store cannot see active location';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub','42000000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$ declare rid uuid:='43000000-0000-4000-8000-000000000001';r jsonb;r2 jsonb;begin
 r:=public.kream_end_delivery(rid,12.345);
 if (r->>'km')::numeric<>12.35 then raise exception 'FAIL end km %',r;end if;
 r2:=public.kream_end_delivery(rid,99);   -- 재시도해도 같은 결과
 if r2->>'km'<>r->>'km' or r2->>'ended_at'<>r->>'ended_at' then raise exception 'FAIL end retry changed';end if;
 if (select last_lat from public.kream_delivery_runs where id=rid) is not null then raise exception 'FAIL location kept after end';end if;
 begin perform public.kream_update_delivery(rid,43.7,-79.4,1,20);raise exception 'FAIL update after end';exception when serialization_failure then null;end;
 perform public.kream_mark_delivery_logged(rid);
 if (select sheet_logged_at from public.kream_delivery_runs where id=rid) is null then raise exception 'FAIL logged mark';end if;
 if public.kream_start_delivery(gen_random_uuid())=rid then raise exception 'FAIL new run reused ended run';end if;
end $$;
reset role;
-- Blocked or demoted drivers must lose access even while a delivery is active.
update public.kream_profiles set access_blocked=true where user_id='42000000-0000-4000-8000-000000000001';
select set_config('request.jwt.claim.sub','42000000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$ begin
 if exists(select 1 from public.kream_delivery_runs) then raise exception 'FAIL blocked driver can read';end if;
 begin perform public.kream_start_delivery(gen_random_uuid());raise exception 'FAIL blocked start';exception when insufficient_privilege then null;end;
 begin perform public.kream_update_delivery('43000000-0000-4000-8000-000000000001',43.7,-79.4,1,1);raise exception 'FAIL blocked update';exception when insufficient_privilege then null;end;
 begin perform public.kream_end_delivery('43000000-0000-4000-8000-000000000001',1);raise exception 'FAIL blocked end';exception when insufficient_privilege then null;end;
end $$;
reset role;
update public.kream_profiles set access_blocked=false where user_id='42000000-0000-4000-8000-000000000001';
-- 끝난 배달 기록은 매장 직원에게 안 보여요
select set_config('request.jwt.claim.sub','42000000-0000-4000-8000-000000000002',true);
set local role authenticated;
do $$ begin
 if exists(select 1 from public.kream_delivery_runs where id='43000000-0000-4000-8000-000000000001') then raise exception 'FAIL store reads finished run';end if;
end $$;
reset role;
rollback;
