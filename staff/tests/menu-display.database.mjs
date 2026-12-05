process.on('uncaughtException',e=>{console.error('TEST FAILED:',e.message,e.where||'',e.query||'');process.exit(1)});
import {createRequire} from 'node:module';
const require=createRequire(new URL('package.json',process.env.MENU_TEST_DEPS_ROOT?new URL('file://'+process.env.MENU_TEST_DEPS_ROOT+'/'):import.meta.url));
const {PGlite}=require('@electric-sql/pglite');
const {pgcrypto}=require('@electric-sql/pglite/contrib/pgcrypto');
import fs from 'node:fs/promises';
const db=new PGlite({extensions:{pgcrypto}});
const setup=`create role anon;create role authenticated;create role service_role;
create schema auth;create schema kream_private;create schema storage;create schema extensions;create schema cron;
create extension pgcrypto with schema extensions;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.kream_profiles(user_id uuid primary key,active boolean not null,access_blocked boolean not null default false,role text,display_name text,store_ids text[]);
create table public.kream_stores(id text primary key);
insert into public.kream_stores values('downtown'),('midland'),('richmond-hill'),('finch');
create function kream_private.can_manage_store(s text) returns boolean language sql stable security definer as $$select exists(select 1 from public.kream_profiles where user_id=auth.uid() and active and not access_blocked and (role='owner' or (role in('manager','midland_owner') and s=any(store_ids))))$$;
create function kream_private.can_order_store(s text) returns boolean language sql stable security definer as $$select exists(select 1 from public.kream_profiles where user_id=auth.uid() and active and not access_blocked and (role='owner' or (role in('employee','manager','midland_owner','factory') and s=any(store_ids))))$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
alter table storage.objects enable row level security;
create function storage.foldername(text) returns text[] language sql as $$select string_to_array($1,'/')$$;
create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
grant usage on schema public,auth,kream_private,storage to anon,authenticated,service_role;
grant select,insert,delete on storage.objects to authenticated;
insert into public.kream_profiles values('00000000-0000-0000-0000-000000000001',true,false,'owner','Owner','{}'),('00000000-0000-0000-0000-000000000002',true,false,'manager','Pantry manager','{finch}'),('00000000-0000-0000-0000-000000000003',true,false,'employee','Employee','{finch}');`;
await db.exec(setup);
try{await db.exec(await fs.readFile(process.argv[2],'utf8'));console.log('Schema prepared SQL applied to isolated test database.');}catch(e){console.error('SQL ERROR',e.message,e.position,e.query?.slice(Math.max(0,Number(e.position)-120),Number(e.position)+120));process.exit(1);}
await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false)`);
const one=async(q,args=[])=>{const r=await db.query(q,args);return Object.values(r.rows[0])[0]};
const snap=await one('select public.kream_menu_admin_snapshot()');if(snap.displays.length!==12)throw Error('SEED');
console.log('Owner snapshot: 11 store TVs and isolated home test TV.');
await db.exec(`select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false)`);
const manager=await one('select public.kream_menu_admin_snapshot()');if(manager.displays.map(d=>d.id).join(',')!=='P01,P02')throw Error('MANAGER_SCOPE');
console.log('Manager snapshot: P01/P02 only.');
try{await one(`select public.kream_menu_save_display('D01','{"alias":"Wrong","orientation":"landscape","ratio":"16:9","fit":"contain"}',1)`);throw Error('ACCESS_BYPASS');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
await one(`select public.kream_menu_save_display('P01','{"alias":"Pantry Main","orientation":"landscape","ratio":"16:9","fit":"contain"}',1)`);
console.log('Manager own TV update allowed; other store denied.');
await db.exec(`select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false)`);
try{await one('select public.kream_menu_admin_snapshot()');throw Error('EMPLOYEE_ACCESS');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
console.log('Baseline employee administration denied.');
await db.exec('reset role');
await db.exec(await fs.readFile(new URL('../../supabase/changes/menu-display-staff-access.sql',import.meta.url),'utf8'));
await db.exec(await fs.readFile(new URL('../../supabase/changes/menu-display-connection-only.sql',import.meta.url),'utf8'));
await db.exec(`insert into public.kream_profiles values
 ('00000000-0000-0000-0000-000000000004',true,false,'employee','Midland staff','{midland}'),
 ('00000000-0000-0000-0000-000000000005',true,false,'midland_owner','Midland administrator','{midland}'),
 ('00000000-0000-0000-0000-000000000006',true,false,'manager','Midland manager','{midland}');set role authenticated`);
const employeeMenu=await one('select public.kream_menu_connection_snapshot()');
if(employeeMenu.displays.map(d=>d.id).join(',')!=='P01,P02'||employeeMenu.media)throw Error('EMPLOYEE_SCOPE');
try{await one('select public.kream_menu_admin_snapshot()');throw Error('EMPLOYEE_ADMIN');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
try{await one(`select public.kream_menu_save_display('P02','{"alias":"Staff TV","orientation":"landscape","ratio":"16:9","fit":"contain"}',1)`);throw Error('STAFF_EDIT');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
if((await db.query('select * from public.kream_menu_displays')).rows.length)throw Error('EMPLOYEE_RLS_LEAK');
for(const id of ['D01','M01','T01']){
 try{await one(`select public.kream_menu_save_display($1,'{"alias":"Wrong","orientation":"landscape","ratio":"16:9","fit":"contain"}',1)`,[id]);throw Error('EMPLOYEE_BYPASS');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
}
for(const uid of ['00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000006']){
 await one(`select set_config('request.jwt.claim.sub',$1,false)`,[uid]);
 try{await one('select public.kream_menu_admin_snapshot()');throw Error('MIDLAND_BYPASS');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
}
await one(`select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false)`);
if((await one('select public.kream_menu_admin_snapshot()')).displays.map(d=>d.id).join(',')!=='M01,M02,M03')throw Error('MIDLAND_ADMIN_SCOPE');
await db.exec(`reset role;update public.kream_menu_displays set revision=1 where id='P02';set role authenticated`);
console.log('Staff connection-only snapshot, own and other store editing denied; Midland final administrator access passed.');
await db.exec(`select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);reset role`);
const ownerId='00000000-0000-0000-0000-000000000001';
await db.query(`insert into storage.objects(bucket_id,name,metadata) values('kream-menu-media','common/11111111-1111-1111-1111-111111111111.png','{"size":10,"mimetype":"image/png"}')`);
await db.exec('set role authenticated');
const mid=await one(`select public.kream_menu_register_media($1,'Sample','image/png',10,3840,2160,null,$2)`,['common/11111111-1111-1111-1111-111111111111.png','a'.repeat(64)]);
await one(`select public.kream_menu_save_playlist(null,'Common menu',null,$1,0)`,[JSON.stringify([{mediaId:mid,seconds:10}])]);
let state=await one('select public.kream_menu_admin_snapshot()'),pid=state.playlists[0].id;
await one(`select public.kream_menu_save_displays(array['P01','P02'],$1,'{"P01":2,"P02":1}')`,[pid]);
state=await one(`select public.kream_menu_publish(array['P01','P02'],null,null)`);
const original=state.publications.find(p=>p.displayId==='P01');
await one(`select public.kream_menu_save_playlist($1,'Edited draft',null,$2,1)`,[pid,JSON.stringify([{mediaId:mid,seconds:29}])]);
state=await one('select public.kream_menu_admin_snapshot()');if(state.publications.find(p=>p.id===original.id).manifest.items[0].seconds!==10)throw Error('IMMUTABILITY');
state=await one(`select public.kream_menu_publish(array['P01'],null,$1)`,[original.id]);if(state.publications.find(p=>p.displayId==='P01'&&p.version===2).manifest.items[0].seconds!==10)throw Error('RESTORE');
const revs=Object.fromEntries(state.displays.map(d=>[d.id,d.revision]));
try{await one(`select public.kream_menu_save_displays(array['P01','P02'],$1,$2)`,[pid,JSON.stringify({...revs,P02:0})]);throw Error('CAS_BYPASS');}catch(e){if(e.message!=='MENU_CHANGED')throw e;}
state=await one('select public.kream_menu_admin_snapshot()');if(state.displays.find(d=>d.id==='P01').revision!==revs.P01)throw Error('PARTIAL_SAVE');
console.log('Media registration, bulk drafts, immutable publish, restore and atomic revision conflict passed.');
const link=await one(`select public.kream_menu_pair_display('P01')`);
await db.exec('reset role;set role anon');
let heartbeat=await one(`select public.kream_menu_tv_heartbeat('P01',$1,null)`,[link.key]);if(!heartbeat.publication_id||heartbeat.revoked)throw Error('DEVICE_AUTH');
heartbeat=await one(`select public.kream_menu_tv_heartbeat('P02',$1,null)`,[link.key]);if(!heartbeat.revoked)throw Error('CROSS_TV_AUTH');
try{await one(`select public.kream_menu_tv_snapshot('P01',$1)`,[link.key]);throw Error('ANON_ASSETS');}catch(e){if(e.code!=='42501')throw e;}
await db.exec('reset role;set role service_role');
const tv=await one(`select public.kream_menu_tv_snapshot('P01',$1)`,[link.key]);if(tv.media.length!==1||tv.manifest.items[0].seconds!==10)throw Error('MANIFEST');
console.log('TV authentication, cross-device denial and service-only media access passed.');
await db.exec('reset role;set role authenticated');
state=await one(`select public.kream_menu_schedule(array['P01','D01'],$1,now()+interval '1 hour')`,[pid]);
let schedule=state.schedules.find(s=>s.status==='scheduled');
await db.exec(`select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false)`);
const partial=await one('select public.kream_menu_admin_snapshot()');if(partial.schedules[0].targets.join(',')!=='P01'||partial.schedules[0].can_cancel!==false)throw Error('SCHEDULE_REDACTION');
const rows=await db.query('select * from public.kream_menu_schedules');if(rows.rows.length)throw Error('RLS_SCHEDULE_LEAK');
try{await one('select public.kream_menu_cancel_schedule($1)',[schedule.id]);throw Error('PARTIAL_CANCEL');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
await db.exec(`reset role;update public.kream_menu_schedules set starts_at=now()-interval '1 minute' where status='scheduled'`);
const ran=await one('select kream_private.run_menu_schedules()');if(ran!==1)throw Error('CRON_RUN');if(await one('select kream_private.run_menu_schedules()')!==0)throw Error('CRON_DUPLICATE');
console.log('Frozen scheduled snapshots, scoped schedule visibility and exactly-once scheduler passed.');
await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false)`);
const latest=await one('select public.kream_menu_admin_snapshot()'),p02=latest.displays.find(d=>d.id==='P02');await one(`select public.kream_menu_archive_display('P02',$1)`,[p02.revision]);state=await one(`select public.kream_menu_add_display('finch','New TV',85)`);if(!state.displays.some(d=>d.id==='P03'))throw Error('REUSED_ID');
console.log('TV archive and non-reused IDs passed.');


