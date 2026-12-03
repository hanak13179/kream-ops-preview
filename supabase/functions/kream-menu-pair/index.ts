import { createClient } from 'npm:@supabase/supabase-js@2.78.0';
const headers={'Access-Control-Allow-Origin':'https://ops.kreamtoronto.com','Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Content-Type':'application/json','Referrer-Policy':'no-referrer'};
const reply=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers});
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(request.method!=='POST')return reply({error:'METHOD_NOT_ALLOWED'},405);
 if(Number(request.headers.get('content-length')||0)>2048)return reply({error:'INVALID_REQUEST'},400);
 const origin=request.headers.get('origin');if(origin&&origin!=='https://ops.kreamtoronto.com')return reply({error:'ORIGIN_DENIED'},403);
 let input;try{const text=await request.text();if(text.length>2048)return reply({error:'INVALID_REQUEST'},400);input=JSON.parse(text);}catch{return reply({error:'INVALID_REQUEST'},400);}
 if(!['begin','poll'].includes(input?.action)||!/^[a-f0-9]{64}$/.test(input?.secret||'')||(input.action==='poll'&&!/^[a-f0-9-]{36}$/.test(input.id||'')))return reply({error:'INVALID_REQUEST'},400);
 const url=Deno.env.get('SUPABASE_URL'),serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');if(!url||!serviceKey)return reply({error:'SERVICE_UNAVAILABLE'},503);
 try{
  const hash=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input.secret))),db=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  let result;
  if(input.action==='begin'){
   // Persist only a keyed network digest for abuse limits, never the IP address.
   const network=request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown';
   const salt=await crypto.subtle.importKey('raw',new TextEncoder().encode(serviceKey),{name:'HMAC',hash:'SHA-256'},false,['sign']);
   const networkHash=hex(await crypto.subtle.sign('HMAC',salt,new TextEncoder().encode('menu-pair:'+network)));
   result=await db.rpc('kream_menu_pair_begin',{secret_hash:hash,network_hash:networkHash});
  }else result=await db.rpc('kream_menu_pair_poll',{session_id:input.id,secret_hash:hash});
  if(result.error)return reply({error:'SERVICE_UNAVAILABLE'},503);
  return reply(result.data,result.data?.error==='PAIR_RATE_LIMIT'?429:200);
 }catch{return reply({error:'SERVICE_UNAVAILABLE'},503);}
});
