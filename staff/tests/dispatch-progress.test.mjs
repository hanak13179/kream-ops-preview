import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingDispatchOrders, progressRows, dispatchProgressHtml} from '../dispatch-progress.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const ko = k => k, en = (k, e) => e;
const order = (id, date, extra = {}) => ({id, store_id: 'richmond-hill', delivery_date: date, status: 'submitted', dispatch_finalized_at: null,
  kream_order_items: [{product_id: 'milk', name_ko: '우유 2%', name_en: 'Milk 2%', order_unit: '봉', quantity: 4}, {product_id: 'tira', name_ko: '클래식 티라미수', name_en: 'Classic Tiramisu', order_unit: '개', quantity: 5}, {product_id: 'cheese', name_ko: '<치즈>', quantity: 6}], ...extra});

test('출고 완료 전인 우리 매장 발주만 (7일 전 ~ 내일)', () => {
  const list = pendingDispatchOrders([order('a', '2026-12-01'), order('b', '2026-12-02'), order('c', '2026-12-03'), order('d', '2026-11-20'),
    order('e', '2026-12-01', {dispatch_finalized_at: '2026-12-01T12:00:00Z'}), order('f', '2026-12-01', {status: 'cancelled'}), order('g', '2026-12-01', {store_id: 'downtown'}), order('h', '2026-11-27')], 'richmond-hill', '2026-12-01');
  assert.deepEqual(list.map(o => o.id), ['h', 'a', 'b']);
});

test('공장 수량: 체크한 것만, 주문과 다르면 표시', () => {
  const rows = progressRows([{product_id: 'milk', ordered: 4, factory_qty: 4, checked: true}, {product_id: 'tira', ordered: 5, factory_qty: 3, checked: true}, {product_id: 'cheese', ordered: 6, factory_qty: 6, checked: false}]);
  assert.deepEqual(rows.map(r => [r.factory, r.diff]), [[4, false], [3, true], [null, false]]);
});

test('오늘 도착분: 받았어요 버튼 + 미확인 안내, 내일 도착분: 안내만', () => {
  const progress = {updated_at: '2026-12-01T16:57:00Z', lines: [{product_id: 'milk', ordered: 4, factory_qty: 4, checked: true}, {product_id: 'tira', ordered: 5, factory_qty: 3, checked: true}, {product_id: 'cheese', ordered: 6, checked: false}]};
  const now = Date.parse('2026-12-01T17:00:00Z');
  const today = dispatchProgressHtml(order('a', '2026-12-01'), progress, {t: ko, esc, today: '2026-12-01', now});
  assert.match(today, /체크 2\/3/); assert.match(today, /3분 전 업데이트/); assert.match(today, /data-dp-receive="a"/);
  assert.match(today, /미확인|확인 안 한 품목 1개/); assert.match(today, /3 ⚠️/); assert.match(today, /&#60;치즈&#62;/);
  const tomorrow = dispatchProgressHtml(order('b', '2026-12-02'), progress, {t: en, esc, lang: 'en', today: '2026-12-01', now});
  assert.doesNotMatch(tomorrow, /data-dp-receive/); assert.match(tomorrow, /start receiving on the delivery day/); assert.match(tomorrow, /Classic Tiramisu/);
  const allDone = dispatchProgressHtml(order('a', '2026-12-01'), {lines: progress.lines.map(l => ({...l, checked: true, factory_qty: l.ordered}))}, {t: ko, esc, today: '2026-12-01', now});
  assert.match(allDone, /다 담았어요/); assert.doesNotMatch(allDone, /확인 안 한 품목/);
});
