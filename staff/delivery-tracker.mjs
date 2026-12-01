// 배달 위치·km 기록
//  * 기사(공장): '배달 시작' → 폰이 GPS로 거리를 계속 재요(기기 안에서만) → 5분마다 마지막 위치·누적 km만 서버로 → '배달 끝'.
//    5분 점끼리만 이으면 길을 질러가서 km가 모자라요. 그래서 거리는 폰에서 계속 재고, 보내는 것만 5분마다예요.
//  * 매장: 배달 중이면 '🚚 배달 중 · N분 전 위치' 카드와 지도.
//  * 끝나면 위치는 지우고, 날짜·기사·시간·km를 구글 시트 '딜리버리 데이터'에 한 줄 남겨요.
//  * 웹앱이라 아이폰에서는 화면이 꺼지거나 다른 앱으로 가면 GPS가 멈춰요 → 화면을 켜두게 안내하고, 켜두기(Wake Lock)를 요청해요.

// 구글 시트 '딜리버리 데이터'의 Apps Script 웹앱 주소 (integrations/delivery-sheet/README.md 대로 배포한 뒤 붙여 넣기)
export const DELIVERY_SHEET_URL = 'https://script.google.com/macros/s/AKfycbyFHHZL_2hX10-EELnlRMmZCVCOWVY16e5V1H1pqp0knQEYVHcx4p0o5_OQ4xcvyeU5/exec';
export const SEND_EVERY_MS = 5 * 60 * 1000;
const STORE_REFRESH_MS = 60 * 1000;
const SAVED = 'kream-delivery-run-v1';
const STYLE_ID = 'delivery-tracker-style';

