import test from 'node:test';
import assert from 'node:assert/strict';
import {revealStorageRow} from '../dispatch-storage.mjs';
import {buildStorageRows} from '../dispatch-storage-model.mjs';
test('all four unconfirmed sourdough varieties remain in Frozen preparation',()=>{
 const names=['검은깨','무화과','바질토마토','더블초코'];
 const catalog=names.map((n,i)=>({id:'bread-'+i,name_ko:n+' 사워도우',subgroup:'사워도우',category:'빵류',order_unit:'개'}));
 const order={id:'finch',store_id:'finch',delivery_date:'2026-11-30',status:'submitted',kream_order_items:catalog.map(p=>({product_id:p.id,name_ko:p.name_ko,order_unit:'개',quantity:4}))};
 const {rows}=buildStorageRows([order],catalog,[],order.delivery_date);
 assert.equal(rows.length,4);assert.ok(rows.every(r=>r.zone==='frozen'&&r.stores.finch===4));
});
test('Find unchecked opens the matching zone and scrolls to the exact row without editing quantities',()=>{
 const tabs=['frozen','ambient','supplies'].map(sdZone=>({dataset:{sdZone},setAttribute(k,v){this[k]=v;}}));
 const panels=tabs.map(t=>({id:'sd-zone-'+t.dataset.sdZone,hidden:true}));let moved=0;
 const row={quantity:4,classList:{add(c){assert.equal(c,'sd-located');}},scrollIntoView(){moved++;}};
 const root={querySelectorAll(s){return s==='[data-sd-zone]'?tabs:s==='[role=tabpanel]'?panels:[];},querySelector(s){assert.equal(s,'[data-sd-row="3"]');return row;}};
 assert.equal(revealStorageRow(root,'frozen',3),true);assert.equal(tabs[0]['aria-selected'],'true');assert.equal(panels[0].hidden,false);assert.equal(panels[1].hidden,true);assert.equal(moved,1);assert.equal(row.quantity,4);
});
