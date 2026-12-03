import {displayQuantity,storageUnit} from './dispatch-storage-model.mjs?v=20261203-midland-bomb-table';
// 공장 출고 확정 전 입고 (1·3·4호점): 공장이 출고 준비에서 저장한 수량을 미리 보여주고,
// 물건이 오면 "입고 시작"으로 출고를 자동 확정한 뒤 원래 입고확인 흐름으로 넘어가요. 미들랜드는 보이지 않아요.
let timer = null, last = '', lastFetch = 0, lastRows = null, lastStore = '', generation=0;
export function clearEarlyReceiving(){clearTimeout(timer);generation++;last='';lastFetch=0;lastRows=null;lastStore='';}
export function pendingQuantity(p,lang='ko'){const product={product_id:p.product_id,id:p.product_id,order_unit:p.unit};return `${displayQuantity(product,p.quantity)} ${storageUnit(product,lang)}`;}
function confirmStart(t){const back=document.createElement('div');back.style.cssText='position:fixed;inset:0;z-index:10000;background:#35271977;display:grid;place-items:center;padding:16px';const dialog=document.createElement('div');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.style.cssText='background:#fffaf7;border-radius:14px;padding:18px;width:min(440px,100%);color:#49382f';const title=document.createElement('h3');title.textContent=t('입고를 시작할까요?','Start receiving?');dialog.setAttribute('aria-label',title.textContent);const p=document.createElement('p');p.textContent=t('현재 공장 저장 수량으로 출고를 확정해요. 그다음 실제 받은 수량을 하나씩 확인해 주세요.','Dispatch will be finalized using the current factory quantities. Next, check each quantity actually received.');const actions=document.createElement('div');actions.style.cssText='display:flex;justify-content:flex-end;gap:8px';const no=document.createElement('button'),yes=document.createElement('button');no.type=yes.type='button';no.textContent=t('취소','Cancel');yes.textContent=t('입고 시작','Start receiving');actions.append(no,yes);dialog.append(title,p,actions);back.append(dialog);document.body.append(back);return new Promise(resolve=>{const finish=value=>{back.remove();resolve(value);};no.onclick=()=>finish(false);yes.onclick=()=>finish(true);back.onkeydown=e=>{if(e.key==='Escape')finish(false);};no.focus();});}
export function groupPending(rows = []) {
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.order_id)) by.set(r.order_id, {order_id: r.order_id, delivery_date: r.delivery_date, items: []});
    by.get(r.order_id).items.push({product_id: r.product_id, name_ko: r.name_ko, name_en: r.name_en, unit: r.order_unit, ordered: Number(r.ordered), quantity: Number(r.quantity), saved: !!r.factory_saved});
  }
  return [...by.values()];
}
export async function renderEarlyReceiving(box, c) {
  const {db, store, t, esc, say, reload} = c;
  clearTimeout(timer);const ticket=++generation;
  if (!box || c.preview || !store || store === 'midland' || c.profile?.role === 'factory' && !(c.profile.store_ids || []).includes(store)) { if (box) box.innerHTML = ''; return; }
  // 입고 화면은 자주 다시 그려져요: 5초 안이면 방금 받은 자료를 다시 써요 (서버 부담 줄이기)
  let rows = [];
  if (lastRows && lastStore === store && Date.now() - lastFetch < 5000) rows = lastRows;
  else { try { const r = await db.rpc('kream_store_pending_dispatch', {target_store: store}); if (r.error) { box.innerHTML = ''; return; } rows = r.data || []; } catch { box.innerHTML = ''; return; } lastRows = rows; lastStore = store; lastFetch = Date.now(); }
  if (!box.isConnected||ticket!==generation) return;
  const key = JSON.stringify(rows);
  if (key !== last || !box.innerHTML) {
    last = key;
    const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Toronto'}).format(new Date());
    const name = p => c.lang === 'en' ? (p.name_en || p.name_ko) : (p.name_ko || p.name_en);
    box.innerHTML = groupPending(rows).map(g => {
      const arrived = g.delivery_date <= today;
      return `<section class="panel early-receive" style="border:2px dashed #e0b25a;background:#fffaf0;border-radius:16px;padding:12px;margin:10px 0">
        <b style="font-size:16px">🚚 ${t('공장 출고 확정 전', 'Before factory confirmation')} · ${esc(g.delivery_date)} ${t('도착분', 'delivery')}</b>
        <p style="margin:4px 0 8px;color:#6b665c;font-size:13px">${t('공장이 출고 준비에서 저장한 수량이에요. 공장이 고치면 여기도 바로 바뀌어요. 물건이 오면 아래 버튼을 눌러 입고를 시작해요.', 'Quantities the factory saved while preparing. Changes show here right away. When the goods arrive, start receiving below.')}</p>
        <div>${g.items.map(p => `<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid #0000000d"><span>${esc(name(p))}${p.saved ? ` <small style="color:#9a6b00">· ${t('공장 저장', 'factory saved')}</small>` : ''}</span><span style="white-space:nowrap"><b>${esc(pendingQuantity(p,c.lang))}</b>${p.quantity !== p.ordered ? ` <small style="color:#9a9488"><s>${esc(pendingQuantity({...p,quantity:p.ordered},c.lang))}</s></small>` : ''}</span></div>`).join('')}</div>
        <button type="button" data-early-start="${esc(g.order_id)}" ${arrived ? '' : 'disabled'} style="width:100%;margin-top:10px;min-height:46px;border:0;border-radius:12px;background:${arrived ? '#c2410c' : '#d6d3cc'};color:#fff;font-weight:700">${arrived ? '📦 ' + t('물건 받았어요 · 입고 시작', 'Goods arrived · start receiving') : t('도착일에 입고할 수 있어요', 'You can receive on the delivery date')}</button>
      </section>`;
    }).join('');
    box.querySelectorAll('[data-early-start]').forEach(b => b.onclick = async () => {
      if (!await (c.confirmEarlyReceiving||confirmStart)(t)) return;
      b.disabled = true;
      try { const r = await db.rpc('kream_store_start_receiving', {target_order: b.dataset.earlyStart}); if (r.error) throw r.error; last = ''; lastRows = null; await reload(); c.refreshWorkflowSources?.(); say(t('입고를 시작했어요. 받은 수량을 확인하고 입고 완료를 눌러 주세요.', 'Receiving started. Check the quantities and complete the receipt.')); }
      catch (e) { b.disabled = false; say(t('입고를 시작하지 못했어요. 새로고침 후 다시 눌러 주세요.', 'Could not start receiving. Refresh and try again.') + ' ' + (e?.message || ''), true); }
    });
  }
  // 공장이 수량을 고치면 10초 안에 반영
  timer = setTimeout(() => { lastRows = null; if (box.isConnected && !document.hidden) renderEarlyReceiving(box, c); else if (box.isConnected) timer = setTimeout(() => renderEarlyReceiving(box, c), 10000); }, 10000);
}