// ── 거리 계산 (테스트 가능한 순수 함수) ─────────────────────────────
export function haversineKm(a, b) {
  const R = 6371.0088, rad = d => d * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** GPS 점을 받아 누적 km. 부정확한 점(정확도 > 50m), 제자리 흔들림(< 25m), 순간이동(> 160km/h)은 빼요. */
export function createOdometer({km = 0, last = null, maxAccuracyM = 50, minStepM = 25, maxSpeedKmh = 160} = {}) {
  let total = Number(km) || 0, prev = last, jumps = 0;
  return {
    add(fix) {
      if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) return {accepted: false, km: total};
      if (Number.isFinite(fix.accuracy) && fix.accuracy > maxAccuracyM) return {accepted: false, km: total, reason: 'accuracy'};
      if (!prev) { prev = fix; return {accepted: true, km: total}; }
      const step = haversineKm(prev, fix), hours = Math.max(0, (fix.time - prev.time) / 3600000);
      if (step * 1000 < minStepM) return {accepted: false, km: total, reason: 'jitter'};
      if (hours > 0 && step / hours > maxSpeedKmh) {
        // 기준점이 잘못된 점이었으면 새 점들이 계속 '순간이동'으로 보여요 → 3번 연속이면 거리 없이 새 점으로 다시 잡아요
        if (++jumps >= 3) { prev = fix; jumps = 0; return {accepted: false, km: total, reason: 'reanchor'}; }
        return {accepted: false, km: total, reason: 'jump'};
      }
      jumps = 0; total += step; prev = fix;
      return {accepted: true, km: total};
    },
    get km() { return total; },
    get last() { return prev; }
  };
}
export const roundKm = km => Math.round((Number(km) || 0) * 100) / 100;
export function minutesAgo(iso, now = Date.now()) { const t = Date.parse(iso); return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 60000)) : null; }
export function durationText(fromIso, toIso, t) {
  const m = Math.max(0, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60000));
  return m >= 60 ? t(`${Math.floor(m / 60)}시간 ${m % 60}분`, `${Math.floor(m / 60)}h ${m % 60}m`) : t(`${m}분`, `${m} min`);
}
/** 시트 한 줄: 날짜 · 기사 · 출발 · 도착 · 걸린 시간(분) · km · 기록 ID */
export function sheetRow(run, tz = 'America/Toronto') {
  const time = iso => new Intl.DateTimeFormat('en-CA', {timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).format(new Date(iso));
  return {date: run.delivery_date, driver: run.driver_name, start: time(run.started_at), end: time(run.ended_at),
    minutes: Math.max(0, Math.round((Date.parse(run.ended_at) - Date.parse(run.started_at)) / 60000)), km: roundKm(run.km), id: run.id};
}

// ── 화면 ─────────────────────────────────────────────────────────
const CSS = `
.dl-card{background:#fff;border-radius:18px;padding:14px 16px;margin:0 0 14px;box-shadow:0 2px 8px #0000000d;display:flex;flex-direction:column;gap:10px}
.dl-card h3{margin:0;font-size:18px}
.dl-notice{margin:0;padding:10px 12px;border-radius:12px;background:#fff3c4;border:1.5px solid #e8b931;color:#5c4300;font-size:14px;font-weight:700;line-height:1.45}
.dl-notice span{display:block;font-weight:600}
.dl-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;text-align:center}
.dl-stats div{background:#f7f3ea;border-radius:12px;padding:8px 4px}
.dl-stats b{display:block;font-size:22px}
.dl-stats small{font-size:12px;color:#6b6555}
.dl-btn{min-height:54px;border:0;border-radius:14px;font-size:17px;font-weight:800;color:#fff;background:#3e4b33;width:100%}
.dl-btn.end{background:#ec5732}
.dl-btn:disabled{opacity:.5}
.dl-msg{margin:0;font-size:13px;font-weight:700;color:#6b6555}
.dl-msg.err{color:#a0522d}
.dl-map{width:100%;height:190px;border:0;border-radius:12px;background:#efe9db}
.dl-row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.dl-row a{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:12px;background:#eef4ff;color:#1d3f7a;font-weight:700;text-decoration:none}
.dl-live{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:800;color:#3e4b33;background:#e3efd9;padding:4px 10px;border-radius:999px}
.dl-live:before{content:'';width:8px;height:8px;border-radius:50%;background:#3e8a3a}
.dl-live.stale{color:#7a5600;background:#fff3c4}.dl-live.stale:before{background:#c99a1a}
`;
function ensureStyle() { if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return; const s = document.createElement('style'); s.id = STYLE_ID; s.textContent = CSS; document.head.appendChild(s); }

/** 기사에게 항상 보이는 안내 (한국어·영어 같이) */
export function keepOpenNotice() {
  return `<p class="dl-notice" role="note">📱 배달할 때는 화면을 켜둔 채 이 앱을 열어 두세요. 다른 앱으로 가거나 화면이 꺼지면 위치와 km가 기록되지 않아요.<span lang="en">📱 Keep this app open on screen while delivering. If you switch apps or the screen turns off, location and km stop recording.</span></p>`;
}

/** 매장에서 보는 배달 카드 (배달 중일 때만) */
export function storeDeliveryHtml(runs, {t, esc, now = Date.now()}) {
  const live = (runs || []).filter(r => !r.ended_at);
  if (!live.length) return '';
  return live.map(r => {
    const ago = minutesAgo(r.last_at, now), stale = ago == null || ago > 12;
    const has = Number.isFinite(r.last_lat) && Number.isFinite(r.last_lng);
    const d = 0.012, bbox = has ? [r.last_lng - d, r.last_lat - d * 0.7, r.last_lng + d, r.last_lat + d * 0.7].map(n => n.toFixed(5)).join('%2C') : '';
    const map = has ? `<iframe class="dl-map" title="${esc(t('배달 위치 지도', 'Delivery location map'))}" loading="lazy" referrerpolicy="no-referrer" src="https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&amp;layer=mapnik&amp;marker=${r.last_lat.toFixed(5)}%2C${r.last_lng.toFixed(5)}"></iframe>` : '';
    return `<section class="dl-card" aria-live="polite"><div class="dl-row"><h3>🚚 ${t('배달 중', 'Out for delivery')}</h3><span class="dl-live ${stale ? 'stale' : ''}">${ago == null ? t('위치 기다리는 중', 'Waiting for location') : t(`${ago}분 전 위치`, `${ago} min ago`)}</span></div>
      <p class="dl-msg">${esc(r.driver_name || '')} · ${t('출발', 'Left')} ${esc(new Intl.DateTimeFormat(t('ko-KR', 'en-CA'), {timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit'}).format(new Date(r.started_at)))} · ${roundKm(r.km)} km</p>
      ${map}${has ? `<div class="dl-row"><small class="dl-msg">${stale ? t('위치가 한동안 안 바뀌었어요 (기사 폰 화면이 꺼졌을 수 있어요)', 'No recent update (the driver’s screen may be off)') : t('5분마다 바뀌어요', 'Updates every 5 minutes')}</small><a href="https://www.google.com/maps?q=${r.last_lat.toFixed(5)},${r.last_lng.toFixed(5)}" target="_blank" rel="noopener">${t('구글 지도에서 보기', 'Open in Google Maps')}</a></div>` : ''}</section>`;
  }).join('');
}

// ── 기사 쪽: 한 번만 만들어지는 추적기 (화면을 다시 그려도 GPS는 계속) ──────
const tracker = {run: null, odo: null, watch: null, timer: null, wake: null, lastFix: null, lastSent: null, gps: 'idle', msg: '', err: false, busy: false, c: null, host: null};
function persist() { try { tracker.run ? localStorage.setItem(SAVED, JSON.stringify({id: tracker.run.id, started_at: tracker.run.started_at, km: tracker.odo?.km || 0, last: tracker.odo?.last || null})) : localStorage.removeItem(SAVED); } catch {} }
function restored(id) { try { const s = JSON.parse(localStorage.getItem(SAVED) || 'null'); return s && s.id === id ? s : null; } catch { return null; } }

async function keepAwake() {
  try { if ('wakeLock' in navigator && !tracker.wake && document.visibilityState === 'visible') { tracker.wake = await navigator.wakeLock.request('screen'); tracker.wake.addEventListener?.('release', () => { tracker.wake = null; }); } } catch { tracker.wake = null; }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (tracker.run && document.visibilityState === 'visible') { keepAwake(); send(); } });

