import test from 'node:test';import assert from 'node:assert/strict';
import {withSheetRule} from '../sheet-recommendations.mjs';
import {recommendation} from '../replenishment.mjs';
test('판매량 자동 최소수량: 매니저 값이 없을 때만, 남은 재고만큼 빼고 시켜요',()=>{
  const sales={base:6,daily_avg:5.1};
  const auto=withSheetRule(undefined,undefined,{minimum:null},sales);
  assert.equal(auto.weekday_base,6);assert.equal(auto.sales_auto,true);
  assert.equal(recommendation({on_hand:2},auto,'2026-12-02').quantity,4);
  assert.equal(recommendation({on_hand:9},auto,'2026-12-02').quantity,0);   // 많이 남으면 0
  assert.equal(withSheetRule(undefined,{match_status:'ready',order_quantity:10},{minimum:3},sales).weekday_base,3);   // 매니저 최소수량이 먼저
  assert.equal(withSheetRule({weekday_base:8},undefined,{minimum:null},sales).weekday_base,8);
  assert.equal(withSheetRule(undefined,{match_status:'ready',order_quantity:10},{minimum:null},sales).weekday_base,6);   // 시트 추천보다 판매량이 먼저
  assert.equal(withSheetRule(undefined,{match_status:'ready',order_quantity:10},{minimum:null},null).weekday_base,10);
});
import {cakeBoard,isCake} from '../hr-logic.mjs';
test('HR 케이크 표: 매장별 재고·평균 판매·남은 일수, 예약 케이크·쿠키 제외',()=>{
  const catalog=[{id:'rc',name_ko:'레어치즈케이크 플레인',category:'디저트',subgroup:'레어치즈케이크'},{id:'wc',name_ko:'라즈베리 홀케이크',category:'디저트',subgroup:'홀케이크'},{id:'res',name_ko:'예약 케이크',category:'디저트',subgroup:'홀케이크'},{id:'ck',name_ko:'피칸쿠키',category:'디저트',subgroup:'쿠키'}];
  assert.deepEqual(catalog.filter(isCake).map(p=>p.id),['rc','wc']);
  const b=cakeBoard({catalog,stock:[{store_id:'richmond-hill',product_id:'rc',on_hand:9},{store_id:'richmond-hill',product_id:'wc',on_hand:1}],sales:{'richmond-hill':[{product_id:'rc',daily_avg:3,same_day_avg:4},{product_id:'wc',daily_avg:2,same_day_avg:2}]},stores:['richmond-hill','finch']});
  assert.deepEqual(b['richmond-hill'].map(r=>[r.id,r.onHand,r.avg,r.days]),[['wc',1,2,0.5],['rc',9,3,3]]);   // 빨리 떨어지는 것부터
  assert.deepEqual(b.finch,[]);
});

test('manual minimum including zero wins even without a sheet row or with availability-only recommendations',()=>{
 for(const entry of [undefined,{match_status:'availability'}]){
  assert.equal(withSheetRule(undefined,entry,{minimum:0},{base:9}).weekday_base,0);
  assert.equal(withSheetRule(undefined,entry,{minimum:3},{base:9}).weekday_base,3);
 }
});
test('cake cards convert ten-slice trays to pieces for both current stock and sales',()=>{
 const r=cakeBoard({catalog:[{id:'cheesecake',name_ko:'플레인 치즈케익',name_en:'Plain Cheesecake',category:'디저트',subgroup:'치즈케이크',order_unit:'Tray'}],stock:[{store_id:'finch',product_id:'cheesecake',on_hand:.5}],sales:{finch:[{product_id:'cheesecake',daily_avg:.2,same_day_avg:.3}]},stores:['finch']}).finch[0];
 assert.equal(r.onHand,5);assert.equal(r.avg,2);assert.equal(r.sameDay,3);assert.equal(r.days,2.5);assert.equal(r.unit,'pcs');assert.equal(r.nameEn,'Plain Cheesecake');
});
