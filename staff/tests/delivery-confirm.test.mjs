import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmDeliveryDate} from '../delivery-date.mjs';

function documentFixture({emitClose=false,throwClose=false}={}){
 const elements=[];
 const doc={body:{append(e){elements.push(e);}},createElement(tag){const e={tag,children:[],dataset:{},setAttribute(){},append(...nodes){this.children.push(...nodes);},showModal(){this.open=true;},focus(){},remove(){this.removed=true;},close(){if(throwClose)throw Error('Browser dialog close failed');this.open=false;if(emitClose)this.onclose?.();}};elements.push(e);return e;}};
 return {doc,elements};
}
test('confirm continues immediately even when the browser never emits close',async()=>{
 const f=documentFixture(),pending=confirmDeliveryDate('2099-01-01',{doc:f.doc});
 f.elements.find(e=>e.tag==='button'&&e.className==='primary').onclick();
 const outcome=await Promise.race([pending,new Promise(r=>setTimeout(()=>r('stuck'),30))]);
 assert.equal(outcome,true);
 assert.equal(f.elements.find(e=>e.className==='delivery-date-overlay').removed,true);
});
test('change date cancels without waiting for close and tolerates browser close errors',async()=>{
 const f=documentFixture({throwClose:true}),pending=confirmDeliveryDate('2099-01-01',{doc:f.doc});
 f.elements.find(e=>e.tag==='button'&&e.className!=='primary').onclick();
 assert.equal(await pending,false);
});
test('repeated confirm and subsequent close settle once',async()=>{
 const f=documentFixture({emitClose:true}),pending=confirmDeliveryDate('2099-01-01',{doc:f.doc});let calls=0;pending.then(()=>calls++);
 const button=f.elements.find(e=>e.tag==='button'&&e.className==='primary');button.onclick();button.onclick();
 assert.equal(await pending,true);assert.equal(calls,1);
});
test('confirmation is independent of native showModal and survives cleanup errors',async()=>{
 const f=documentFixture();const create=f.doc.createElement;
 f.doc.createElement=tag=>{const el=create(tag);el.showModal=()=>{throw Error('Unsupported mobile dialog')};el.remove=()=>{throw Error('DOM cleanup failed')};return el;};
 const pending=confirmDeliveryDate('2099-01-01',{doc:f.doc});
 f.elements.find(e=>e.tag==='button'&&e.className==='primary').onclick();
 assert.equal(await pending,true);
});