async function send() {
  const {run, lastFix, c} = tracker; if (!run || !lastFix || !c?.db) return;
  const {error} = await c.db.rpc('kream_update_delivery', {run_id: run.id, lat: lastFix.lat, lng: lastFix.lng, accuracy_m: Number.isFinite(lastFix.accuracy) ? lastFix.accuracy : null, total_km: roundKm(tracker.odo.km)});
  if (error) { tracker.msg = c.t('위치를 못 보냈어요. 인터넷을 확인해 주세요 (5분 뒤 다시 보내요).', 'Could not send location. Check the connection (retrying in 5 min).'); tracker.err = true; }
  else { tracker.lastSent = new Date().toISOString(); tracker.msg = ''; tracker.err = false; }
  draw();
}
function startWatching() {
  if (!('geolocation' in navigator)) { tracker.gps = 'none'; draw(); return; }
  stopWatching(false);
  tracker.watch = navigator.geolocation.watchPosition(p => {
    const fix = {lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, time: p.timestamp || Date.now()};
    const first = !tracker.lastFix;
    tracker.odo.add(fix); tracker.lastFix = fix; tracker.gps = 'ok'; persist();
    if (first) send(); else draw();
  }, e => { tracker.gps = e.code === 1 ? 'denied' : 'weak'; draw(); }, {enableHighAccuracy: true, maximumAge: 5000, timeout: 30000});
  clearInterval(tracker.timer); tracker.timer = setInterval(send, SEND_EVERY_MS);
  keepAwake();
}
function stopWatching(all = true) {
  if (tracker.watch != null) navigator.geolocation?.clearWatch(tracker.watch);
  tracker.watch = null; clearInterval(tracker.timer); tracker.timer = null;
  if (all) { try { tracker.wake?.release(); } catch {} tracker.wake = null; }
}

