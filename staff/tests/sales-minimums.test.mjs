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
