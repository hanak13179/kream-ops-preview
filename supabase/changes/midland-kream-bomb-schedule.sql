-- Midland daily Kream Bomb plan, expressed in pieces by RECEIVING weekday.
-- Mon-Thu blanks for Chocolate/Lotus/Black Sesame are zero (daily total 60).
create or replace function kream_private.midland_bomb_plan(receiving_date date)
returns table(product_id text, quantity integer)
language sql immutable set search_path='' as $$
 select v.product_id, case extract(dow from receiving_date)::integer
   when 5 then v.fri when 6 then v.sat when 0 then v.sun else v.mon_thu end
 from (values
  ('bomb-milk',5,7,9,8),
  ('bomb-custard',7,10,15,11),
  ('bomb-tiramisu',6,8,11,9),
  ('bomb-potato',3,4,5,4),
  ('bomb-strawberry',6,8,10,9),
  ('bomb-blueberry',5,7,9,8),
  ('bomb-yuzu',5,8,10,9),
  ('bomb-matcha',5,8,10,9),
  ('bomb-earl-grey',5,8,10,9),
  ('bomb-taro',5,8,10,9),
  ('bomb-pistachio',4,6,8,7),
  ('midland-sheet-bomb-mochi-kataifi',4,6,9,8),
  ('bomb-chocolate',0,6,9,7),
  ('bomb-lotus',0,6,8,7),
  ('bomb-black-sesame',0,5,7,6)
 ) v(product_id,mon_thu,fri,sat,sun);
$$;
revoke all on function kream_private.midland_bomb_plan(date) from public,anon,authenticated;

-- A private per-receiving-date ledger prevents duplicate runs, including after
-- a manager cancels/edits the generated order. Never recreate a cancelled run.
create table if not exists kream_private.midland_bomb_runs (
 receiving_date date primary key,
 order_id uuid not null unique references public.kream_orders(id),
 plan jsonb not null,
 created_at timestamptz not null default now()
);
alter table kream_private.midland_bomb_runs enable row level security;
revoke all on kream_private.midland_bomb_runs from public,anon,authenticated;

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
  select 1 from kream_private.midland_bomb_plan(target) s
  left join public.kream_catalog c on c.id=s.product_id
  where s.quantity>0 and (c.id is null or not c.active or c.archived
    or not c.unit_confirmed or c.order_unit not in ('EA','개'))
 ) then raise exception 'FIXED_ORDER_CATALOG_UNAVAILABLE'; end if;

 select jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',quantity) order by product_id)
 into snapshot from kream_private.midland_bomb_plan(target) where quantity>0;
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
 from kream_private.midland_bomb_plan(target) s
 join public.kream_catalog c on c.id=s.product_id where s.quantity>0
 on conflict(order_id,product_id) do update
 set quantity=public.kream_order_items.quantity+excluded.quantity;
 insert into kream_private.midland_bomb_runs(receiving_date,order_id,plan) values(target,oid,snapshot);
 perform set_config('request.jwt.claim.sub',coalesce(previous_sub,''),true);
 perform set_config('request.jwt.claims',coalesce(previous_claims,''),true);
 return 1;
end $$;
revoke all on function kream_private.auto_submit_midland_bombs(date,uuid) from public,anon,authenticated;

-- Store members may view the fixed plan but cannot execute the scheduler.
create or replace function public.kream_midland_fixed_bomb_plan(receiving_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare linked uuid; rows jsonb;
begin
 if auth.uid() is null or not kream_private.can_order_store('midland') then
  raise exception 'Fixed plan access denied' using errcode='42501';
 end if;
 select order_id into linked from kream_private.midland_bomb_runs where midland_bomb_runs.receiving_date=kream_midland_fixed_bomb_plan.receiving_date;
 select jsonb_agg(jsonb_build_object('product_id',s.product_id,'quantity',s.quantity,
  'name_ko',c.name_ko,'name_en',c.name_en,'order_unit',c.order_unit) order by c.name_ko)
 into rows from kream_private.midland_bomb_plan(receiving_date) s
 join public.kream_catalog c on c.id=s.product_id where s.quantity>0;
 return jsonb_build_object('pending',receiving_date>=date '2026-12-02' and linked is null,
  'order_id',linked,'items',rows,'delivery_date',receiving_date);
end $$;
revoke all on function public.kream_midland_fixed_bomb_plan(date) from public,anon;
grant execute on function public.kream_midland_fixed_bomb_plan(date) to authenticated;

-- Manual final submission atomically includes the fixed plan once.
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
  insert into public.kream_order_items(order_id,product_id,name_ko,name_en,order_unit,quantity) values(oid,p.id,p.name_ko,p.name_en,p.order_unit,q);
 end loop;
 if b.store_id='midland' and b.delivery_date>=date '2026-12-02' then
  perform kream_private.auto_submit_midland_bombs(b.delivery_date,oid);
 end if;
 update public.kream_store_baskets set submitted_order_id=oid,updated_by=auth.uid() where id=b.id;
 return oid;
end $function$;


-- Reuse the existing DST-aware job, rather than registering a second timer.
select cron.schedule('kream-auto-submit-baskets','5 7,8 * * *',
 'select kream_private.auto_submit_baskets(); select kream_private.auto_submit_midland_bombs();');
