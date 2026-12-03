import test from 'node:test';import assert from 'node:assert/strict';
import {renderStorageDispatch,clearStorageDispatch} from '../dispatch-storage.mjs';import {stopWorkflows} from '../workflow-shared.mjs?v=20261126-approved-layout';
class Host{
 constructor(){this.nodes=[];this.isConnected=true;this.status={textContent:''};}
 set innerHTML(html){this.html=html;this.nodes=[...html.matchAll(/<(button|input|textarea)\b([^>]*)>/g)].map(([,tag,attrs])=>{const a=Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));return {attrs:a,dataset:Object.fromEntries(Object.entries(a).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5).replace(/-([a-z])/g,(_,s)=>s.toUpperCase()),v])),value:a.value||'',disabled:/\bdisabled\b/.test(attrs),classList:{toggle(){}},hasAttribute:k=>k in a,setAttribute(k,v){a[k]=v},setCustomValidity(){}};});}
 get innerHTML(){return this.html;}
 querySelectorAll(selector){const names=selector.split(',').map(s=>s.match(/^\[([^\]]+)\]$/)?.[1]).filter(Boolean);return this.nodes.filter(n=>names.some(k=>k in n.attrs));}
 querySelector(selector){return selector==='.storage-dispatch'?this:selector.startsWith('.')?this.status:this.querySelectorAll(selector)[0];}
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('one Midland bulk confirmation preserves completed missing zero and saves edited quantities for every source order',async()=>{
 const priorDoc=globalThis.document;globalThis.document={hidden:false,addEventListener(){},removeEventListener(){}};clearStorageDispatch();
 const catalog=['밀크','크림브륄레','타로'].map((name,i)=>({id:'p'+i,name_ko:name+' 크림밤',name_en:['Milk','Custard','Taro'][i]+' Kream Bomb',subgroup:'크림밤',order_unit:'EA',category:'빵류'}));
 const orders=[{id:'o1',store_id:'midland',status:'submitted',delivery_date:'2026-12-03',kream_order_items:catalog.map(p=>({product_id:p.id,order_unit:'EA',quantity:5}))},{id:'o2',store_id:'midland',status:'submitted',delivery_date:'2026-12-03',kream_order_items:[{product_id:'p0',order_unit:'EA',quantity:2}]}];
 let lines=orders.flatMap(o=>o.kream_order_items.map(p=>({order_id:o.id,product_id:p.product_id,basis_quantity:p.quantity,source_version:'0:',quantity:p.product_id==='p1'?0:p.quantity,checked:p.product_id==='p1',revision:1}))),saved=[];
 const channel={on(){return this},subscribe(){return this}},db={channel:()=>channel,removeChannel(){},async rpc(name,args){if(name==='kream_save_workflow_checks'){saved=args.changes.map(x=>({...x}));for(const x of saved){const old=lines.find(l=>l.order_id===x.order_id&&l.product_id===x.product_id);assert.equal(x.revision,old.revision);Object.assign(old,x,{revision:old.revision+1});}}return {data:structuredClone(lines)}}};
 const host=new Host(),c={date:'2026-12-03',catalog,orders,dispatches:[],stores:[{id:'midland',name:'Midland'}],db,lang:'ko',t:ko=>ko};
 try{renderStorageDispatch(host,c);await flush();await flush();const milk=host.querySelectorAll('[data-sd-input]').find(i=>i.attrs['aria-label'].includes('밀크'));assert.ok(milk);const all=host.querySelector('[data-sd-all]');assert.ok(all);milk.value='';milk.oninput();await all.onclick();assert.equal(saved.length,0);milk.value='4';milk.oninput();await all.onclick();assert.deepEqual(saved.map(x=>[x.order_id,x.product_id,x.quantity]).sort(),[['o1','p0',4],['o1','p2',5],['o2','p0',0]]);assert.ok(saved.every(x=>x.checked));assert.equal(lines.find(x=>x.product_id==='p1').quantity,0);assert.equal(host.querySelectorAll('[data-sd-all]').length,0);assert.match(host.innerHTML,/출고 확인 완료 3/);}finally{stopWorkflows();clearStorageDispatch();globalThis.document=priorDoc;}
});
