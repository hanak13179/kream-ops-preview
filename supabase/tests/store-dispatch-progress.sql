begin;
-- 3호점 직원, 1호점 직원, 공장 직원
insert into auth.users(id,email) values('44000000-0000-4000-8000-000000000001','sdp-rh@example.invalid'),('44000000-0000-4000-8000-000000000002','sdp-dt@example.invalid'),('44000000-0000-4000-8000-000000000003','sdp-factory@example.invalid');
insert into public.kream_profiles(user_id,display_name,role,active) values('44000000-0000-4000-8000-000000000001','RH','employee',true),('44000000-0000-4000-8000-000000000002','DT','employee',true),('44000000-0000-4000-8000-000000000003','Factory','factory',true);
insert into public.kream_store_access(user_id,store_id) values('44000000-0000-4000-8000-000000000001','richmond-hill'),('44000000-0000-4000-8000-000000000002','downtown');
-- 오늘 납품 발주 (우유 4, 티라미수 5, 치즈케이크 6) + 내일 발주
insert into public.kream_orders(id,store_id,delivery_date,status) values('45000000-0000-4000-8000-000000000001','richmond-hill',(now() at time zone 'America/Toronto')::date,'submitted'),('45000000-0000-4000-8000-000000000002','richmond-hill',(now() at time zone 'America/Toronto')::date+1,'submitted');
insert into public.kream_order_items(order_id,product_id,quantity) values('45000000-0000-4000-8000-000000000001','milk',4),('45000000-0000-4000-8000-000000000001','tira',5),('45000000-0000-4000-8000-000000000001','cheese',6),('45000000-0000-4000-8000-000000000002','milk',3);
-- 공장: 우유 4 체크, 티라미수 3으로 고쳐서 체크, 치즈케이크는 체크 안 함
insert into public.kream_workflow_checks(workflow,order_id,product_id,basis_quantity,source_version,quantity,checked,updated_by) values
 ('dispatch','45000000-0000-4000-8000-000000000001','milk',4,'0:',4,true,'44000000-0000-4000-8000-000000000003'),
 ('dispatch','45000000-0000-4000-8000-000000000001','tira',5,'0:',3,true,'44000000-0000-4000-8000-000000000003');

-- 1호점 직원은 3호점 발주를 못 봐요·못 닫아요
select set_config('request.jwt.claim.sub','44000000-0000-4000-8000-000000000002',true);
set local role authenticated;
do $$ begin
 if jsonb_array_length(public.kream_store_dispatch_progress(array['45000000-0000-4000-8000-000000000001'::uuid]))<>0 then raise exception 'FAIL other store sees progress';end if;
 begin perform public.kream_close_dispatch_from_store('45000000-0000-4000-8000-000000000001',gen_random_uuid());raise exception 'FAIL other store closes';exception when insufficient_privilege then null;end;
end $$;
reset role;

select set_config('request.jwt.claim.sub','44000000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$ declare p jsonb; l jsonb; r jsonb; rid uuid:='46000000-0000-4000-8000-000000000001'; begin
 -- 공장 수량이 실시간으로 보여요
 p:=public.kream_store_dispatch_progress(array['45000000-0000-4000-8000-000000000001'::uuid]);
 select value into l from jsonb_array_elements(p->0->'lines') where value->>'product_id'='tira';
 if (l->>'factory_qty')::numeric<>3 or not (l->>'checked')::boolean then raise exception 'FAIL progress %',p;end if;
 select value into l from jsonb_array_elements(p->0->'lines') where value->>'product_id'='cheese';
 if (l->>'checked')::boolean or l->>'factory_qty' is not null then raise exception 'FAIL unchecked line %',l;end if;
 -- 내일 발주는 아직 못 닫아요
 begin perform public.kream_close_dispatch_from_store('45000000-0000-4000-8000-000000000002',gen_random_uuid());raise exception 'FAIL closed future order';exception when invalid_parameter_value then null;end;
 -- 직접 쓰기는 안 돼요
 begin update public.kream_orders set dispatch_finalized_at=now() where id='45000000-0000-4000-8000-000000000001';raise exception 'FAIL direct finalize';exception when insufficient_privilege then null;end;
 -- 받았어요 → 공장 체크 수량으로 마감 (치즈케이크는 주문 수량 6, 미확인 1개)
 r:=public.kream_close_dispatch_from_store('45000000-0000-4000-8000-000000000001',rid);
 if (r->>'unchecked')::int<>1 then raise exception 'FAIL unchecked count %',r;end if;
 if public.kream_close_dispatch_from_store('45000000-0000-4000-8000-000000000001',rid)->>'closed'<>'true' then raise exception 'FAIL retry';end if;
 if public.kream_close_dispatch_from_store('45000000-0000-4000-8000-000000000001',gen_random_uuid())->>'by_store'<>'false' then raise exception 'FAIL second close should be a no-op';end if;
end $$;
reset role;

do $$ begin
 if (select dispatch_finalized_at from public.kream_orders where id='45000000-0000-4000-8000-000000000001') is null then raise exception 'FAIL not finalized';end if;
 if (select jsonb_object_agg(product_id,quantity) from public.kream_dispatch_items where dispatch_id='46000000-0000-4000-8000-000000000001')<>'{"milk":4,"tira":3,"cheese":6}'::jsonb then raise exception 'FAIL dispatched quantities %',(select jsonb_object_agg(product_id,quantity) from public.kream_dispatch_items where dispatch_id='46000000-0000-4000-8000-000000000001');end if;
 if (select dispatched_by from public.kream_dispatches where id='46000000-0000-4000-8000-000000000001')<>'44000000-0000-4000-8000-000000000003' then raise exception 'FAIL packer should be factory staff';end if;
 if (select note from public.kream_dispatches where id='46000000-0000-4000-8000-000000000001') not like '%공장 미확인 1개%' then raise exception 'FAIL note';end if;
end $$;
rollback;
