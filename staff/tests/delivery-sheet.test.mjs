import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../../integrations/delivery-sheet/Code.gs',import.meta.url),'utf8');
function harness(){
 const rows=[['Date','Driver','Start','End','Minutes','km','ID']],calls=[];
 const sheet={getLastRow:()=>rows.length,appendRow:r=>rows.push(r),deleteRow:n=>rows.splice(n-1,1),getRange:(row,col,height=1,width=1)=>({getValues:()=>rows.slice(row-1,row-1+height).map(r=>r.slice(col-1,col-1+width)),setNumberFormat(){}})};
 const run={id:'6802ff98-f696-4f14-9f4e-3c19baf491d0',driver_id:'driver',driver_name:'=unsafe',delivery_date:'2026-12-01',started_at:'2026-12-01T14:00:00Z',ended_at:'2026-12-01T14:10:00Z',km:12.34};
 const ctx=vm.createContext({SpreadsheetApp:{openById:id=>{assert.equal(id,'10vA8in4mS06qQqaqb5jJVUXF3K8AtF31EOdRjEtZ_S0');return {getSheetByName:()=>sheet};}},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},Utilities:{formatDate:d=>d.toISOString().slice(11,16)},ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType(){return this;},getContent:()=>s})},UrlFetchApp:{fetch:(url,opts)=>{calls.push({url,opts});return {getResponseCode:()=>opts.headers.Authorization==='Bearer valid'?200:401,getContentText:()=>JSON.stringify(url.includes('/auth/')?{id:'driver'}:[run])};}}});
 vm.runInContext(source,ctx);
 return {ctx,run,rows,calls,post:body=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify(body)}}).getContent())};
}
test('delivery sheet verifies session and records only authoritative completed driver data once',()=>{
 const h=harness(),body={action:'logDelivery',run_id:h.run.id,access_token:'valid',row:{driver:'forged',km:1999}};
 assert.equal(h.post(body).ok,true);assert.equal(h.post(body).duplicate,true);assert.equal(h.rows.length,2);
 assert.equal(h.rows[1][1],"'=unsafe");assert.equal(h.rows[1][4],10);assert.equal(h.rows[1][5],12.34);
 assert.equal(h.calls.every(c=>c.opts.headers.Authorization==='Bearer valid'),true);
 assert.equal(h.rows[1].includes('valid'),false);
});
test('delivery sheet denies missing/invalid tokens, other drivers and unfinished runs',()=>{
 const h=harness(),body={action:'logDelivery',run_id:h.run.id,access_token:'valid'};
 assert.equal(h.post({}).ok,false);assert.equal(h.post({...body,access_token:'invalid'}).ok,false);
 h.run.driver_id='another-driver';assert.equal(h.post(body).ok,false);
 h.run.driver_id='driver';h.run.ended_at=null;assert.equal(h.post(body).ok,false);assert.equal(h.rows.length,1);
});
