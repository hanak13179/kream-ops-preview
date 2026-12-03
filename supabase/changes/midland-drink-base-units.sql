-- Store-specific order-unit snapshots; quantities and other stores stay unchanged.
create or replace function kream_private.store_order_unit(store_key text,product_key text,default_unit text)
returns text language sql immutable set search_path='' as $$
 select case when store_key='midland' and product_key=any(array['matcha','sheet-0a6b73a380','sheet-89a1767698','sheet-3202c56fb4','sheet-aaa7b432fb','sheet-4a235a08fc','midland-sheet-taro-base-1kg','midland-sheet-tiramisu-latte-base']) then '1kg / Bottle' else default_unit end;
$$;
revoke all on function kream_private.store_order_unit(text,text,text) from public,anon,authenticated;
update public.kream_catalog set order_unit='1kg / Bottle',unit_confirmed=true,revision=revision+1,updated_at=now()
where id in ('midland-sheet-taro-base-1kg','midland-sheet-tiramisu-latte-base') and (order_unit is distinct from '1kg / Bottle' or not unit_confirmed);
CREATE OR REPLACE FUNCTION public.kream_submit_store_basket(draft_id uuid, expected_revision bigint)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b public.kream_store_baskets%rowtype;p public.kream_catalog%rowtype;x jsonb;oid uuid;q numeric;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 select * into b from public.kream_store_baskets where id=draft_id for update;
 if not found or not kream_private.can_order_store(b.store_id) then raise exception 'Basket access denied' using errcode='42501';end if;
 if b.submitted_order_id is not null then return b.submitted_order_id;end if;
 if expected_revision is null or b.revision<>expected_revision then raise exception 'BASKET_CHANGED' using errcode='40001';end if;
 if b.delivery_date is null then raise exception 'DATE_REQUIRED' using errcode='22023';end if;

 -- DELIVERY_DATE_CUTOFF: Toronto business day changes at 03:00.
 -- The existing postgres cron runs at 03:05 to submit the just-closed day's baskets.
 if b.delivery_date < (((clock_timestamp() at time zone 'America/Toronto') - interval '3 hours')::date + 1)
    and not (session_user = 'postgres'
      and extract(hour from clock_timestamp() at time zone 'America/Toronto') = 3
      and b.delivery_date = (clock_timestamp() at time zone 'America/Toronto')::date)
 then raise exception 'DATE_PAST' using errcode='22023'; end if;
 if jsonb_array_length(b.items)=0 and not (b.store_id='midland' and b.delivery_date>=date '2026-12-02' and not exists(select 1 from kream_private.midland_bomb_runs where receiving_date=b.delivery_date)) then raise exception 'EMPTY_ORDER' using errcode='22023';end if;
 insert into public.kream_orders(source_draft_id,source_revision,created_by,store_id,delivery_date,note) values(b.id,b.revision,auth.uid(),b.store_id,b.delivery_date,b.note) returning id into oid;
 for x in select value from jsonb_array_elements(b.items) loop
  select * into p from public.kream_catalog c where c.id=x->>'product_id' and c.active and not c.archived and c.unit_confirmed for share;
  if not found or (b.store_id<>'midland' and p.subgroup='크림밤') then raise exception 'STORE_UNAVAILABLE' using errcode='22023';end if;
  q:=(x->>'quantity')::numeric;
  insert into public.kream_order_items(order_id,product_id,name_ko,name_en,order_unit,quantity) values(oid,p.id,p.name_ko,p.name_en,kream_private.store_order_unit(b.store_id,p.id,p.order_unit),q);
 end loop;
 if b.store_id='midland' and b.delivery_date>=date '2026-12-02' then
  perform kream_private.auto_submit_midland_bombs(b.delivery_date,oid);
 end if;
 update public.kream_store_baskets set submitted_order_id=oid,updated_by=auth.uid() where id=b.id;
 return oid;
end $function$;
CREATE OR REPLACE FUNCTION public.kream_add_factory_dispatch(request_id uuid, target_store text, target_date date, target_product text, amount numeric, record_note text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.kream_orders%rowtype;p public.kream_catalog%rowtype; prior public.kream_order_items%rowtype;
begin
 if auth.uid() is null or coalesce(kream_private.current_role(),'') not in ('owner','factory') then raise exception 'Factory access required' using errcode='42501';end if;
 if request_id is null or target_date is null or target_date<(now() at time zone 'America/Toronto')::date or amount is null or amount::text in ('NaN','Infinity','-Infinity') or amount<=0 or amount>100000 or amount<>trunc(amount) or record_note is null or char_length(record_note)>2000 then raise exception 'Invalid factory allocation' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('factory-allocation:'||request_id::text,0));
 select * into o from public.kream_orders where source_draft_id=request_id;
 if found then
 select * into prior from public.kream_order_items where order_id=o.id and product_id=target_product;
 if o.source_kind<>'factory' or o.created_by<>auth.uid() or o.store_id<>target_store or o.delivery_date<>target_date or o.note<>record_note or prior.product_id is null or prior.quantity<>amount then raise exception 'Factory allocation retry changed' using errcode='22023';end if;
 return o.id;end if;
 select * into p from public.kream_catalog where id=target_product and active and not archived and unit_confirmed and (target_store='midland' or subgroup is distinct from '크림밤');
 if not found or not exists(select 1 from public.kream_stores where id=target_store) then raise exception 'Invalid store or product' using errcode='22023';end if;
 insert into public.kream_orders(source_draft_id,source_revision,created_by,store_id,delivery_date,note,source_kind) values(request_id,1,auth.uid(),target_store,target_date,record_note,'factory') returning * into o;
 insert into public.kream_order_items(order_id,product_id,name_ko,name_en,order_unit,quantity) values(o.id,p.id,p.name_ko,p.name_en,kream_private.store_order_unit(target_store,p.id,p.order_unit),amount);
 return o.id;
