// 구글 시트 'Kream Ops Schedule' → 앱 스케줄 반영 (시트에서 고치면 앱에도 바뀌어요)
// Apps Script(integrations/schedule-sheet/Code.gs)가 바뀐 블록(한 매장·한 주)을 보내요.
// 비밀값: supabase secrets set TEAM_SHEET_SECRET=... (시트 Apps Script의 스크립트 속성에도 같은 값)
// 배포: supabase functions deploy kream-team-sheet --no-verify-jwt
import {planSheetSync} from './plan.mjs';
import {readScheduleRows} from './snapshot.mjs';
const base = Deno.env.get('SUPABASE_URL')!;
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
async function runtimeConfig() { return await db('rpc/kream_team_sheet_runtime_config',{method:'POST',body:'{}'}); }
const STORES = ['downtown', 'richmond-hill', 'finch'];

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${base}/rest/v1/${path}`, {...init, headers: {apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers || {})}});
  if (!r.ok) throw Error(`DB ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
async function equalSecret(a: string, b: string) {
  if (!a || !b) return false;
  const d = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([d(a), d(b)]); let diff = 0; for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]; return diff === 0;
}
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

const snapshotFields='id,store_id,shift_date,start_min,end_min,user_id,position,note,published,updated_at';
async function scheduleBlocks(known:any[]=[],onlyStore='',onlyWeek='') {
 const range=onlyWeek?`&shift_date=gte.${onlyWeek}&shift_date=lte.${addDays(onlyWeek,6)}`:'';
 const scope=onlyStore?`eq.${onlyStore}`:`in.(${STORES.join(',')})`;
 const all=(await readScheduleRows(db,`kream_team_shifts?select=${snapshotFields}&store_id=${scope}${range}&order=id`)).filter((r:any)=>r.published||String(r.note||'').startsWith('시트 이름 확인:'));
 const ids=[...new Set(all.map((r:any)=>r.user_id).filter(Boolean))];
 const profiles=ids.length?await db(`kream_profiles?select=user_id,display_name&user_id=in.(${ids.join(',')})`):[];
 const name=(r:any)=>r.user_id?profiles.find((p:any)=>p.user_id===r.user_id)?.display_name||'Unknown':String(r.note||'').startsWith('시트 이름 확인:')?r.note.slice('시트 이름 확인:'.length).trim():'OPEN';
 const groups=new Map<string,any>();
 const ensure=(store:string,week:string)=>{const key=store+'|'+week;if(!groups.has(key))groups.set(key,{store,week,shifts:[]});return groups.get(key);};
 for(const k of known.slice(0,300))if(STORES.includes(k.store)&&/^\d{4}-\d{2}-\d{2}$/.test(k.week)&&new Date(k.week+'T12:00:00Z').getUTCDay()===1)ensure(k.store,k.week);
 if(onlyStore&&onlyWeek)ensure(onlyStore,onlyWeek);
 for(const r of all){const day=new Date(r.shift_date+'T12:00:00Z').getUTCDay(),week=addDays(r.shift_date,-((day+6)%7));ensure(r.store_id,week).shifts.push({...r,date:r.shift_date,name:name(r)});}
 for(const block of groups.values()){
  block.shifts.sort((a:any,b:any)=>a.id.localeCompare(b.id));
  const value=JSON.stringify(block.shifts.map((r:any)=>[r.id,r.shift_date,r.start_min,r.end_min,r.user_id,r.position,r.note,r.published,r.updated_at,r.name]));
  block.fingerprint=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join('');
 }
 return [...groups.values()];
}