async function logToSheet(run, c) {
  if (!DELIVERY_SHEET_URL) return false;
  try {
    const {data: sessionData,error: sessionError}=await c.db.auth.getSession();
    const accessToken=sessionData?.session?.access_token;
    if(sessionError||!accessToken)return false;
    const r = await fetch(DELIVERY_SHEET_URL, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, body: JSON.stringify({action: 'logDelivery', run_id:run.id, access_token:accessToken})});
    const out = await r.json().catch(() => ({}));
    if (!r.ok || out.ok !== true) return false;
    const {error} = await c.db.rpc('kream_mark_delivery_logged', {run_id: run.id});
    return !error;
  } catch { return false; }
}
// 시트에 못 남긴 지난 배달을 다시 보내요
let retried = false;   // 한 번 열 때 한 번만
async function retryUnlogged(c) {
  if (!DELIVERY_SHEET_URL || !c.user?.id || retried) return;
  retried = true;
  const {data} = await c.db.from('kream_delivery_runs').select('id,driver_name,delivery_date,started_at,ended_at,km,sheet_logged_at').eq('driver_id', c.user.id).not('ended_at', 'is', null).is('sheet_logged_at', null).limit(20);
  for (const run of data || []) await logToSheet(run, c);
}

function draw() {
  const host = tracker.host, c = tracker.c; if (!host || !c || !host.isConnected) return;
  const {t, esc} = c, run = tracker.run;
  const gps = {ok: t('GPS 잡힘', 'GPS on'), weak: t('GPS 약함 · 밖으로 나가 보세요', 'Weak GPS'), denied: t('위치 권한이 꺼져 있어요 · 설정에서 허용해 주세요', 'Location permission is off · allow it in Settings'), none: t('이 기기는 위치를 못 써요', 'Location not available'), idle: t('GPS 찾는 중…', 'Finding GPS…')}[tracker.gps];
  host.innerHTML = `<section class="dl-card">${run ? `
    <div class="dl-row"><h3>🚚 ${t('배달 중', 'Delivering')}</h3><span class="dl-live ${tracker.gps === 'ok' ? '' : 'stale'}">${esc(gps)}</span></div>
    ${keepOpenNotice()}
    <div class="dl-stats"><div><b>${roundKm(tracker.odo?.km).toFixed(1)}</b><small>km</small></div><div><b>${esc(durationText(run.started_at, new Date().toISOString(), t))}</b><small>${t('걸린 시간', 'Time')}</small></div><div><b>${tracker.lastSent ? minutesAgo(tracker.lastSent) : '—'}</b><small>${t('분 전 보냄', 'min since sent')}</small></div></div>
    <button class="dl-btn end" data-dl="end" ${tracker.busy ? 'disabled' : ''}>${t('배달 끝', 'End delivery')}</button>` : `
    <div class="dl-row"><h3>🚚 ${t('배달', 'Delivery')}</h3></div>
    ${keepOpenNotice()}
    <button class="dl-btn" data-dl="start" ${tracker.busy || c.preview ? 'disabled' : ''}>${t('배달 시작', 'Start delivery')}</button>`}
    <p class="dl-msg ${tracker.err ? 'err' : ''}" role="status">${esc(tracker.msg)}</p></section>`;
  host.querySelector('[data-dl="start"]')?.addEventListener('click', start);
  host.querySelector('[data-dl="end"]')?.addEventListener('click', end);
}
async function start() {
  const c = tracker.c; if (tracker.busy || c.preview) return;
  if (!confirm(c.t('배달을 시작할까요? 배달이 끝날 때까지 매장에서 위치가 보여요.', 'Start delivery? Stores will see your location until you end it.'))) return;
  tracker.busy = true; draw();
  const {data: id, error} = await c.db.rpc('kream_start_delivery', {request_id: crypto.randomUUID()});
  if (tracker.c !== c || !c.user?.id) return;
  if (error) { tracker.busy = false; tracker.msg = c.t('시작하지 못했어요. 다시 눌러 주세요.', 'Could not start. Try again.'); tracker.err = true; return draw(); }
  const {data: run} = await c.db.from('kream_delivery_runs').select('*').eq('id', id).maybeSingle();
  if (tracker.c !== c) return;
  begin(run || {id, started_at: new Date().toISOString(), km: 0}); tracker.busy = false; draw();
}
function begin(run) {
  const saved = restored(run.id);
  tracker.run = run; tracker.lastSent = run.last_at || null; tracker.lastFix = null; tracker.gps = 'idle'; tracker.msg = ''; tracker.err = false;
  tracker.odo = createOdometer({km: Math.max(Number(run.km) || 0, saved?.km || 0), last: saved?.last || null});
  persist(); startWatching();
}
async function end() {
  const c = tracker.c, run = tracker.run; if (!run || tracker.busy) return;
  if (!confirm(c.t(`배달을 끝낼까요? 지금까지 ${roundKm(tracker.odo.km).toFixed(1)} km`, `End delivery? ${roundKm(tracker.odo.km).toFixed(1)} km so far`))) return;
  tracker.busy = true; draw();
  if (tracker.lastFix) await send();
  const {data, error} = await c.db.rpc('kream_end_delivery', {run_id: run.id, total_km: roundKm(tracker.odo.km)});
  if (tracker.c !== c || tracker.run !== run) return;
  if (error) { tracker.busy = false; tracker.msg = c.t('끝내지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.', 'Could not end. Check the connection and try again.'); tracker.err = true; return draw(); }
  stopWatching(); tracker.run = null; tracker.odo = null; tracker.lastFix = null; persist();
  const logged = await logToSheet(data, c);
  tracker.busy = false; tracker.err = !logged && !!DELIVERY_SHEET_URL;
  tracker.msg = c.t(`배달 끝 · ${roundKm(data.km).toFixed(1)} km · ${durationText(data.started_at, data.ended_at, c.t)}`, `Delivery ended · ${roundKm(data.km).toFixed(1)} km · ${durationText(data.started_at, data.ended_at, c.t)}`)
    + (logged ? c.t(' · 시트에 기록했어요', ' · logged to the sheet') : DELIVERY_SHEET_URL ? c.t(' · 시트 기록은 다음에 다시 시도해요', ' · sheet log will retry later') : '');
  draw();
}

