-- 판매량 자동 최소수량: Clover에 연결된 품목의 최근 14일 판매로 "다음 배송일 하루치"를 계산해요.
-- 매니저가 최소수량을 정한 품목은 그 값이 먼저예요 (앱 staff/sheet-recommendations.mjs withSheetRule).
-- 올림은 재고 화면의 낱개 단위로 계산한 뒤 내부 트레이/봉 단위로 환산합니다.
-- 계산: (14일 하루 평균 + 같은 요일 평균) / 2 × 1.15 (15% 여유), 올림. 판매 기록이 7일 이상일 때만.
create or replace function public.kream_sales_minimums(target_store text, target_date date)
returns table(product_id text, base numeric, daily_avg numeric, same_day_avg numeric, days integer)
language plpgsql stable security definer set search_path='' as $$
declare started date; first_day date; last_day date; covered integer; same_count integer;
begin
 if auth.uid() is null or not (coalesce(kream_private.can_order_store(target_store),false) or (target_store in ('downtown','richmond-hill','finch') and coalesce(kream_private.can_factory_checklist(true),false))) then raise exception 'Sales minimums denied' using errcode='42501'; end if;
 if target_store='midland' or target_date is null then return; end if;
 select (c.inventory_started_at at time zone 'America/Toronto')::date into started from public.kream_clover_connections c where c.store_id=target_store;
 if started is null then return; end if;
 last_day:=least(target_date-1,(now() at time zone 'America/Toronto')::date-1);
 first_day:=greatest(last_day-13,started);
 covered:=last_day-first_day+1;
 if covered<7 then return; end if;
 select count(*) into same_count from generate_series(first_day,last_day,interval '1 day') g where extract(dow from g)=extract(dow from target_date);
 return query
 with sold as (
  select m.product_id pid,(s.sold_at at time zone 'America/Toronto')::date d,coalesce(s.stock_quantity,s.quantity*m.stock_per_sale) q
  from public.kream_clover_stock_sales s
  join public.kream_clover_items m on m.store_id=s.store_id and m.clover_item_id=s.clover_item_id
  where s.store_id=target_store and m.enabled and m.product_id is not null and (s.product_id is null or s.product_id=m.product_id)
   and s.sold_at>=(first_day::timestamp at time zone 'America/Toronto') and s.sold_at<((last_day+1)::timestamp at time zone 'America/Toronto')
 ), per as (
  select pid,sum(q)/covered daily,coalesce(sum(q) filter (where extract(dow from d)=extract(dow from target_date)),0)/greatest(same_count,1) same
  from sold group by pid
 )
 select pid,ceil(((daily+same)/2)*1.15*(case when pid in ('midland-sheet-chocolate-cheesecake','midland-sheet-cream-cheesecake-plain','midland-sheet-cream-cheesecake-pistachio','midland-sheet-cream-cheesecake-earl-grey','midland-sheet-cream-cheesecake-yuzu','midland-sheet-cream-cheesecake-chestnut','midland-sheet-cream-cheesecake-tiramisu','midland-sheet-cream-cheesecake-fig','cheesecake','sheet-9fad2225f6','sheet-e7cab97855','sheet-39cdeb9512','sheet-04562b9807','sheet-9fbb33a000','sheet-08ea6b9890') then 10 when pid in ('cookie','sheet-c4bd38d984','sheet-4c1b6660cd') then 20 else 1 end))/(case when pid in ('midland-sheet-chocolate-cheesecake','midland-sheet-cream-cheesecake-plain','midland-sheet-cream-cheesecake-pistachio','midland-sheet-cream-cheesecake-earl-grey','midland-sheet-cream-cheesecake-yuzu','midland-sheet-cream-cheesecake-chestnut','midland-sheet-cream-cheesecake-tiramisu','midland-sheet-cream-cheesecake-fig','cheesecake','sheet-9fad2225f6','sheet-e7cab97855','sheet-39cdeb9512','sheet-04562b9807','sheet-9fbb33a000','sheet-08ea6b9890') then 10 when pid in ('cookie','sheet-c4bd38d984','sheet-4c1b6660cd') then 20 else 1 end),round(daily,2),round(same,2),covered from per where daily>0;
end$$;
revoke all on function public.kream_sales_minimums(text,date) from public,anon;
grant execute on function public.kream_sales_minimums(text,date) to authenticated;
