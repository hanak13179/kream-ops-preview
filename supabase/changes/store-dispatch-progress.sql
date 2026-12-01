-- 매장이 공장 출고 수량을 실시간으로 보고, 물건이 오면 공장 '출고 완료'를 기다리지 않고 입고를 시작해요.
--  * kream_store_dispatch_progress: 공장이 출고 준비에서 체크·수정한 수량(kream_workflow_checks)을 매장도 봐요 (읽기 전용).
--  * kream_close_dispatch_from_store: 납품일 당일부터, 매장이 '받았어요'를 누르면 공장의 최신 체크 수량으로 출고를 마감해요.
--    공장이 아직 체크 안 한 품목은 주문 수량으로 넣고, 출고 메모에 그 개수를 남겨요 (차이는 입고 확인에서 기록돼요).
--    그 뒤로는 기존 입고 확인(kream_receive_with_review)이 그대로 동작해요.
begin;

create or replace function public.kream_store_dispatch_progress(target_orders uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare out jsonb;
begin
 if auth.uid() is null or target_orders is null or coalesce(array_length(target_orders,1),0) not between 1 and 50 then raise exception 'Invalid request' using errcode='22023';end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'order_id',o.id,'delivery_date',o.delivery_date,'finalized',o.dispatch_finalized_at is not null,
   'lines',(select coalesce(jsonb_agg(jsonb_build_object(
      'product_id',oi.product_id,'ordered',oi.quantity,
      'factory_qty',c.quantity,'checked',coalesce(c.checked,false),'updated_at',c.updated_at) order by oi.product_id),'[]'::jsonb)
     from public.kream_order_items oi
     left join public.kream_workflow_checks c on c.workflow='dispatch' and c.order_id=o.id and c.product_id=oi.product_id
     where oi.order_id=o.id),
   'updated_at',(select max(c.updated_at) from public.kream_workflow_checks c where c.workflow='dispatch' and c.order_id=o.id)
  ) order by o.delivery_date,o.id),'[]'::jsonb) into out
 from public.kream_orders o
 where o.id=any(target_orders) and o.status<>'cancelled'
   and (coalesce(kream_private.can_order_store(o.store_id),false) or coalesce(kream_private.current_role(),'') in ('owner','factory'));
 return out;
end $$;

create or replace function public.kream_close_dispatch_from_store(target_order uuid, request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.kream_orders%rowtype; expected jsonb; actual jsonb; positive jsonb; unchecked int; packer uuid; note text; today date:=(now() at time zone 'America/Toronto')::date;
begin
 if auth.uid() is null or request_id is null then raise exception 'Authentication required' using errcode='42501';end if;
 select * into o from public.kream_orders where id=target_order for update;
 if not found or not coalesce(kream_private.can_order_store(o.store_id),false) then raise exception 'Store access denied' using errcode='42501';end if;
 -- 같은 요청 재시도 / 이미 공장이 마감했으면 그대로 입고로 넘어가요
 if exists(select 1 from public.kream_dispatch_finalizations f where f.id=request_id) then
  if not exists(select 1 from public.kream_dispatch_finalizations f where f.id=request_id and f.order_id=target_order) then raise exception 'Request conflict' using errcode='42501';end if;
  return jsonb_build_object('closed',true,'by_store',true);
 end if;
 if o.dispatch_finalized_at is not null then return jsonb_build_object('closed',true,'by_store',false);end if;
 if o.status in ('cancelled','received') then raise exception 'Order not receivable' using errcode='40001';end if;
 if o.delivery_date>today then raise exception 'Too early to receive' using errcode='22023';end if;   -- 공장이 아직 담는 중인 앞날 발주는 못 닫아요
 if exists(select 1 from public.kream_dispatches where id=request_id) then raise exception 'Dispatch ID already used' using errcode='40001';end if;
 if not exists(select 1 from public.kream_dispatches where order_id=o.id) and exists(select 1 from public.kream_receipts where order_id=o.id) then raise exception 'Legacy receipt requires review' using errcode='40001';end if;

 -- 아직 안 보낸 양 (주문 − 이미 출고), 공장 체크가 있으면 그 수량 (남은 양을 넘지 않게)
 with lines as (
  select oi.product_id, greatest(0,oi.quantity-coalesce((select sum(di.quantity) from public.kream_dispatch_items di join public.kream_dispatches h on h.id=di.dispatch_id where h.order_id=o.id and di.product_id=oi.product_id),0)) remaining
  from public.kream_order_items oi where oi.order_id=o.id),
 picked as (
  select l.product_id,l.remaining,c.checked,
         case when coalesce(c.checked,false) then least(greatest(round(c.quantity),0),l.remaining) else l.remaining end qty
  from lines l left join public.kream_workflow_checks c on c.workflow='dispatch' and c.order_id=o.id and c.product_id=l.product_id
  where l.remaining>0)
 select coalesce(jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',remaining) order by product_id),'[]'::jsonb),
        coalesce(jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',qty) order by product_id),'[]'::jsonb),
        coalesce(jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',qty) order by product_id) filter (where qty>0),'[]'::jsonb),
        count(*) filter (where not coalesce(checked,false))
   into expected,actual,positive,unchecked from picked;
 if expected='[]'::jsonb then raise exception 'Nothing left to dispatch' using errcode='40001';end if;

 -- 출고한 사람: 마지막으로 체크한 공장 직원 (없으면 누른 매장 직원)
 select c.updated_by into packer from public.kream_workflow_checks c where c.workflow='dispatch' and c.order_id=o.id order by c.updated_at desc limit 1;
 note:='매장 입고로 출고 마감 (공장 출고 완료 누락)'||case when unchecked>0 then ' · 공장 미확인 '||unchecked||'개는 주문 수량으로' else '' end;
 insert into public.kream_dispatches(id,order_id,store_id,dispatched_by,note) values(request_id,o.id,o.store_id,coalesce(packer,auth.uid()),note);
 insert into public.kream_dispatch_items(dispatch_id,product_id,quantity)
  select request_id,x->>'product_id',(x->>'quantity')::numeric from jsonb_array_elements(positive) x;
 insert into public.kream_dispatch_finalizations(id,order_id,expected_items,actual_items) values(request_id,o.id,expected,actual);
 update public.kream_orders set dispatch_finalized_at=now(),status='dispatched' where id=o.id;
 return jsonb_build_object('closed',true,'by_store',true,'unchecked',unchecked);
end $$;

revoke all on function public.kream_store_dispatch_progress(uuid[]),public.kream_close_dispatch_from_store(uuid,uuid) from public,anon;
grant execute on function public.kream_store_dispatch_progress(uuid[]),public.kream_close_dispatch_from_store(uuid,uuid) to authenticated;
commit;
