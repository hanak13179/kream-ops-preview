begin;
do $test$
declare actor uuid; b public.kream_store_baskets%rowtype; oid uuid;
begin
 select user_id into actor from public.kream_profiles where role='midland_owner' and active and not access_blocked order by user_id limit 1;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 if kream_private.store_order_unit('midland','matcha','Case')<>'1kg / Bottle' or kream_private.store_order_unit('finch','matcha','Case')<>'Case' then raise exception 'Store scope incorrect'; end if;
 select * into b from public.kream_store_baskets where store_id='midland' and submitted_order_id is null for update;
 if found then update public.kream_store_baskets set delivery_date=date '2049-01-15',items='[{"product_id":"matcha","quantity":2}]',note='Earl Grey drink base 1kg' where id=b.id returning * into b;
 else insert into public.kream_store_baskets(store_id,delivery_date,items,note,updated_by) values('midland',date '2049-01-15','[{"product_id":"matcha","quantity":2}]','Earl Grey drink base 1kg',actor) returning * into b;end if;
 oid:=public.kream_submit_store_basket(b.id,b.revision);
 if (select order_unit from public.kream_order_items where order_id=oid and product_id='matcha')<>'1kg / Bottle' then raise exception 'Wrong saved unit'; end if;
 if (select quantity from public.kream_order_items where order_id=oid and product_id='matcha')<>2 then raise exception 'Quantity changed'; end if;
 if (select note from public.kream_orders where id=oid)<>'Earl Grey drink base 1kg' then raise exception 'Memo lost'; end if;
 if (select order_unit from public.kream_catalog where id='matcha')<>'Case' then raise exception 'Other stores changed'; end if;
 raise notice 'PASS Midland manager submit bottle units quantities memo and other store scope';
end $test$;
rollback;
