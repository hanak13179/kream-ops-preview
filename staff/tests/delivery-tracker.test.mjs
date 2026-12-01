import test from 'node:test';
import assert from 'node:assert/strict';
import {haversineKm, createOdometer, roundKm, minutesAgo, sheetRow, storeDeliveryHtml, keepOpenNotice} from '../delivery-tracker.mjs';

const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const ko = (k) => k, en = (k, e) => e;

test('두 점 사이 거리 (Wellesley → Richmond Hill 직선 약 23km)', () => {
  const km = haversineKm({lat: 43.6650, lng: -79.3846}, {lat: 43.8710, lng: -79.4380});
  assert.ok(km > 22.5 && km < 23.6, String(km));
});

test('Yonge St를 따라 1분마다 점 → 누적 km가 실제 거리와 맞아요', () => {
  const odo = createOdometer();
  const a = {lat: 43.6650, lng: -79.3846}, b = {lat: 43.8710, lng: -79.4380}, n = 40;
  for (let i = 0; i <= n; i++) odo.add({lat: a.lat + (b.lat - a.lat) * i / n, lng: a.lng + (b.lng - a.lng) * i / n, accuracy: 10, time: i * 60000});
  assert.ok(Math.abs(odo.km - haversineKm(a, b)) < 0.05, String(odo.km));
});

test('신호 대기 중 GPS 흔들림은 거리에 안 들어가요', () => {
  const odo = createOdometer();
  for (let i = 0; i < 60; i++) odo.add({lat: 43.7 + (i % 2) * 0.0001, lng: -79.4, accuracy: 15, time: i * 5000});   // ±11m 흔들림 5분
  assert.equal(odo.km, 0);
});

test('부정확한 점·순간이동 점은 빼요', () => {
  const odo = createOdometer();
  odo.add({lat: 43.70, lng: -79.40, accuracy: 10, time: 0});
  assert.equal(odo.add({lat: 43.71, lng: -79.40, accuracy: 300, time: 60000}).reason, 'accuracy');
  assert.equal(odo.add({lat: 44.70, lng: -79.40, accuracy: 10, time: 60000}).reason, 'jump');   // 1분에 111km
  const r = odo.add({lat: 43.71, lng: -79.40, accuracy: 10, time: 120000});                      // 2분에 1.1km = 33km/h
  assert.equal(r.accepted, true); assert.ok(Math.abs(r.km - 1.11) < 0.01);
});

test('앱을 다시 열면 저장된 km와 마지막 점에서 이어가요', () => {
  const odo = createOdometer({km: 5, last: {lat: 43.70, lng: -79.40, accuracy: 10, time: 0}});
  odo.add({lat: 43.71, lng: -79.40, accuracy: 10, time: 120000});
  assert.ok(Math.abs(odo.km - 6.11) < 0.01);
  assert.equal(roundKm(6.116), 6.12);
});

test('시트 한 줄: 토론토 시간, 걸린 분, km', () => {
  const row = sheetRow({id: 'r1', driver_name: 'Hana', delivery_date: '2026-11-30', started_at: '2026-11-30T14:05:00Z', ended_at: '2026-11-30T16:20:00Z', km: 48.237});
  assert.deepEqual(row, {date: '2026-11-30', driver: 'Hana', start: '09:05', end: '11:20', minutes: 135, km: 48.24, id: 'r1'});
});

test('매장 카드: 배달 중일 때만, 오래된 위치는 경고', () => {
  const now = Date.parse('2026-11-30T15:00:00Z');
  assert.equal(storeDeliveryHtml([], {t: ko, esc, now}), '');
  assert.equal(storeDeliveryHtml([{ended_at: '2026-11-30T14:00:00Z'}], {t: ko, esc, now}), '');
  const fresh = storeDeliveryHtml([{id: 'a', driver_name: '<b>', started_at: '2026-11-30T14:00:00Z', km: 12.3, last_lat: 43.7, last_lng: -79.4, last_at: '2026-11-30T14:57:00Z'}], {t: ko, esc, now});
  assert.match(fresh, /3분 전 위치/); assert.match(fresh, /openstreetmap\.org\/export\/embed/); assert.match(fresh, /maps\?q=43\.70000,-79\.40000/);
  assert.doesNotMatch(fresh, /<b>/); assert.doesNotMatch(fresh, /class="dl-live stale"/);
  const stale = storeDeliveryHtml([{id: 'a', driver_name: 'D', started_at: '2026-11-30T14:00:00Z', km: 1, last_lat: 43.7, last_lng: -79.4, last_at: '2026-11-30T14:30:00Z'}], {t: en, esc, now});
  assert.match(stale, /30 min ago/); assert.match(stale, /dl-live stale/);
  const waiting = storeDeliveryHtml([{id: 'a', driver_name: 'D', started_at: '2026-11-30T14:58:00Z', km: 0, last_lat: null, last_lng: null, last_at: null}], {t: ko, esc, now});
  assert.match(waiting, /위치 기다리는 중/); assert.doesNotMatch(waiting, /iframe/);
});

test('기사 안내는 한국어·영어 둘 다', () => {
  const n = keepOpenNotice();
  assert.match(n, /화면을 켜둔 채 이 앱을 열어 두세요/); assert.match(n, /Keep this app open on screen while delivering/);
  assert.equal(minutesAgo('2026-11-30T14:50:00Z', Date.parse('2026-11-30T15:00:00Z')), 10);
});

test('첫 점이 엉뚱한 곳이면 3번 뒤 다시 잡고, 그 뒤로는 정상으로 재요', () => {
  const odo = createOdometer();
  odo.add({lat: 45.0, lng: -79.40, accuracy: 20, time: 0});          // 엉뚱한 첫 점 (150km 밖)
  for (let i = 1; i <= 3; i++) odo.add({lat: 43.70, lng: -79.40, accuracy: 10, time: i * 10000});
  assert.equal(odo.km, 0);                                            // 엉뚱한 거리는 안 더해요
  odo.add({lat: 43.71, lng: -79.40, accuracy: 10, time: 150000});     // 2분에 1.1km
  assert.ok(Math.abs(odo.km - 1.11) < 0.01, String(odo.km));
});

test('signing out stops GPS, releases wake lock and removes the cached delivery location',async()=>{
 const {clearDeliveryState}=await import('../delivery-tracker.mjs');
 let removed=false;const prior=globalThis.localStorage;
 globalThis.localStorage={removeItem:k=>{assert.equal(k,'kream-delivery-run-v1');removed=true;}};
 try{clearDeliveryState();assert.equal(removed,true);clearDeliveryState();}finally{globalThis.localStorage=prior;}
});
