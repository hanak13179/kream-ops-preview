-- 배달 위치·거리 기록
--  * 공장(배달 기사)이 '배달 시작' → 앱이 5분마다 마지막 위치와 누적 km를 보내요 → '배달 끝'.
--  * 매장 직원은 배달 중일 때만 마지막 위치를 봐요. 지나온 길(경로)은 저장하지 않아요.
--  * '배달 끝'을 누르면 위치는 지우고 km·시간만 남겨요 (구글 시트 '딜리버리 데이터'에도 한 줄).
begin;
create table public.kream_delivery_runs(
 id uuid primary key,
 driver_id uuid not null references public.kream_profiles(user_id),
 driver_name text not null default '' check(char_length(driver_name)<=80),
 delivery_date date not null,
 started_at timestamptz not null default now(),
 ended_at timestamptz,
 km numeric(8,2) not null default 0 check(km>=0 and km<=2000),
 last_lat double precision check(last_lat between -90 and 90),
 last_lng double precision check(last_lng between -180 and 180),
 last_accuracy_m real check(last_accuracy_m>=0),
 last_at timestamptz,
 sheet_logged_at timestamptz,
 check((last_lat is null)=(last_lng is null)),
 check(ended_at is null or (last_lat is null and last_lng is null))
);
-- 기사 한 명당 진행 중인 배달은 하나만
create unique index kream_delivery_one_active on public.kream_delivery_runs(driver_id) where ended_at is null;
create index kream_delivery_date_idx on public.kream_delivery_runs(delivery_date desc);
alter table public.kream_delivery_runs enable row level security;
revoke all on public.kream_delivery_runs from public,anon,authenticated;
grant select on public.kream_delivery_runs to authenticated;
-- 진행 중인 배달: 모든 직원이 봐요 (매장에서 위치 확인). 끝난 배달(km 기록): 공장·사장만.
create policy delivery_read on public.kream_delivery_runs for select to authenticated using(
 exists(select 1 from public.kream_profiles p where p.user_id=auth.uid() and p.active and not coalesce(p.access_blocked,false)) and (ended_at is null or driver_id=auth.uid() or kream_private.current_role() in ('owner','factory')));

-- 배달 시작: 이미 진행 중이면 그 배달을 이어가요 (앱을 다시 열어도 같은 배달)
create function public.kream_start_delivery(request_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare existing public.kream_delivery_runs%rowtype; who text;
begin
 if auth.uid() is null or request_id is null or not coalesce(kream_private.can_factory_checklist(false),false) then raise exception 'Factory access required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('kream-delivery:'||auth.uid()::text,0));
 select * into existing from public.kream_delivery_runs where driver_id=auth.uid() and ended_at is null;
 if found then return existing.id;end if;
 select * into existing from public.kream_delivery_runs where id=request_id;
 if found then
  if existing.driver_id<>auth.uid() then raise exception 'Delivery conflict' using errcode='42501';end if;
  return existing.id;   -- 같은 요청 재시도 (이미 끝난 배달)
 end if;
 select left(coalesce(nullif(display_name,''),'Staff'),80) into who from public.kream_profiles where user_id=auth.uid();
 insert into public.kream_delivery_runs(id,driver_id,driver_name,delivery_date)
 values(request_id,auth.uid(),coalesce(who,'Staff'),(now() at time zone 'America/Toronto')::date);
 return request_id;
end;$$;

-- 5분마다: 마지막 위치 + 기기에서 잰 누적 km (줄어들지 않아요)
create function public.kream_update_delivery(run_id uuid,lat double precision,lng double precision,accuracy_m real,total_km numeric) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(kream_private.can_factory_checklist(false),false) then raise exception 'Factory access required' using errcode='42501';end if;
 if lat is null or lng is null or lat not between -90 and 90 or lng not between -180 and 180 or lat::text in ('NaN','Infinity','-Infinity') or lng::text in ('NaN','Infinity','-Infinity')
    or total_km is null or total_km::text in ('NaN','Infinity','-Infinity') or total_km<0 or total_km>2000 or (accuracy_m is not null and (accuracy_m<0 or accuracy_m::text in ('NaN','Infinity','-Infinity'))) then raise exception 'Invalid location' using errcode='22023';end if;
 update public.kream_delivery_runs set last_lat=lat,last_lng=lng,last_accuracy_m=accuracy_m,last_at=now(),km=greatest(km,round(total_km,2))
  where id=run_id and driver_id=auth.uid() and ended_at is null;
 if not found then raise exception 'Delivery not active' using errcode='40001';end if;
end;$$;

-- 배달 끝: 위치는 지우고 km·시간만 남겨요. 같은 요청을 다시 보내도 같은 결과.
create function public.kream_end_delivery(run_id uuid,total_km numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.kream_delivery_runs%rowtype;
begin
 if auth.uid() is null or not coalesce(kream_private.can_factory_checklist(false),false) then raise exception 'Factory access required' using errcode='42501';end if;
 if total_km is null or total_km::text in ('NaN','Infinity','-Infinity') or total_km<0 or total_km>2000 then raise exception 'Invalid distance' using errcode='22023';end if;
 update public.kream_delivery_runs set ended_at=coalesce(ended_at,now()),km=case when ended_at is null then greatest(km,round(total_km,2)) else km end,
   last_lat=null,last_lng=null,last_accuracy_m=null
  where id=run_id and driver_id=auth.uid() returning * into r;
 if not found then raise exception 'Unknown delivery' using errcode='42501';end if;
 return jsonb_build_object('id',r.id,'driver_name',r.driver_name,'delivery_date',r.delivery_date,'started_at',r.started_at,'ended_at',r.ended_at,'km',r.km,'sheet_logged_at',r.sheet_logged_at);
end;$$;

-- 시트에 한 줄 남긴 뒤 표시 (못 남긴 배달은 다음에 앱이 다시 보내요)
create function public.kream_mark_delivery_logged(run_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(kream_private.can_factory_checklist(false),false) then raise exception 'Factory access required' using errcode='42501';end if;
 update public.kream_delivery_runs set sheet_logged_at=coalesce(sheet_logged_at,now()) where id=run_id and driver_id=auth.uid() and ended_at is not null;
 if not found then raise exception 'Unknown delivery' using errcode='42501';end if;
end;$$;

revoke all on function public.kream_start_delivery(uuid),public.kream_update_delivery(uuid,double precision,double precision,real,numeric),
 public.kream_end_delivery(uuid,numeric),public.kream_mark_delivery_logged(uuid) from public,anon;
grant execute on function public.kream_start_delivery(uuid),public.kream_update_delivery(uuid,double precision,double precision,real,numeric),
 public.kream_end_delivery(uuid,numeric),public.kream_mark_delivery_logged(uuid) to authenticated;
commit;
