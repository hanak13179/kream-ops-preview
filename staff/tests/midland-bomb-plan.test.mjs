import test from 'node:test';
import assert from 'node:assert/strict';
import {addFixedBombItems,fixedBombMarkup,validFixedBombQuantity} from '../midland-bomb-plan.mjs';
test('fixed quantities add to manual quantities without mutating the basket',()=>{
 const manual=[{product_id:'milk',quantity:2}],fixed=[{product_id:'milk',quantity:5},{product_id:'taro',quantity:8}];
 assert.deepEqual(addFixedBombItems(manual,fixed).map(i=>[i.product_id,i.quantity]),[['milk',7],['taro',8]]);
 assert.equal(manual[0].quantity,2);
});
test('date-scoped editable quantities use direct inputs without stepper arrows and omit zero items on submission',()=>{
 const t=(ko,en)=>en,esc=s=>s;
 const html=fixedBombMarkup({pending:true,can_edit:true,items:[{product_id:'milk',quantity:7,name_en:'Milk'},{product_id:'lotus',quantity:0,name_en:'Lotus'}]},{t,esc});
 assert.match(html,/data-fixed-bomb="milk"/);assert.match(html,/data-fixed-bomb="lotus"/);assert.match(html,/receiving date only/);
 assert.doesNotMatch(fixedBombMarkup({pending:true,can_edit:true,items:[{product_id:'milk',quantity:7,name_en:'Milk'}]},{t,esc,locked:true}),/<input/);
 assert.deepEqual(addFixedBombItems([],[{product_id:'milk',quantity:0}]),[]);
 for(const q of ['',-1,1.5,'abc',100001])assert.equal(validFixedBombQuantity(q),false);
 for(const q of [0,'7',140])assert.equal(validFixedBombQuantity(q),true);
});
test('basket shows the pending plan expanded and marks previously ordered plans',()=>{
 const t=(ko,en)=>en,esc=s=>s.replaceAll('<','&lt;');
 const html=fixedBombMarkup({pending:true,items:[{product_id:'milk',quantity:5,name_ko:'밀크',name_en:'Milk'}]},{t,esc});
 assert.match(html,/<details open/);assert.match(html,/5 pcs/);assert.match(html,/Manually added Kream Bombs are extra/);
 assert.doesNotMatch(html,/<input/);
 assert.match(fixedBombMarkup({pending:false,order_id:'saved'},{t,esc}),/already ordered/);
});
