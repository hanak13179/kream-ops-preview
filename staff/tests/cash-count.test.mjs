import test from 'node:test';import assert from 'node:assert/strict';
import {cashPlan,envelope,cashDate,billText} from '../cash-count.mjs';
const c={'50':3,'20':5,'10':2,'5':2,'2':15,'1':83,'0.25':128};
test('total, extra over the float and the bill-only envelope',()=>{const p=cashPlan({counts:c,open:300});assert.equal(p.total,425);assert.equal(p.extra,125);assert.equal(p.envelope,125);assert.equal(p.nextOpen,300);});
test('only bills go in the envelope: $121 extra → $120, $1 stays for tomorrow',()=>{const p=cashPlan({counts:{'100':4,'20':1,'1':1},open:300,cashSales:121});assert.equal(p.envelope,120);assert.equal(p.nextOpen,301);assert.equal(p.diff,0);assert.equal(billText(p.bills),'$100×1 + $20×1');});
test('envelope uses the bills actually in the till',()=>{assert.deepEqual(envelope({'50':1,'20':3},60),{amount:60,bills:{'20':3}});assert.equal(envelope({'100':1,'20':1,'1':1},71).amount,20);assert.equal(envelope({'1':50},40).amount,0);});
test('closing after midnight still counts as the previous day',()=>{assert.equal(cashDate(new Date('2026-11-23T06:30:00Z')),'2026-11-22');assert.equal(cashDate(new Date('2026-11-23T14:00:00Z')),'2026-11-23');});

test('tips are shared by hours, cash and card separately, to the cent', async () => {
  const {shareTips, salesTotal} = await import('../cash-count.mjs');
  const r = shareTips(100, 50.01, [{name: 'A', hours: 6}, {name: 'B', hours: 3}, {name: '', hours: ''}]);
  assert.equal(r.hours, 9);
  assert.deepEqual(r.people.map(p => [p.name, p.cash, p.card]), [['A', 66.67, 33.34], ['B', 33.33, 16.67]]);
  assert.equal(r.people.reduce((a, p) => a + p.total, 0).toFixed(2), '150.01');
  assert.deepEqual(shareTips(20, 0, [{name: 'A', hours: 0}]).people[0].cash, 0);
  assert.equal(salesTotal(1496.76, 1337.62), 159.14);   // After − Before = 세금 (더하지 않아요)
  assert.equal(salesTotal(635.01, ''), '');
  assert.equal(salesTotal('', ''), '');
});

test('시트 박스를 앱 값으로 불러와요', async () => {
  const {fromSheetBox, crewFromSchedule} = await import('../cash-count.mjs');
  const v = fromSheetBox({counts: [1, 0, 2, '', 0, 0, 0, 4, 0, 0], open: 200, pos: 150.5, after: 300, before: 265.49, cashTips: 20, cardTips: '', crew: [{name: 'A', hours: 5}]}, {counts: {'5': 9}, open: 200, note: 'x'});
  assert.deepEqual(v.counts, {'100': 1, '20': 2, '0.25': 4});
  assert.equal(v.cashSales, 150.5); assert.equal(v.total, 34.51); assert.equal(v.cardTips, ''); assert.equal(v.note, 'x');
  assert.deepEqual(v.crew, [{name: 'A', hours: 5}]);
  assert.deepEqual(crewFromSchedule([{name: 'A', hours: ''}], [{name: 'B', hours: 6.5}]), [{name: 'B', hours: 6.5}]);
  assert.equal(crewFromSchedule([{name: 'A', hours: 4}], [{name: 'B', hours: 6.5}]), null);
  assert.equal(crewFromSchedule([], []), null);
});

test('전날 마감에서 남긴 돈이 오늘 오픈시재가 돼요 (아침에 안 세요)', async () => {
  const {closingFloat} = await import('../cash-count.mjs');
  // 시트 박스 counts 순서: $100 $50 $20 $10 $5 $2 $1 25¢ 10¢ 5¢ · 합계 $425, 오픈 $300 → 봉투 $125, 남긴 돈 $300
  assert.equal(closingFloat({counts: [0, 3, 5, 2, 2, 15, 83, 128, 0, 0], open: 300}), 300);
  // 남는 돈 $121 → 봉투 $120, $1은 남겨서 다음 날 오픈시재 $301
  assert.equal(closingFloat({counts: [4, 0, 1, 0, 0, 0, 1, 0, 0, 0], open: 300}), 301);
  // 센 게 없는 박스(4호점 등)·빈 박스는 마감 금액이 없어요
  assert.equal(closingFloat({counts: [], open: '', pos: 40}), null);
  assert.equal(closingFloat(null), null);
});

test('시트에 오픈시재가 적혀 있으면 그게 기준이에요', async () => {
  const {fromSheetBox} = await import('../cash-count.mjs');
  const v = fromSheetBox({counts: [], open: 250}, {counts: {}, open: 301, openFrom: '2026-11-29'});
  assert.equal(v.open, 250); assert.equal(v.openFrom, 'sheet');
  assert.equal(fromSheetBox({counts: [], open: ''}, {counts: {}, open: 301, openFrom: '2026-11-29'}).openFrom, '2026-11-29');
});

test('After Tax = Before Tax + 세금 + 수수료 (직원이 더하지 않아요)', async () => {
  const {afterTaxFrom} = await import('../cash-count.mjs');
  assert.equal(afterTaxFrom(1337.62, 159.14, ''), 1496.76);
  assert.equal(afterTaxFrom(1337.62, 159.14, 12.5), 1509.26);
  assert.equal(afterTaxFrom(0.1, 0.2, 0), 0.3);              // 소수점 오차 없이
  assert.equal(afterTaxFrom(1337.62, '', 12.5), '');          // 세금을 아직 안 적었으면 계산 안 해요
  assert.equal(afterTaxFrom('', 159.14, ''), '');
});

test('예전 기록·시트 값(After·Before만)은 차이를 세금 칸으로 옮겨요', async () => {
  const {withTaxes, fromSheetBox} = await import('../cash-count.mjs');
  const old = withTaxes({afterTax: 1496.76, beforeTax: 1337.62});
  assert.deepEqual([old.taxes, old.fees, old.afterTax], [159.14, '', 1496.76]);
  const kept = withTaxes({afterTax: 1509.26, beforeTax: 1337.62, taxes: 159.14, fees: 12.5});   // 맞으면 그대로
  assert.deepEqual([kept.taxes, kept.fees], [159.14, 12.5]);
  const v = fromSheetBox({counts: [], after: 1509.26, before: 1337.62}, {counts: {}, taxes: 159.14, fees: 12.5});
  assert.deepEqual([v.taxes, v.fees, v.afterTax, v.total], [159.14, 12.5, 1509.26, 171.64]);
  const changed = fromSheetBox({counts: [], after: 1500, before: 1337.62}, {counts: {}, taxes: 159.14, fees: 12.5});  // 시트에서 고쳤으면 시트 기준
  assert.deepEqual([changed.taxes, changed.fees, changed.afterTax], [162.38, '', 1500]);
});
