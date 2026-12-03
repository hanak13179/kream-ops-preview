-- 공장 출고 확정 전에도 매장이 입고할 수 있게 (1·3·4호점만, 미들랜드는 그대로 공장 확정 후).
-- 1) 매장은 공장이 출고 준비에서 저장한 수량을 미리 봐요 (공장이 고치면 같이 바뀌어요).
-- 2) 매장이 "물건 받았어요 · 입고 시작"을 누르면 그 수량으로 출고가 자동 확정되고, 그다음은 원래 입고확인 흐름 그대로예요.
--    (출고 기록·공장 재고·입고 차이 확인이 공장이 직접 확정한 것과 똑같이 남아요.)

create or replace function kream_private.early_receive_store(s text) returns boolean language sql stable security definer set search_path='' as $$
 select s in ('downtown','richmond-hill','finch') and coalesce(kream_private.can_order_store(s),false)
$$;
revoke all on function kream_private.early_receive_store(text) from public,anon;
grant execute on function kream_private.early_receive_store(text) to authenticated;

-- 공장 확정 전 발주와 공장이 저장해 둔 출고 수량 (저장 안 한 품목은 발주 수량)
create or replace function public.kream_store_pending_dispatch(target_store text)
returns table(order_id uuid, delivery_date date, product_id text, name_ko text, name_en text, order_unit text, ordered numeric, quantity numeric, factory_saved boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not kream_private.early_receive_store(target_store) then raise exception 'Store access denied' using errcode='42501'; end if;
 return query
 select o.id,o.delivery_date,oi.product_id,oi.name_ko,oi.name_en,oi.order_unit,oi.quantity,
  least(oi.quantity,greatest(0,coalesce(c.quantity,oi.quantity))),c.order_id is not null
 from public.kream_orders o join public.kream_order_items oi on oi.order_id=o.id
 left join public.kream_workflow_checks c on c.workflow='dispatch' and c.order_id=o.id and c.product_id=oi.product_id and c.basis_quantity=oi.quantity and c.source_version=coalesce(o.order_revision,0)::text||':'||coalesce((select max(v.created_at)::text from public.kream_receiving_reviews v where v.order_id=o.id),'')
 where o.store_id=target_store and o.dispatch_finalized_at is null and o.status not in ('cancelled','received','dispatched')
  and o.delivery_date<=((now() at time zone 'America/Toronto')::date+1)
  and not exists(select 1 from public.kream_dispatches d where d.order_id=o.id)
  and oi.quantity>0
 order by o.delivery_date,o.id,oi.product_id;
end$$;
revoke all on function public.kream_store_pending_dispatch(text) from public,anon;
grant execute on function public.kream_store_pending_dispatch(text) to authenticated;

-- 매장이 입고 시작: 공장 수량으로 출고 자동 확정
create or replace function public.kream_store_start_receiving(target_order uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare o public.kream_orders%rowtype; rid uuid:=gen_random_uuid(); expected jsonb; actual jsonb; item jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into o from public.kream_orders where id=target_order for update;
 if not found or not kream_private.early_receive_store(o.store_id) then raise exception 'Store access denied' using errcode='42501'; end if;
 if o.dispatch_finalized_at is not null or o.status in ('dispatched','received') then return null; end if;   -- 공장이 이미 확정했으면 원래 흐름 그대로
 if o.status='cancelled' then raise exception 'Cancelled order' using errcode='22023'; end if;
 if o.delivery_date>(now() at time zone 'America/Toronto')::date then raise exception 'Not delivered yet' using errcode='22023'; end if;
 if exists(select 1 from public.kream_dispatches where order_id=o.id) or exists(select 1 from public.kream_receipts where order_id=o.id) then raise exception 'Order already has dispatch or receipt records' using errcode='40001'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('product_id',oi.product_id,'quantity',oi.quantity) order by oi.product_id),'[]'::jsonb),
        coalesce(jsonb_agg(jsonb_build_object('product_id',oi.product_id,'quantity',least(oi.quantity,greatest(0,coalesce(c.quantity,oi.quantity)))) order by oi.product_id),'[]'::jsonb)
   into expected,actual
 from public.kream_order_items oi left join public.kream_workflow_checks c on c.workflow='dispatch' and c.order_id=oi.order_id and c.product_id=oi.product_id and c.basis_quantity=oi.quantity and c.source_version=coalesce(o.order_revision,0)::text||':'||coalesce((select max(v.created_at)::text from public.kream_receiving_reviews v where v.order_id=o.id),'')
 where oi.order_id=o.id and oi.quantity>0;
 if expected='[]'::jsonb then raise exception 'Nothing to receive' using errcode='22023'; end if;
 insert into public.kream_dispatches(id,order_id,store_id,dispatched_by,note) values(rid,o.id,o.store_id,auth.uid(),'매장 입고 시작 때 자동 출고 확정 (공장 확정 전) · Auto-confirmed when the store started receiving');
 for item in select value from jsonb_array_elements(actual) loop
  if (item->>'quantity')::numeric>0 then insert into public.kream_dispatch_items(dispatch_id,product_id,quantity) values(rid,item->>'product_id',(item->>'quantity')::numeric); end if;
 end loop;
 insert into public.kream_dispatch_finalizations(id,order_id,expected_items,actual_items) values(rid,o.id,expected,actual);
 update public.kream_workflow_checks set checked=false,revision=revision+1,updated_at=now() where workflow='dispatch' and order_id=o.id and checked;
 update public.kream_orders set dispatch_finalized_at=now(),status='dispatched' where id=o.id;
 return rid;
end$$;
revoke all on function public.kream_store_start_receiving(uuid) from public,anon;
grant execute on function public.kream_store_start_receiving(uuid) to authenticated;