/** 기사(공장) 화면: 배달 시작/끝 패널. c: {db, t, esc, user, preview} */
export async function renderDriverPanel(host, c) {
  ensureStyle(); if (tracker.c?.user?.id && tracker.c.user.id !== c.user?.id) clearDeliveryState(); tracker.host = host; tracker.c = c;
  draw();
  if (c.preview || tracker.run || !c.db || !c.user?.id) return;
  // 앱을 다시 열었을 때: 진행 중인 배달을 이어가요
  const {data} = await c.db.from('kream_delivery_runs').select('*').eq('driver_id', c.user.id).is('ended_at', null).maybeSingle();
  if (tracker.c !== c || !host.isConnected || c.preview) return;
  if (data && !tracker.run) { begin(data); draw(); }
  retryUnlogged(c);
}

// ── 매장 쪽: 1분마다 진행 중인 배달 확인 ─────────────────────────────
const storeView = {timer: null, host: null, c: null, runs: [], at: 0};
async function refreshStore() {
  const {host, c} = storeView; if (!host?.isConnected || !c?.db) { clearInterval(storeView.timer); storeView.timer = null; return; }
  const {data, error} = await c.db.from('kream_delivery_runs').select('id,driver_name,started_at,ended_at,km,last_lat,last_lng,last_at').is('ended_at', null).order('started_at', {ascending: false}).limit(3);
  if (storeView.c !== c || storeView.host !== host || !host.isConnected) return;
  if (!error) { storeView.runs = data || []; storeView.at = Date.now(); }
  host.innerHTML = storeDeliveryHtml(storeView.runs, c);
}
/** 매장 화면: 배달 중일 때만 카드. c: {db, t, esc, preview} */
export function renderStoreDelivery(host, c) {
  ensureStyle(); storeView.host = host; storeView.c = c;
  host.innerHTML = storeDeliveryHtml(storeView.runs, c);
  if (c.preview || !c.db) return;
  if (Date.now() - storeView.at > 20000) refreshStore();   // 화면을 옮길 때마다 묻지 않게 (20초 안에는 있던 값으로)
  if (!storeView.timer) storeView.timer = setInterval(refreshStore, STORE_REFRESH_MS);
}

/** Stop this device's GPS and clear cached locations when signing out. Server run stays resumable by its driver. */
export function clearDeliveryState() {
  stopWatching();
  Object.assign(tracker,{run:null,odo:null,lastFix:null,lastSent:null,c:null,host:null,busy:false,msg:'',err:false,gps:'idle'});
  persist(); retried=false;
  clearInterval(storeView.timer);
  Object.assign(storeView,{timer:null,host:null,c:null,runs:[],at:0});
}
