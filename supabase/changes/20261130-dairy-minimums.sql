-- 우유·오트·아몬드 최소수량 (2026-11-30, 사장 결정)
--  * 우유 2%: 모든 매장 6봉 (평일·주말 같게)
--  * 오트 밀크, 아몬드 밀크: 모든 매장 2팩
-- 발주 계산은 '기준 수량 − 지금 재고 − 오고 있는 양'이라서, 매니저 규칙(평일·주말 기준)과 최소수량을 같은 값으로 맞춰요.
-- 앱의 '최소수량 설정' 화면에서 저장한 것처럼 revision을 올려서, 열려 있던 화면이 옛 값으로 덮어쓰지 않게 해요.
-- 다시 실행해도 결과는 같아요.
begin;
do $$
declare who uuid; n_rules int; n_stock int;
begin
 select user_id into who from public.kream_profiles where active and not coalesce(access_blocked,false) and role='owner' order by user_id limit 1;
 if who is null then raise exception 'No active owner account to record as editor'; end if;

 with v(product_id,qty) as (values ('milk',6::numeric),('oat',2),('sheet-95962d88b9',2)),
      targets as (select s.id store_id,v.product_id,v.qty from v
                  join public.kream_catalog c on c.id=v.product_id
                  cross join public.kream_stores s where s.id in ('downtown','midland','richmond-hill','finch'))
 insert into public.kream_stock_rules(store_id,product_id,weekday_base,weekend_base,updated_by)
 select store_id,product_id,qty,qty,who from targets
 on conflict(store_id,product_id) do update set weekday_base=excluded.weekday_base,weekend_base=excluded.weekend_base,
   revision=kream_stock_rules.revision+1,updated_by=excluded.updated_by,updated_at=clock_timestamp()
  where kream_stock_rules.weekday_base is distinct from excluded.weekday_base or kream_stock_rules.weekend_base is distinct from excluded.weekend_base;
 get diagnostics n_rules = row_count;

 insert into public.kream_stock(store_id,product_id,on_hand,minimum,counted_by)
 select s.id,v.product_id,null,v.qty,who
 from (values ('milk',6::numeric),('oat',2),('sheet-95962d88b9',2)) v(product_id,qty)
 join public.kream_catalog c on c.id=v.product_id
 cross join public.kream_stores s where s.id in ('downtown','midland','richmond-hill','finch')
 on conflict(store_id,product_id) do update set minimum=excluded.minimum,revision=kream_stock.revision+1,updated_at=clock_timestamp()
 where kream_stock.minimum is distinct from excluded.minimum;
 get diagnostics n_stock = row_count;

 raise notice 'dairy minimums: % rules set, % stock minimums updated', n_rules, n_stock;
end $$;
commit;

-- 확인 (읽기 전용): 매장별 우유·오트·아몬드 기준
-- select r.store_id, c.name_ko, r.weekday_base 평일, r.weekend_base 주말, s.minimum 최소수량
--   from public.kream_stock_rules r join public.kream_catalog c on c.id=r.product_id
--   left join public.kream_stock s on s.store_id=r.store_id and s.product_id=r.product_id
--  where r.product_id in ('milk','oat','sheet-95962d88b9') order by r.store_id, c.name_ko;
