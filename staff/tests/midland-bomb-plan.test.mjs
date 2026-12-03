import test from 'node:test';
import assert from 'node:assert/strict';
import {addFixedBombItems,fixedBombMarkup} from '../midland-bomb-plan.mjs';
test('fixed quantities add to manual quantities without mutating the basket',()=>{
 const manual=[{product_id:'milk',quantity:2}],fixed=[{product_id:'milk',quantity:5},{product_id:'taro',quantity:8}];
 assert.deepEqual(addFixedBombItems(manual,fixed).map(i=>[i.product_id,i.quantity]),[['milk',7],['taro',8]]);
 assert.equal(manual[0].quantity,2);
});
test('basket shows the pending plan expanded and marks previously ordered plans',()=>{
 const t=(ko,en)=>en,esc=s=>s.replaceAll('<','&lt;');
 const html=fixedBombMarkup({pending:true,items:[{product_id:'milk',quantity:5,name_ko:'밀크',name_en:'Milk'}]},{t,esc});
 assert.match(html,/<details open/);assert.match(html,/5 pcs/);assert.match(html,/Manually added Kream Bombs are extra/);
 assert.doesNotMatch(html,/<input/);
 assert.match(fixedBombMarkup({pending:false,order_id:'saved'},{t,esc}),/already ordered/);
});