end $function$;
CREATE OR REPLACE FUNCTION kream_private.revise_midland_order(target_order uuid, expected_revision bigint, new_items jsonb, new_note text, new_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ declare o public.kream_orders%rowtype; x jsonb; p public.kream_catalog%rowtype; ids text[]:='{}'; pid text; q numeric; before_items jsonb; after_items jsonb; before_value jsonb; rev bigint; at_time timestamptz;
begin
 if auth.uid() is null or not kream_private.can_finalize_midland() then raise exception 'MIDLAND_MANAGER_REQUIRED' using errcode='42501';end if;
 select * into o from public.kream_orders where id=target_order and store_id='midland' and source_kind='store' for update;
 if not found then raise exception 'ORDER_UNAVAILABLE' using errcode='42501';end if;
 if expected_revision is null or expected_revision<>o.order_revision then raise exception 'ORDER_CHANGED' using errcode='40001';end if;
 at_time:=clock_timestamp();
 if not kream_private.midland_edit_open(o.delivery_date,at_time) or not kream_private.midland_edit_open(new_date,at_time) then raise exception 'MIDLAND_EDIT_CLOSED' using errcode='22023';end if;
 if o.status not in ('submitted','confirmed') or o.dispatch_finalized_at is not null
 or exists(select 1 from public.kream_dispatches where order_id=o.id)
 or exists(select 1 from public.kream_receipts where order_id=o.id) then raise exception 'ORDER_FULFILLMENT_STARTED' using errcode='40001';end if;
 if new_note is null or length(new_note)>2000 or jsonb_typeof(new_items) is distinct from 'array'
 or jsonb_array_length(new_items) not between 1 and 500 then raise exception 'INVALID_ORDER_REVISION' using errcode='22023';end if;
 for x in select value from jsonb_array_elements(new_items) loop
  pid:=x->>'product_id';
  if pid is null or pid=any(ids) or jsonb_typeof(x->'quantity') is distinct from 'number' then raise exception 'INVALID_QUANTITY' using errcode='22023';end if;
  q:=(x->>'quantity')::numeric;
  if q<=0 or q>100000 or q<>trunc(q) or q::text in ('NaN','Infinity','-Infinity') then raise exception 'INVALID_QUANTITY' using errcode='22023';end if;
  select * into p from public.kream_catalog where id=pid and active and not archived and unit_confirmed for share;
  if not found then raise exception 'STORE_UNAVAILABLE' using errcode='22023';end if;
  ids:=array_append(ids,pid);
 end loop;
 select jsonb_agg(to_jsonb(i) - 'order_id' order by i.product_id) into before_items from public.kream_order_items i where i.order_id=o.id;
 before_value:=jsonb_build_object('delivery_date',o.delivery_date,'note',o.note,'revision',o.order_revision,'items',before_items);
 delete from public.kream_order_items where order_id=o.id and not(product_id=any(ids));
 for x in select value from jsonb_array_elements(new_items) loop
  pid:=x->>'product_id';q:=(x->>'quantity')::numeric;
  update public.kream_order_items set quantity=q where order_id=o.id and product_id=pid;
  if not found then insert into public.kream_order_items(order_id,product_id,name_ko,name_en,order_unit,quantity)
   select o.id,id,name_ko,name_en,kream_private.store_order_unit('midland',id,order_unit),q from public.kream_catalog where id=pid;end if;
 end loop;
 update public.kream_store_baskets set items=new_items,note=new_note,delivery_date=new_date,updated_by=auth.uid()
 where id=o.source_draft_id and submitted_order_id=o.id returning revision into rev;
 update public.kream_orders set delivery_date=new_date,note=new_note,order_revision=order_revision+1,amended_at=clock_timestamp(),amended_by=auth.uid(),source_revision=coalesce(rev,source_revision)
 where id=o.id returning * into o;
 select jsonb_agg(to_jsonb(i) - 'order_id' order by i.product_id) into after_items from public.kream_order_items i where i.order_id=o.id;
 insert into public.kream_midland_order_revisions(order_id,actor_id,before_value,after_value)
 values(o.id,auth.uid(),before_value,jsonb_build_object('delivery_date',o.delivery_date,'note',o.note,'revision',o.order_revision,'items',after_items));
 return to_jsonb(o)||jsonb_build_object('kream_order_items',after_items);
end $function$;
