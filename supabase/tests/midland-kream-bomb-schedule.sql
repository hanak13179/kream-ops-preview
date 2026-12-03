-- Integration regression. No test orders or altered stock survive rollback.
begin;
do $test$
declare
 day date; expected integer; qty numeric; oid uuid; actor uuid;
 manual_id uuid; repeat_result integer; previous_identity uuid;
 b public.kream_store_baskets%rowtype; fixed_date date:=date '2047-01-10';
begin
 select user_id into actor from public.kream_profiles
 where active and not coalesce(access_blocked,false) and role='owner' order by user_id limit 1;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 previous_identity:=auth.uid();
 -- A Monday far in the future keeps these tests away from real orders.
 for day in select d::date from generate_series(date '2046-12-03',date '2046-12-09',interval '1 day') d loop
  expected:=case extract(dow from day)::int when 5 then 105 when 6 then 140 when 0 then 120 else 60 end;
  insert into public.kream_orders(source_draft_id,source_revision,created_by,store_id,delivery_date,note)
  values(gen_random_uuid(),1,actor,'midland',day,'ROLLBACK manual Kream Bomb') returning id into manual_id;
  insert into public.kream_order_items(order_id,product_id,name_ko,name_en,order_unit,quantity)
  select manual_id,id,name_ko,name_en,order_unit,2 from public.kream_catalog where id='bomb-milk';
  if kream_private.auto_submit_midland_bombs(day)<>1 then raise exception 'No fixed order'; end if;
  select order_id into oid from kream_private.midland_bomb_runs where receiving_date=day;
  select sum(quantity) into qty from public.kream_order_items where order_id=oid;
  if qty<>expected then raise exception 'Wrong weekday total %, %',day,qty; end if;
  if exists(select 1 from public.kream_order_items i
    join kream_private.midland_bomb_plan(day) p using(product_id)
    where i.order_id=oid and i.quantity<>p.quantity) then raise exception 'Wrong flavor quantity'; end if;
  if (select sum(i.quantity) from public.kream_order_items i join public.kream_orders o on o.id=i.order_id
      where o.store_id='midland' and o.delivery_date=day)<>expected+2 then raise exception 'Manual quantity subtracted'; end if;
  if exists(select 1 from public.kream_order_items where order_id=oid and quantity<=0) then raise exception 'Zero lines inserted'; end if;
  repeat_result:=kream_private.auto_submit_midland_bombs(day);
  if repeat_result<>0 then raise exception 'Duplicate generation'; end if;
  update public.kream_orders set status='cancelled' where id=oid;
  if kream_private.auto_submit_midland_bombs(day)<>0 then raise exception 'Cancelled fixed order recreated'; end if;
  if auth.uid() is distinct from previous_identity then raise exception 'Identity not restored'; end if;
 end loop;
 -- The normal manager submit RPC must attach the plan in the SAME order,
 -- including an empty basket. A later basket adds only its manual quantities.
 select * into b from public.kream_store_baskets where store_id='midland' and submitted_order_id is null for update;
 if found then
  update public.kream_store_baskets set delivery_date=fixed_date,items='[]',note='ROLLBACK fixed only' where id=b.id returning * into b;
 else
  insert into public.kream_store_baskets(store_id,delivery_date,items,note,updated_by)
  values('midland',fixed_date,'[]','ROLLBACK fixed only',actor) returning * into b;
 end if;
 oid:=public.kream_submit_store_basket(b.id,b.revision);
 if (select order_id from kream_private.midland_bomb_runs where receiving_date=fixed_date) is distinct from oid then raise exception 'Plan not attached to manager order'; end if;
 if (select sum(quantity) from public.kream_order_items where order_id=oid)<>(select sum(quantity) from kream_private.midland_bomb_plan(fixed_date)) then raise exception 'Wrong fixed only total'; end if;
 if public.kream_submit_store_basket(b.id,b.revision)<>oid then raise exception 'Manual retry not idempotent'; end if;
 if (public.kream_midland_fixed_bomb_plan(fixed_date)->>'pending')::boolean then raise exception 'UI plan still pending'; end if;
 insert into public.kream_store_baskets(store_id,delivery_date,items,note,updated_by)
 values('midland',fixed_date,'[{"product_id":"bomb-milk","quantity":2}]','ROLLBACK extra basket',actor) returning * into b;
 oid:=public.kream_submit_store_basket(b.id,b.revision);
 if (select sum(quantity) from public.kream_order_items where order_id=oid)<>2 then raise exception 'Fixed plan added to later basket twice'; end if;
 -- A manually added flavor is added on top of the scheduled flavor quantity.
 insert into public.kream_store_baskets(store_id,delivery_date,items,note,updated_by)
 values('midland',fixed_date+1,'[{"product_id":"bomb-milk","quantity":2}]','ROLLBACK extra flavor',actor) returning * into b;
 oid:=public.kream_submit_store_basket(b.id,b.revision);
 if (select quantity from public.kream_order_items where order_id=oid and product_id='bomb-milk')<>(select quantity+2 from kream_private.midland_bomb_plan(fixed_date+1) where product_id='bomb-milk') then raise exception 'Same flavor not added'; end if;
 if has_function_privilege('authenticated','kream_private.auto_submit_midland_bombs(date,uuid)','execute')
 or has_function_privilege('anon','kream_private.auto_submit_midland_bombs(date,uuid)','execute')
 or has_table_privilege('authenticated','kream_private.midland_bomb_runs','select') then raise exception 'Private automation exposed'; end if;
 if extract(hour from clock_timestamp() at time zone 'America/Toronto')<>3
 and kream_private.auto_submit_midland_bombs()<>0 then raise exception 'Ran outside cutoff'; end if;
 raise notice 'PASS seven weekday totals, flavor quantities, additive manual orders, retry/cancel idempotency, actor restoration and private access';
end $test$;
rollback;
