-- Date-specific overrides. Weekly defaults remain unchanged.
create table if not exists kream_private.midland_bomb_adjustments (
 receiving_date date primary key,
 quantities jsonb not null default '{}'::jsonb check(jsonb_typeof(quantities)='object'),
 revision bigint not null default 1,
 updated_by uuid not null references public.kream_profiles(user_id),
 updated_at timestamptz not null default now()
);
alter table kream_private.midland_bomb_adjustments enable row level security;
revoke all on kream_private.midland_bomb_adjustments from public,anon,authenticated;
alter table kream_private.midland_bomb_runs alter column order_id drop not null;

create or replace function kream_private.midland_bomb_effective_plan(receiving_date date)
returns table(product_id text,quantity integer)
language sql stable set search_path='' as $$
 select p.product_id,coalesce((a.quantities->>p.product_id)::integer,p.quantity)
 from kream_private.midland_bomb_plan(receiving_date) p
 left join kream_private.midland_bomb_adjustments a on a.receiving_date=midland_bomb_effective_plan.receiving_date;
$$;
revoke all on function kream_private.midland_bomb_effective_plan(date) from public,anon,authenticated;

create or replace function public.kream_midland_editable_bomb_plan(receiving_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare linked uuid; rows jsonb; done boolean; rev bigint;
begin
 if auth.uid() is null or not kream_private.can_order_store('midland') then
  raise exception 'Fixed plan access denied' using errcode='42501';
 end if;
 select order_id into linked from kream_private.midland_bomb_runs r where r.receiving_date=kream_midland_editable_bomb_plan.receiving_date;
 done:=found;
 select revision into rev from kream_private.midland_bomb_adjustments a where a.receiving_date=kream_midland_editable_bomb_plan.receiving_date;
 select jsonb_agg(jsonb_build_object('product_id',s.product_id,'quantity',s.quantity,
  'name_ko',c.name_ko,'name_en',c.name_en,'order_unit',c.order_unit) order by c.name_ko)
 into rows from kream_private.midland_bomb_effective_plan(receiving_date) s
 join public.kream_catalog c on c.id=s.product_id;
 return jsonb_build_object('pending',receiving_date>=date '2026-12-02' and not done,
  'order_id',linked,'items',rows,'delivery_date',receiving_date,'revision',coalesce(rev,0),
  'can_edit',not done and kream_private.can_finalize_midland() and receiving_date>=
   (((clock_timestamp() at time zone 'America/Toronto')-interval '3 hours')::date+1));
end $$;
revoke all on function public.kream_midland_editable_bomb_plan(date) from public,anon;
grant execute on function public.kream_midland_editable_bomb_plan(date) to authenticated;

create or replace function public.kream_set_midland_bomb_quantity(receiving_date date,target_product text,new_quantity integer,expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rev bigint;
begin
 if auth.uid() is null or not kream_private.can_finalize_midland() then
  raise exception 'MIDLAND_MANAGER_REQUIRED' using errcode='42501';
 end if;
 if receiving_date is null or receiving_date<(((clock_timestamp() at time zone 'America/Toronto')-interval '3 hours')::date+1) then
  raise exception 'DATE_PAST' using errcode='22023';
 end if;
 if new_quantity is null or new_quantity<0 or new_quantity>100000
 or not exists(select 1 from kream_private.midland_bomb_plan(receiving_date) where product_id=target_product) then
  raise exception 'INVALID_QUANTITY' using errcode='22023';
 end if;
 -- Same lock as final submission: an edit is either wholly before or after it.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('midland-bombs:'||receiving_date::text,0));
 if exists(select 1 from kream_private.midland_bomb_runs r where r.receiving_date=kream_set_midland_bomb_quantity.receiving_date) then
  raise exception 'FIXED_ORDER_ALREADY_SUBMITTED' using errcode='40001';
 end if;
 select revision into rev from kream_private.midland_bomb_adjustments a where a.receiving_date=kream_set_midland_bomb_quantity.receiving_date for update;
 if expected_revision is null or coalesce(rev,0)<>expected_revision then
  raise exception 'FIXED_ORDER_CHANGED' using errcode='40001';
 end if;
 insert into kream_private.midland_bomb_adjustments(receiving_date,quantities,updated_by)
 values(receiving_date,jsonb_build_object(target_product,new_quantity),auth.uid())
 on conflict on constraint midland_bomb_adjustments_pkey do update set
  quantities=midland_bomb_adjustments.quantities||excluded.quantities,
  revision=midland_bomb_adjustments.revision+1,updated_by=auth.uid(),updated_at=now();
 return public.kream_midland_editable_bomb_plan(receiving_date);
end $$;
revoke all on function public.kream_set_midland_bomb_quantity(date,text,integer,bigint) from public,anon;
grant execute on function public.kream_set_midland_bomb_quantity(date,text,integer,bigint) to authenticated;

create or replace function kream_private.auto_submit_midland_bombs(for_date date default null, attach_order uuid default null)
returns integer language plpgsql security definer set search_path='' as $$
declare
 local_now timestamp := clock_timestamp() at time zone 'America/Toronto';
 target date := coalesce(for_date,local_now::date);
 actor uuid; oid uuid; snapshot jsonb;
 previous_sub text := current_setting('request.jwt.claim.sub',true);
 previous_claims text := current_setting('request.jwt.claims',true);
begin
 if for_date is null and extract(hour from local_now) <> 3 then return 0; end if;
 -- Activate today, with no historical backfill.
 if target < date '2026-12-02' or target < local_now::date then
  raise exception 'FIXED_ORDER_DATE_PAST' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('midland-bombs:'||target::text,0));
 if exists(select 1 from kream_private.midland_bomb_runs where receiving_date=target) then return 0; end if;

 select user_id into actor from public.kream_profiles
 where active and not coalesce(access_blocked,false) and role='owner'
 order by user_id limit 1;
 if actor is null then raise exception 'FIXED_ORDER_ADMIN_UNAVAILABLE'; end if;
 if exists(
  select 1 from kream_private.midland_bomb_effective_plan(target) s
  left join public.kream_catalog c on c.id=s.product_id
  where s.quantity>0 and (c.id is null or not c.active or c.archived
    or not c.unit_confirmed or c.order_unit not in ('EA','개'))
 ) then raise exception 'FIXED_ORDER_CATALOG_UNAVAILABLE'; end if;

 select jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',quantity) order by product_id)
 into snapshot from kream_private.midland_bomb_effective_plan(target) where quantity>0;
 if snapshot is null and attach_order is null then
  insert into kream_private.midland_bomb_runs(receiving_date,order_id,plan) values(target,null,'[]');
  return 1;
 end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);

 -- This is ADDITIONAL to manual/basket orders, as approved. Do not modify
 -- shared baskets, earlier orders, dispatch confirmations, stock or receipts.
 if attach_order is null then
  insert into public.kream_orders(source_draft_id,source_revision,created_by,store_id,delivery_date,note)
  values(gen_random_uuid(),1,actor,'midland',target,
   'Automatic fixed Kream Bomb schedule Receiving date '||to_char(target,'YYYYMMDD')||' Additional to manual orders')
  returning id into oid;
 else
  select id into oid from public.kream_orders where id=attach_order
   and store_id='midland' and delivery_date=target and status='submitted'
   and dispatch_finalized_at is null for update;
  if oid is null then raise exception 'FIXED_ORDER_ATTACH_INVALID'; end if;
 end if;
 insert into public.kream_order_items(order_id,product_id,name_ko,name_en,order_unit,quantity)
 select oid,c.id,c.name_ko,c.name_en,c.order_unit,s.quantity
 from kream_private.midland_bomb_effective_plan(target) s
 join public.kream_catalog c on c.id=s.product_id where s.quantity>0
 on conflict(order_id,product_id) do update
 set quantity=public.kream_order_items.quantity+excluded.quantity;
 insert into kream_private.midland_bomb_runs(receiving_date,order_id,plan) values(target,oid,coalesce(snapshot,'[]'::jsonb));
 perform set_config('request.jwt.claim.sub',coalesce(previous_sub,''),true);
 perform set_config('request.jwt.claims',coalesce(previous_claims,''),true);
 return 1;
end $$;
revoke all on function kream_private.auto_submit_midland_bombs(date,uuid) from public,anon,authenticated;



-- Preserve the positive-only response expected by cached older clients.
create or replace function public.kream_midland_fixed_bomb_plan(receiving_date date)
returns jsonb language sql security invoker set search_path='' as $$
 select payload || jsonb_build_object('items',coalesce((select jsonb_agg(i) from jsonb_array_elements(payload->'items') i where (i->>'quantity')::int>0),'[]'::jsonb))
 from (select public.kream_midland_editable_bomb_plan(receiving_date) as payload) p;
$$;
revoke all on function public.kream_midland_fixed_bomb_plan(date) from public,anon;
grant execute on function public.kream_midland_fixed_bomb_plan(date) to authenticated;
