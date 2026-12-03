begin;
do $test$
declare actor uuid; staff uuid; day date:=date '2048-12-04'; plan jsonb; rev bigint; oid uuid;
 b public.kream_store_baskets%rowtype; r record; n bigint;
begin
 select user_id into actor from public.kream_profiles where active and not coalesce(access_blocked,false) and role='owner' order by user_id limit 1;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 if extract(dow from day)<>5 then raise exception 'Test date must be Friday'; end if;
 for r in select day+d as d,(array[105,140,120])[d+1] as total from generate_series(0,2) d loop
  plan:=public.kream_midland_fixed_bomb_plan(r.d);
  if (select sum((value->>'quantity')::int) from jsonb_array_elements(plan->'items'))<>r.total then raise exception 'Weekend total wrong'; end if;
 end loop;
 plan:=public.kream_set_midland_bomb_quantity(day,'bomb-milk',9,0);
 if (plan->>'revision')::bigint<>1 then raise exception 'Revision missing'; end if;
 if (select quantity from kream_private.midland_bomb_effective_plan(day) where product_id='bomb-milk')<>9 then raise exception 'Override not persisted'; end if;
 if (select quantity from kream_private.midland_bomb_plan(day) where product_id='bomb-milk')<>7 then raise exception 'Weekly schedule changed'; end if;
 if (select quantity from kream_private.midland_bomb_effective_plan(day+1) where product_id='bomb-milk')<>9 then raise exception 'Saturday changed'; end if;
 begin
  perform public.kream_set_midland_bomb_quantity(day,'bomb-milk',99,0);
  raise exception 'Stale editor accepted';
 exception when sqlstate '40001' then null; end;
 plan:=public.kream_set_midland_bomb_quantity(day,'bomb-custard',0,1);
 select user_id into staff from public.kream_profiles where role='employee' and active and not coalesce(access_blocked,false) order by user_id limit 1;
 insert into public.kream_memberships(user_id,store_id) values(staff,'midland') on conflict do nothing;
 perform set_config('request.jwt.claim.sub',staff::text,true);
 begin
  perform public.kream_set_midland_bomb_quantity(day,'bomb-milk',99,2);
  raise exception 'Staff edited fixed quantity';
 exception when sqlstate '42501' then null; end;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 select * into b from public.kream_store_baskets where store_id='midland' and submitted_order_id is null for update;
 if found then update public.kream_store_baskets set delivery_date=day,items='[]',note='ROLLBACK quantity adjustment' where id=b.id returning * into b;
 else insert into public.kream_store_baskets(store_id,delivery_date,items,note,updated_by) values('midland',day,'[]','ROLLBACK quantity adjustment',actor) returning * into b; end if;
 oid:=public.kream_submit_store_basket(b.id,b.revision);
 if (select sum(quantity) from public.kream_order_items where order_id=oid)<>97 then raise exception 'Adjusted total not submitted'; end if;
 if exists(select 1 from public.kream_order_items where order_id=oid and product_id='bomb-custard') then raise exception 'Zero flavor submitted'; end if;
 begin
  perform public.kream_set_midland_bomb_quantity(day,'bomb-milk',1,2);
  raise exception 'Submitted fixed plan edited';
 exception when sqlstate '40001' then null; end;
 -- Zeroing every flavor records a completed schedule without an empty order.
 rev:=0;
 for r in select product_id from kream_private.midland_bomb_plan(day+3) loop
  plan:=public.kream_set_midland_bomb_quantity(day+3,r.product_id,0,rev); rev:=rev+1;
 end loop;
 select count(*) into n from public.kream_orders where store_id='midland' and delivery_date=day+3;
 perform kream_private.auto_submit_midland_bombs(day+3);
 if (select count(*) from public.kream_orders where store_id='midland' and delivery_date=day+3)<>n then raise exception 'Empty order generated'; end if;
 if (public.kream_midland_fixed_bomb_plan(day+3)->>'pending')::boolean then raise exception 'Zero schedule still pending'; end if;
 if kream_private.auto_submit_midland_bombs(day+3)<>0 then raise exception 'Zero schedule repeated'; end if;
 raise notice 'PASS Friday Saturday Sunday totals date scoped edits revision conflict staff denial actual final submission zero flavors and zero schedule';
end $test$;
rollback;
