// 딜리버리 데이터 시트: 앱에서 '배달 끝'을 누르면 'Delivery Log' 탭에 한 줄 추가돼요.
// 같은 배달이 다시 와도 (기록 ID가 같으면) 두 번 적지 않아요.
// 스크립트 속성 DELIVERY_KEY = kream-delivery-log (앱의 SHEET_KEY와 같게)

const TAB = 'Delivery Log';

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    const key = PropertiesService.getScriptProperties().getProperty('DELIVERY_KEY') || 'kream-delivery-log';
    if (body.key !== key) return reply({ok: false, error: 'BAD_KEY'});
    if (body.action !== 'logDelivery') return reply({ok: false, error: 'UNKNOWN_ACTION'});
    const r = body.row || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date || '') || !r.id || !(Number(r.km) >= 0 && Number(r.km) <= 2000)) return reply({ok: false, error: 'BAD_ROW'});

    const lock = LockService.getScriptLock(); lock.waitLock(10000);
    try {
      const sheet = SpreadsheetApp.getActive().getSheetByName(TAB);
      const last = sheet.getLastRow();
      if (last > 1) {
        const ids = sheet.getRange(2, 7, last - 1, 1).getValues().map(x => String(x[0]));
        if (ids.indexOf(String(r.id)) >= 0) return reply({ok: true, duplicate: true});
      }
      const [y, m, d] = r.date.split('-').map(Number);
      sheet.appendRow([new Date(y, m - 1, d), String(r.driver || '').slice(0, 80), String(r.start || ''), String(r.end || ''),
        Math.max(0, Math.round(Number(r.minutes) || 0)), Math.round(Number(r.km) * 100) / 100, String(r.id)]);
      sheet.getRange(sheet.getLastRow(), 1).setNumberFormat('yyyy-mm-dd');
    } finally { lock.releaseLock(); }
    return reply({ok: true});
  } catch (err) {
    return reply({ok: false, error: String(err && err.message || err)});
  }
}

function reply(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
