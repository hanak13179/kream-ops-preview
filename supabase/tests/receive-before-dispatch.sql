begin;
-- 3호점 직원이 공장 확정 전 발주를 보고, 입고를 시작하면 공장 저장 수량으로 출고가 확정돼요. 미들랜드는 안 돼요.
insert into auth.users(id,email) values('a9000000-0000-4000-8000-000000000001','early-staff@example.invalid'),('a9000000-0000-4000-8000-000000000002','early-factory@example.invalid');
insert into public.kream_profiles(user_id,display_name,role,active,access_blocked) values
 ('a9000000-0000-4000-8000-000000000001','Early staff','employee',true,false),('a9000000-0000-4000-8000-000000000002','Early factory','factory',true,false)
 on conflict(user_id) do update set role=excluded.role,active=true,access_blocked=false;
insert into public.kream_memberships(user_id,store_id) values('a9000000-0000-4000-8000-000000000001','richmond-hill') on conflict do nothing;
do $$declare p text;o uuid:='a9000000-0000-4000-8000-0000000000a1';m uuid:='a9000000-0000-4000-8000-0000000000a2';begin
 select id into p from public.kream_catalog where active and not archived limit 1;
 insert into public.kream_orders(id,store_id,delivery_date,status,created_by) values(o,'richmond-hill',(now() at time zone 'America/Toronto')::date,'submitted','a9000000-0000-4000-8000-000000000001');
 insert into public.kream_order_items(order_id,product_id,name_ko,name_en,order_unit,quantity) values(o,p,'테스트','Test','EA',6);
 insert into public.kream_workflow_checks(workflow,order_id,product_id,basis_quantity,source_version,quantity,checked,updated_by) values('dispatch',o,p,6,'0:',4,false,'a9000000-0000-4000-8000-000000000002');
 insert into public.kream_orders(id,store_id,delivery_date,status,created_by) values(m,'midland',(now() at time zone 'America/Toronto')::date,'submitted','a9000000-0000-4000-8000-000000000001');
end$$;
select set_config('request.jwt.claim.sub','a9000000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$begin
 if (select quantity from public.kream_store_pending_dispatch('richmond-hill') where order_id='a9000000-0000-4000-8000-0000000000a1')<>4 then raise exception 'FAIL store does not see factory saved quantity'; end if;
 perform public.kream_store_start_receiving('a9000000-0000-4000-8000-0000000000a1');
 begin perform public.kream_store_pending_dispatch('midland'); raise exception 'FAIL midland allowed'; exception when insufficient_privilege then null; end;
end$$;
reset role;
do $$begin
 if (select dispatch_finalized_at from public.kream_orders where id='a9000000-0000-4000-8000-0000000000a1') is null then raise exception 'FAIL dispatch not finalized'; end if;
 if (select sum(di.quantity) from public.kream_dispatch_items di join public.kream_dispatches d on d.id=di.dispatch_id where d.order_id='a9000000-0000-4000-8000-0000000000a1')<>4 then raise exception 'FAIL dispatch quantity'; end if;
end$$;
rollback;
