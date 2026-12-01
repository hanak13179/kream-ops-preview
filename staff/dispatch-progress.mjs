// 입고 확인 화면: 공장이 아직 '출고 완료'를 안 누른 발주도 보여줘요.
//  * 공장이 출고 준비에서 체크·수정하는 수량이 30초마다 매장 화면에 반영돼요.
//  * 납품일 당일부터 [물건 받았어요 → 입고 확인 시작]: 공장의 최신 수량으로 출고를 마감하고 바로 입고 확인으로 넘어가요.
//    (공장이 아직 체크 안 한 품목은 주문 수량으로 넣어요. 실제로 받은 수량은 입고 확인에서 적어요.)
const REFRESH_MS = 30 * 1000;
const STYLE_ID = 'dispatch-progress-style';
const CSS = `
.dp-card{background:#fff;border-radius:18px;padding:14px 16px;margin:0 0 14px;box-shadow:0 2px 8px #0000000d;display:flex;flex-direction:column;gap:10px}
.dp-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}
.dp-head h3{margin:0;font-size:18px}
.dp-sub{margin:0;font-size:13px;font-weight:700;color:#6b6555}
.dp-bar{height:8px;border-radius:4px;background:#efe9db;overflow:hidden}.dp-bar i{display:block;height:8px;background:#3e4b33}
.dp-table{width:100%;border-collapse:collapse;font-size:15px}
.dp-table th{font-size:12px;color:#6b6555;font-weight:700;text-align:right;padding:4px 0}.dp-table th:first-child{text-align:left}
.dp-table td{padding:7px 0;border-top:1px solid #f0ebe0;text-align:right;white-space:nowrap}.dp-table td:first-child{text-align:left;white-space:normal;padding-right:8px}
.dp-table .wait{color:#8a6d1a;font-size:13px;font-weight:700}
.dp-table .diff{color:#a0522d;font-weight:800}
.dp-btn{min-height:52px;border:0;border-radius:14px;background:#3e4b33;color:#fff;font-size:16px;font-weight:800;width:100%}
.dp-btn:disabled{opacity:.5}
.dp-note{margin:0;padding:9px 12px;border-radius:12px;background:#fff3c4;color:#5c4300;font-size:13px;font-weight:700;line-height:1.45}
.dp-msg{margin:0;font-size:13px;font-weight:700;color:#a0522d}
`;
function ensureStyle() { if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return; const s = document.createElement('style'); s.id = STYLE_ID; s.textContent = CSS; document.head.appendChild(s); }
export const torontoToday = (d = new Date()) => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Toronto'}).format(d);
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** 공장 출고 완료 전인 우리 매장 발주 (7일 전 ~ 내일 도착분) */
export function pendingDispatchOrders(orders, store, today = torontoToday()) {
  return (orders || []).filter(o => o.store_id === store && !o.dispatch_finalized_at && !['cancelled', 'received', 'dispatched'].includes(o.status)
    && o.delivery_date >= addDays(today, -7) && o.delivery_date <= addDays(today, 1))
    .sort((a, b) => a.delivery_date.localeCompare(b.delivery_date));
}
/** 줄마다: 주문 수량, 공장 수량(체크했으면), 다른지 */
export function progressRows(lines) {
  return (lines || []).map(l => {
    const ordered = Number(l.ordered) || 0, checked = !!l.checked, factory = checked ? Number(l.factory_qty) : null;
    return {product_id: l.product_id, ordered, checked, factory, diff: checked && factory !== ordered};
  });
}
export function minutesSince(iso, now = Date.now()) { const t = Date.parse(iso); return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 60000)) : null; }

