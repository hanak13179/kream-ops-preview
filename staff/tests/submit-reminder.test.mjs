import test from 'node:test';
import assert from 'node:assert/strict';
import {needsSubmitReminder, submitReminderHtml} from '../submit-reminder.mjs';

test('발주함에 담겨 있고 아직 발주완료 전일 때만 리마인더를 보여줘요', () => {
  assert.equal(needsSubmitReminder({count: 3}), true);
  assert.equal(needsSubmitReminder({count: 0}), false);                         // 빈 발주함
  assert.equal(needsSubmitReminder({count: 3, submitted: true}), false);        // 이미 발주완료
  assert.equal(needsSubmitReminder({count: 3, uncertain: true}), false);        // 전송 결과 확인 중 (중복 발주 막기)
  assert.equal(needsSubmitReminder({count: 3, reviewRequested: true}), false);  // 미드랜드 검토 요청 후
});

test('리마인더는 실제 버튼 이름을 그대로 써요', () => {
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const ko = submitReminderHtml({count: 5, actionLabel: '발주완료', t: k => k, esc});
  assert.match(ko, /아직 공장에 안 갔어요/); assert.match(ko, /발주함 5개/); assert.match(ko, /'발주완료'/);
  const en = submitReminderHtml({count: 1, actionLabel: '<x>', t: (k, e) => e, esc, saved: true});
  assert.match(en, /Not sent to the factory yet/); assert.match(en, /&#60;x&#62;/); assert.match(en, /submit-reminder saved/);
});
