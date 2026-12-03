import test from 'node:test';import assert from 'node:assert/strict';
import {groupPending} from '../receiving-early.mjs';
test('공장 확정 전 입고: 발주별로 묶고 공장이 저장한 수량을 보여줘요',()=>{
  const rows=[{order_id:'o1',delivery_date:'2026-12-03',product_id:'a',name_ko:'우유',order_unit:'개',ordered:6,quantity:4,factory_saved:true},
    {order_id:'o1',delivery_date:'2026-12-03',product_id:'b',name_ko:'오트밀크',order_unit:'개',ordered:2,quantity:2,factory_saved:false},
    {order_id:'o2',delivery_date:'2026-12-04',product_id:'a',name_ko:'우유',order_unit:'개',ordered:3,quantity:3,factory_saved:false}];
  const g=groupPending(rows);
  assert.equal(g.length,2);
  assert.deepEqual(g[0].items.map(p=>[p.product_id,p.ordered,p.quantity,p.saved]),[['a',6,4,true],['b',2,2,false]]);
});

import {pendingQuantity} from '../receiving-early.mjs';
test('early receiving shows canonical box quantities and translates units',()=>{assert.equal(pendingQuantity({product_id:'chewy',unit:'EA',quantity:32},'en'),'0.5 box');assert.equal(pendingQuantity({product_id:'milk',unit:'EA',quantity:4},'en'),'4 pcs');});