export function dispatchProgressHtml(order, progress, {t, esc, lang = 'ko', today = torontoToday(), now = Date.now(), busy = false, msg = ''}) {
  const names = Object.fromEntries((order.kream_order_items || []).map(i => [i.product_id, lang === 'en' ? (i.name_en || i.name_ko) : (i.name_ko || i.name_en)]));
  const unit = Object.fromEntries((order.kream_order_items || []).map(i => [i.product_id, i.order_unit || '']));
  const rows = progressRows(progress?.lines);
  const done = rows.filter(r => r.checked).length, total = rows.length, unchecked = total - done;
  const ago = minutesSince(progress?.updated_at, now);
  const day = new Intl.DateTimeFormat(lang === 'en' ? 'en-CA' : 'ko-KR', {timeZone: 'UTC', month: 'numeric', day: 'numeric', weekday: 'short'}).format(new Date(order.delivery_date + 'T12:00:00Z'));
  const canReceive = order.delivery_date <= today;
  const status = total && done === total ? t('공장에서 다 담았어요 · 출고 완료만 안 눌렀어요', 'Factory packed everything · dispatch not confirmed yet')
    : done ? t('공장에서 담는 중', 'Factory is packing') : t('공장에서 아직 시작 전', 'Factory has not started');
  return `<section class="dp-card" data-dp-order="${esc(order.id)}">
    <div class="dp-head"><h3>🚚 ${esc(day)} ${t('도착분', 'delivery')}</h3><span class="dp-sub">${t(`체크 ${done}/${total}`, `${done}/${total} checked`)}${ago == null ? '' : ' · ' + t(`${ago}분 전 업데이트`, `updated ${ago} min ago`)}</span></div>
    <p class="dp-sub">${esc(status)}</p>
    <div class="dp-bar" aria-hidden="true"><i style="width:${total ? Math.round(done / total * 100) : 0}%"></i></div>
    <table class="dp-table"><thead><tr><th>${t('품목', 'Item')}</th><th>${t('주문', 'Ordered')}</th><th>${t('공장 출고', 'Factory')}</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${esc(names[r.product_id] || r.product_id)}</td><td>${r.ordered} ${esc(unit[r.product_id])}</td><td>${r.checked ? `<span class="${r.diff ? 'diff' : ''}">${r.factory}${r.diff ? ' ⚠️' : ' ✓'}</span>` : `<span class="wait">${t('확인 전', 'Pending')}</span>`}</td></tr>`).join('')}
    </tbody></table>
    ${canReceive ? `${unchecked ? `<p class="dp-note">${t(`공장이 아직 확인 안 한 품목 ${unchecked}개는 주문 수량으로 처리돼요. 실제로 받은 수량은 다음 화면(입고 확인)에서 적어요.`, `${unchecked} item(s) not confirmed by the factory will use the ordered quantity. Enter what actually arrived on the next screen.`)}</p>` : ''}
      <button class="dp-btn" data-dp-receive="${esc(order.id)}" ${busy ? 'disabled' : ''}>📦 ${t('물건 받았어요 → 입고 확인 시작', 'Goods arrived → start receiving')}</button>`
      : `<p class="dp-note">${t('공장이 담는 대로 여기 수량이 바뀌어요. 도착하는 날 입고 확인을 시작할 수 있어요.', 'Quantities update here as the factory packs. You can start receiving on the delivery day.')}</p>`}
    ${msg ? `<p class="dp-msg" role="status">${esc(msg)}</p>` : ''}
  </section>`;
}

const view = {host: null, c: null, timer: null, progress: {}, busy: null, msg: {}};
async function refresh() {
  const {host, c} = view;
  if (!host?.isConnected) { clearInterval(view.timer); view.timer = null; return; }
  const ids = c.pending.map(o => o.id);
  if (ids.length && c.db && !c.preview) {
    const {data, error} = await c.db.rpc('kream_store_dispatch_progress', {target_orders: ids});
    if (!error) for (const p of data || []) view.progress[p.order_id] = p;
    if ((data || []).some(p => p.finalized)) return c.reload?.();   // 공장이 방금 출고 완료를 눌렀으면 입고 목록으로
  }
  draw();
}
function draw() {
  const {host, c} = view; if (!host?.isConnected) return;
  host.innerHTML = c.pending.map(o => dispatchProgressHtml(o, view.progress[o.id], {t: c.t, esc: c.esc, lang: c.lang, busy: view.busy === o.id, msg: view.msg[o.id]})).join('');
  host.querySelectorAll('[data-dp-receive]').forEach(b => b.addEventListener('click', () => receive(b.dataset.dpReceive)));
}
async function receive(orderId) {
  const {c} = view; if (view.busy || c.preview) return;
  const rows = progressRows(view.progress[orderId]?.lines), unchecked = rows.filter(r => !r.checked).length;
  if (!confirm(c.t(`물건을 받았나요? 공장 출고를 마감하고 입고 확인을 시작해요.${unchecked ? `\n공장 미확인 ${unchecked}개는 주문 수량으로 처리돼요.` : ''}`, `Did the goods arrive? This closes the factory dispatch and starts receiving.${unchecked ? `\n${unchecked} unconfirmed item(s) will use the ordered quantity.` : ''}`))) return;
  view.busy = orderId; view.msg[orderId] = ''; draw();
  const {error} = await c.db.rpc('kream_close_dispatch_from_store', {target_order: orderId, request_id: crypto.randomUUID()});
  view.busy = null;
  if (error) { view.msg[orderId] = /early/i.test(error.message) ? c.t('도착하는 날부터 시작할 수 있어요.', 'You can start on the delivery day.') : c.t('시작하지 못했어요. 다시 눌러 주세요.', 'Could not start. Please try again.'); return draw(); }
  c.say?.(c.t('입고 확인을 시작해요. 받은 수량을 확인해 주세요.', 'Receiving started. Please check what arrived.'));
  await c.reload?.();
}

/** c: {db, t, esc, lang, preview, orders, store, reload, say} */
export function renderStoreDispatchProgress(host, c) {
  ensureStyle();
  const pending = pendingDispatchOrders(c.orders, c.store);
  view.host = host; view.c = {...c, pending};
  draw();
  if (!pending.length) { clearInterval(view.timer); view.timer = null; return; }
  refresh();
  if (!view.timer) view.timer = setInterval(refresh, REFRESH_MS);
}
