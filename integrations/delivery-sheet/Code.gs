// Only confirmed records read with the signed-in driver's Supabase permissions are written.
const DELIVERY_BOOK = '10vA8in4mS06qQqaqb5jJVUXF3K8AtF31EOdRjEtZ_S0';
const DELIVERY_API = 'https://imkhosgnkgwchoyrqczw.supabase.co';
const DELIVERY_PUBLIC_KEY = 'sb_publishable_ISqCCHUBASP2sKEqEM04Lg_Jnft4D-y';
const TAB = 'Delivery Log';

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    if (body.action !== 'logDelivery' || !/^[0-9a-f-]{36}$/i.test(body.run_id || '') || !body.access_token) return reply({ok:false,error:'INVALID_REQUEST'});
    const headers = {apikey:DELIVERY_PUBLIC_KEY,Authorization:'Bearer '+body.access_token};
    const user = apiRead('/auth/v1/user',headers);
    if (!user.id) return reply({ok:false,error:'AUTH_REQUIRED'});
    const rows = apiRead('/rest/v1/kream_delivery_runs?id=eq.'+encodeURIComponent(body.run_id)+'&select=id,driver_id,driver_name,delivery_date,started_at,ended_at,km',headers);
    const run = rows[0];
    if (!run || run.driver_id !== user.id || !run.ended_at) return reply({ok:false,error:'COMPLETED_DRIVER_RECORD_REQUIRED'});
    return reply(writeDelivery(run));
  } catch (err) { return reply({ok:false,error:'DELIVERY_SYNC_FAILED'}); }
}
function apiRead(path,headers) {
  const res=UrlFetchApp.fetch(DELIVERY_API+path,{headers:headers,muteHttpExceptions:true});
  if(res.getResponseCode()!==200) throw new Error('AUTH_OR_RECORD_DENIED');
  return JSON.parse(res.getContentText());
}
function writeDelivery(run) {
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try {
    const sheet=SpreadsheetApp.openById(DELIVERY_BOOK).getSheetByName(TAB);
    const last=sheet.getLastRow();
    if(last>1 && sheet.getRange(2,7,last-1,1).getValues().some(r=>String(r[0])===String(run.id))) return {ok:true,duplicate:true};
    const safe=s=>/^[=+@-]/.test(String(s))?"'"+s:String(s);
    const stamp=iso=>Utilities.formatDate(new Date(iso),'America/Toronto','HH:mm');
    const parts=run.delivery_date.split('-').map(Number);
    const day=new Date(Date.UTC(parts[0],parts[1]-1,parts[2],12));
    sheet.appendRow([day,safe(run.driver_name||''),stamp(run.started_at),stamp(run.ended_at),Math.max(0,Math.round((Date.parse(run.ended_at)-Date.parse(run.started_at))/60000)),Math.round(Number(run.km)*100)/100,String(run.id)]);
    sheet.getRange(sheet.getLastRow(),1).setNumberFormat('yyyy-mm-dd');
    return {ok:true};
  } finally {lock.releaseLock();}
}
function reply(obj){return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);}

// Verifies the exact target sheet, row readback and duplicate prevention; cleans only its own test row.
function testDeliveryConnection(){
 const run={id:'connection-test-'+Utilities.getUuid(),driver_name:'TEST - connection check',delivery_date:'2026-12-01',started_at:'2026-12-01T14:00:00Z',ended_at:'2026-12-01T14:10:00Z',km:1.25};
 try {
  if(!writeDelivery(run).ok || !writeDelivery(run).duplicate) throw new Error('WRITE_OR_DEDUP_FAILED');
  const sheet=SpreadsheetApp.openById(DELIVERY_BOOK).getSheetByName(TAB);
  const found=sheet.getRange(2,1,sheet.getLastRow()-1,7).getValues().filter(r=>r[6]===run.id);
  if(found.length!==1 || found[0][5]!==1.25 || found[0][4]!==10) throw new Error('READBACK_FAILED');
  const rejected=JSON.parse(doPost({postData:{contents:'{}'}}).getContent());
  if(rejected.ok!==false) throw new Error('UNAUTHENTICATED_WRITE_ALLOWED');
  console.log('PASS: sheet write, readback, duplicate prevention and unauthenticated rejection');
 } finally {
  const sheet=SpreadsheetApp.openById(DELIVERY_BOOK).getSheetByName(TAB);
  if(sheet.getLastRow()>1){const ids=sheet.getRange(2,7,sheet.getLastRow()-1,1).getValues();for(let i=ids.length-1;i>=0;i--)if(ids[i][0]===run.id)sheet.deleteRow(i+2);}
 }
}
