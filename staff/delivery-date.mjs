export function validDeliveryDate(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;}
export function fullDeliveryDate(value,lang='ko'){return new Intl.DateTimeFormat(lang==='en'?'en-CA':'ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'long',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));}
export function confirmDeliveryDate(value,{lang='ko',doc=document,actionLabel}={}){
 if(!validDeliveryDate(value))return Promise.resolve(false);
 const text=(ko,en)=>lang==='en'?en:ko,overlay=doc.createElement('div'),dialog=doc.createElement('div');overlay.className='delivery-date-overlay';overlay.setAttribute('style','position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(50,52,45,.47);padding:14px;box-sizing:border-box');dialog.className='install-dialog delivery-date-dialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','deliveryDateTitle');dialog.setAttribute('style','position:relative;inset:auto;margin:0');
 const symbol=doc.createElement('div');symbol.className='delivery-confirm-symbol';symbol.textContent='📅';symbol.setAttribute('aria-hidden','true');
 const title=doc.createElement('h2');title.id='deliveryDateTitle';title.textContent=text('물건 받는 날이','Will you receive your items on');
 const date=doc.createElement('span');date.dataset.deliveryDate=value;date.className='delivery-confirm-value';date.textContent=new Intl.DateTimeFormat(lang==='en'?'en-CA':'ko-KR',{month:'long',day:'numeric',weekday:'long',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
 const question=doc.createElement('span');question.className='delivery-confirm-question';question.textContent=text('이 맞나요?','?');title.append(date,question);
 const help=doc.createElement('p');help.className='delivery-confirm-help';help.textContent=text('날짜를 한번 더 확인 !','Double-check the date!');
 const actions=doc.createElement('div');actions.className='actions';const yes=doc.createElement('button'),change=doc.createElement('button');yes.className='primary';yes.type=change.type='button';yes.textContent=actionLabel||text('네. 맞아요! ( 발주 완료하기 )',"Yes, that’s right! ( Complete order )");change.textContent=text('날짜 바꾸기','Change date');actions.append(yes,change);dialog.append(symbol,title,help,actions);overlay.append(dialog);doc.body.append(overlay);
 return new Promise(resolve=>{
  let settled=false;
  const finish=accepted=>{
   if(settled)return;settled=true;yes.disabled=change.disabled=true;
   // Settle the action before cleanup; no native dialog close event is needed.
   resolve(accepted);
   try{overlay.remove();}catch{/* Cleanup cannot block an acknowledged click. */}
  };
  yes.onclick=()=>finish(true);change.onclick=()=>finish(false);
  overlay.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();finish(false);}else if(event.key==='Tab'){event.preventDefault();(doc.activeElement===change?yes:change).focus();}};
  change.focus();
 });
}

export function defaultReceiptDate(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
 return new Date(Date.UTC(+p.year,+p.month-1,+p.day+(+p.hour<3?0:1))).toISOString().slice(0,10);
}
export function receiptRequestLabel(value,lang='ko'){return fullDeliveryDate(value,lang)+(lang==='en'?' — requested receipt date':' 입고 요청입니다.');}

export function restoredReceiptDate(saved,now=new Date()){
 const minimum=defaultReceiptDate(now),value=saved?.delivery_date;
 if(!validDeliveryDate(value))return minimum;
 const empty=!(saved?.items||[]).length&&!saved?.note?.trim();
 return empty&&value<minimum?minimum:value;
}
export function selectableReceiptDate(value,now=new Date()){return validDeliveryDate(value)&&value>=defaultReceiptDate(now);}
