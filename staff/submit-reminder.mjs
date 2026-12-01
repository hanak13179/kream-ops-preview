// 발주완료 리마인더: 발주함에 담기만 하고 '발주완료'를 안 누르면 공장에 안 가요.
// 발주함 바(화면 아래 항상 보이는 곳)와 '발주함 저장 완료' 화면에 크게 알려줘서 안 까먹게 해요.
const STYLE_ID = 'submit-reminder-style';
export const SUBMIT_REMINDER_CSS = `
.submit-reminder{flex-basis:100%;display:flex;gap:8px;align-items:center;margin:0 0 6px;padding:9px 12px;border-radius:10px;background:#fff3c4;border:1.5px solid #e8b931;color:#5c4300;font-size:14px;font-weight:700;line-height:1.35}
.submit-reminder .bell{font-size:18px;flex:none;animation:submit-reminder-ring 2.4s ease-in-out infinite}
body #cart .submit-reminder b,.submit-reminder b{display:inline;min-width:0;height:auto;padding:0;margin:0;border-radius:0;background:none;color:#b34a2b!important;font-size:inherit;line-height:inherit}
.submit-reminder.saved{margin:12px 0 4px;font-size:16px;padding:12px 14px}
@keyframes submit-reminder-ring{0%,80%,100%{transform:rotate(0)}85%{transform:rotate(14deg)}90%{transform:rotate(-12deg)}95%{transform:rotate(8deg)}}
body.has-submit-reminder.signed-in main{padding-bottom:210px}   /* 리마인더만큼 바가 높아져도 마지막 품목이 가려지지 않게 */
@media (prefers-reduced-motion:reduce){.submit-reminder .bell{animation:none}}
`;
export function ensureSubmitReminderStyle(doc = globalThis.document) {
  if (!doc || doc.getElementById?.(STYLE_ID)) return;
  const el = doc.createElement('style'); el.id = STYLE_ID; el.textContent = SUBMIT_REMINDER_CSS; doc.head.appendChild(el);
}

/** 보여줄지: 담긴 품목이 있고, 아직 발주완료 전이고, 전송 확인 중이 아닐 때만.
 *  {count, submitted, uncertain, reviewRequested} → boolean */
export function needsSubmitReminder({count = 0, submitted = false, uncertain = false, reviewRequested = false} = {}) {
  return count > 0 && !submitted && !uncertain && !reviewRequested;
}

/** 리마인더 HTML. actionLabel: 버튼 이름 그대로 ('발주완료' / 미드랜드는 '관리자 검토 요청'·'최종 발주') */
export function submitReminderHtml({count, actionLabel, t, esc, saved = false}) {
  const label = esc(actionLabel);
  return `<p class="submit-reminder${saved ? ' saved' : ''}" role="status"><span class="bell" aria-hidden="true">🔔</span><span>${
    t(`아직 공장에 안 갔어요 · 발주함 ${count}개 · 다 담았으면 <b>'${label}'</b>을 꼭 눌러 주세요`,
      `Not sent to the factory yet · ${count} in basket · when you’re done, tap <b>‘${label}’</b>`)}</span></p>`;
}