// 직원 가능 시간 → 시트 'Availability' 탭 (1·3·4호점 직원, 앱에서 적은 그대로)
async function availabilityRows() {
 const members = await db(`kream_memberships?select=user_id,store_id&store_id=in.(${STORES.join(',')})`);
 const ids = [...new Set(members.map((m: any) => m.user_id))];
 if (!ids.length) return {rows: [], fingerprint: ''};
 const inIds = `in.(${ids.join(',')})`;
 const [profiles, avail, prefs] = await Promise.all([
  db(`kream_profiles?select=user_id,display_name,role&user_id=${inIds}&active=eq.true&access_blocked=eq.false&order=display_name`),
  db(`kream_team_availability?select=user_id,weekday,kind,start_min,end_min&user_id=${inIds}`),
  db(`kream_team_prefs?select=user_id,max_hours,desired_hours,want_max,note,preferred_store,updated_at&user_id=${inIds}`)
 ]);
 const rows = profiles.filter((p: any) => p.role !== 'owner').map((p: any) => ({
  user_id: p.user_id, name: p.display_name,
  stores: STORES.filter(st => members.some((m: any) => m.user_id === p.user_id && m.store_id === st)),
  days: [1, 2, 3, 4, 5, 6, 0].map(d => { const a = avail.find((x: any) => x.user_id === p.user_id && Number(x.weekday) === d); return a ? {kind: a.kind, start_min: a.start_min, end_min: a.end_min} : null; }),
  prefs: prefs.find((x: any) => x.user_id === p.user_id) || null
 }));
 const value = JSON.stringify(rows);
 const fingerprint = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(b => b.toString(16).padStart(2, '0')).join('');
 return {rows, fingerprint};
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', {status: 405});
  try {
    const supplied=req.headers.get('x-kream-sheet-secret')||'',cfg=await runtimeConfig();
    const fingerprint=supplied ? [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(supplied)))].map(b=>b.toString(16).padStart(2,'0')).join('') : '';
    if (!(cfg?.fingerprint ? await equalSecret(fingerprint,cfg.fingerprint) : await equalSecret(supplied,cfg?.secret||''))) return new Response('Unauthorized', {status: 401});
    const body = await req.json();
    if(body.action==='pullAvailability')return Response.json({ok:true,...await availabilityRows()});
    if(body.action==='pullSchedules')return Response.json({ok:true,blocks:await scheduleBlocks(Array.isArray(body.known_blocks)?body.known_blocks:[])});
    const store = String(body.store_id || ''), week = String(body.week_start || '');
    if (!STORES.includes(store) || !/^\d{4}-\d{2}-\d{2}$/.test(week) || new Date(week + 'T12:00:00Z').getUTCDay() !== 1) return Response.json({ok: false, error: 'Bad store or week'}, {status: 400});
    const end = addDays(week, 6);
    if (!Array.isArray(body.shifts) || body.shifts.length>300) return Response.json({ok:false,error:'Invalid shifts'}, {status:400});
    const incoming=body.shifts.filter((r:any)=>String(r.name||'').trim().toLowerCase()!=='t').map((r:any)=>({date:r.date,start_min:r.start_min,end_min:r.end_min,name:String(r.name||'').slice(0,80),position:String(r.position||'').slice(0,40)}));
    if(incoming.some((r:any)=>typeof r.date!=='string'||r.date<week||r.date>end||!Number.isInteger(r.start_min)||!Number.isInteger(r.end_min)||r.start_min<0||r.end_min>1440||r.end_min<=r.start_min))return Response.json({ok:false,error:'Invalid date or time; nothing changed'}, {status:400});
    const existing = (await db(`kream_team_shifts?select=id,shift_date,start_min,end_min,user_id,position,note,published,updated_at&store_id=eq.${store}&shift_date=gte.${week}&shift_date=lte.${end}`))
      .map((s: any) => ({...s, date: s.shift_date}));
    // 이름은 1·3·4호점 사람 모두에서 찾아요 (다른 지점 사람이 일할 수도 있어요)
    const members = await db(`kream_memberships?select=user_id,store_id&store_id=in.(${STORES.join(',')})`);
    const ids = [...new Set(members.map((m: any) => m.user_id))];
    const profiles = ids.length ? await db(`kream_profiles?select=user_id,display_name,active,access_blocked&user_id=in.(${ids.join(',')})&active=eq.true&access_blocked=eq.false`) : [];
    const aliases:Record<string,string[]>={'장은영':['Eunyoung'],'김다솜':['Dasom'],'문예린':['Yerin'],'오세인':['Sein'],'서수연':['Suyeon'],'정현이':['Jeonghyeon','정현'],'Hajun':['하준'],'노경민':['경민'],'민채원':['채원'],'민지연':['지연'],'신민아':['민아']};
    const people = profiles.flatMap((p:any)=>[p.display_name,...(aliases[p.display_name]||[])].map(name=>({id:p.user_id,name})));
    const plan = planSheetSync({existing, incoming, people, newId: () => crypto.randomUUID()});
    if(plan.changed)await db('rpc/kream_team_sheet_apply',{method:'POST',body:JSON.stringify({target_store:store,week_start:week,expected:existing.map((r:any)=>({id:r.id,updated_at:r.updated_at})),rows:plan.upserts,delete_ids:plan.deletes})});
    const block=(await scheduleBlocks([],store,week))[0];
    return Response.json({ok: true, changed: plan.changed, fingerprint:block.fingerprint, warnings: plan.warnings.map((w:string)=>w.replace('→ 빈 근무로 넣었어요','→ 담당자 확인 필요 (관리자 초안)'))});
  } catch (e) { return Response.json({ok: false, error: 'Schedule sync failed; nothing partially saved'}, {status: 500}); }
});