// Short-code enrollment: only the authenticated manager claims a code;
// only the device holding the secret can learn its assigned display.
await db.exec(`reset role;set role service_role`);
const secret='b'.repeat(64),network='c'.repeat(64);
const pair=await one(`select public.kream_menu_pair_begin($1,$2)`,[secret,network]);
if(!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(pair.code))throw Error('CODE_FORMAT');
if((await one(`select public.kream_menu_pair_begin($1,$2)`,[secret,network])).id!==pair.id)throw Error('BEGIN_RETRY');
if((await one(`select public.kream_menu_pair_poll($1,$2)`,[pair.id,'d'.repeat(64)])).status!=='expired')throw Error('SESSION_SECRET');
await db.exec(`reset role;set role anon`);
try{await one(`select public.kream_menu_pair_begin($1,$2)`,[secret,network]);throw Error('ANON_BEGIN');}catch(e){if(e.code!=='42501')throw e;}
try{await one(`select public.kream_menu_claim_code($1,'T01',1)`,[pair.code]);throw Error('ANON_CLAIM');}catch(e){if(e.code!=='42501')throw e;}
await db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false)`);
try{await one(`select public.kream_menu_claim_code($1,'T01',1)`,[pair.code]);throw Error('MANAGER_HOME');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
try{await one(`select public.kream_menu_claim_code($1,'D01',1)`,[pair.code]);throw Error('MANAGER_OTHER');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
await db.exec(`select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false)`);
if((await one(`select public.kream_menu_claim_code($1,'T01',0)`,[pair.code])).error!=='MENU_CHANGED')throw Error('PAIR_REVISION');
const claim=await one(`select public.kream_menu_claim_code($1,'T01',1)`,[pair.code]);if(claim.displayId!=='T01')throw Error('PAIR_CLAIM');
if((await one(`select public.kream_menu_claim_code($1,'T01',1)`,[pair.code])).displayId!=='T01')throw Error('CLAIM_RETRY');
const before=await one('select public.kream_menu_admin_snapshot()');const d1=before.displays.find(d=>d.id==='D01');
if((await one(`select public.kream_menu_claim_code($1,'D01',$2)`,[pair.code,d1.revision])).error!=='PAIR_CODE_USED')throw Error('CODE_REUSE');
await db.exec(`reset role;set role service_role`);
if((await one(`select public.kream_menu_pair_poll($1,$2)`,[pair.id,secret])).displayId!=='T01')throw Error('DEVICE_POLL');
await db.exec(`reset role;update kream_private.menu_pair_sessions set expires_at=now()-interval '1 minute' where id='${pair.id}';set role service_role`);
if((await one(`select public.kream_menu_pair_poll($1,$2)`,[pair.id,secret])).status!=='expired')throw Error('CODE_TTL');
console.log('Code enrollment: secret proof, expiry, single use, retries, revision guard and manager scope passed.');
await db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false)`);
for(let n=0;n<12;n++){const r=await one(`select public.kream_menu_claim_code('ZZZZZZZZ','T01',2)`);if(n===11&&r.error!=='PAIR_RATE_LIMIT')throw Error('CLAIM_RATE_LIMIT');}
console.log('Persistent claim attempt limits passed.');
// Staff can pair and publish their TV through the same protected RPCs.
await db.exec(`reset role;set role service_role`);
const staffPair=await one(`select public.kream_menu_pair_begin($1,$2)`,['e'.repeat(64),'f'.repeat(64)]);
await db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false)`);
let staffState=await one('select public.kream_menu_connection_snapshot()');
const staffTV=staffState.displays.find(d=>d.id==='P01');
if((await one(`select public.kream_menu_claim_code($1,'P01',$2)`,[staffPair.code,staffTV.revision])).displayId!=='P01')throw Error('STAFF_PAIR');
try{await one(`select public.kream_menu_publish(array['P01'],null,null)`);throw Error('STAFF_PUBLISH');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
await db.exec(`reset role;update public.kream_profiles set access_blocked=true where user_id='00000000-0000-0000-0000-000000000003';set role authenticated`);
try{await one('select public.kream_menu_connection_snapshot()');throw Error('BLOCKED_STAFF');}catch(e){if(e.message!=='MENU_ACCESS_DENIED')throw e;}
console.log('Staff code enrollment allowed, publish denied; suspended staff denied.');
await db.close();
