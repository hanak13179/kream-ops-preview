// The running app URL is the release identity; never keep a second build constant.
export function appBuildFromUrl(url){try{return new URL(url).searchParams.get('v')||null;}catch{return null;}}
export function appBuildFromHtml(html){
 return /<script\b[^>]*\bsrc=["'][^"']*\bapp\.mjs\?v=([^"'&]+)[^"']*["']/i.exec(html)?.[1]||null;
}
// CDN이 index.html을 잠깐 예전 것으로 줄 때가 있어요 (ops-build-check 값을 무시하고 캐시 HIT).
// 그래서 날짜가 더 예전인 버전이나, 방금 그 버전으로 새로 불러왔는데도 다른 버전이 열린 경우는 '새 화면'이 아니에요.
export function buildDate(build){return /^(\d{8})/.exec(String(build||''))?.[1]||null;}
export function isNewerRelease(latest,build,requested=null){
 if(!latest||!build||latest===build)return false;
 if(requested&&requested===latest)return false;
 const a=buildDate(latest),b=buildDate(build);
 if(a&&b&&a<b)return false;
 return true;
}
export function watchClientRelease({doc=globalThis.document,win=globalThis.window,fetcher=globalThis.fetch,prepareRefresh=async()=>true,isEligible=()=>true,build=null}={}){
 if(!doc?.body||!win?.location||!fetcher||!build){const stop=()=>{};stop.check=()=>{};return stop;}
 let checking=false,lastCheck=0,disposed=false;
 const check=async()=>{
  if(disposed)return;
  if(!isEligible()){doc.querySelector('#clientReleaseNotice')?.remove();return;}
  if(checking||doc.hidden||Date.now()-lastCheck<60000)return;
  checking=true;lastCheck=Date.now();
  try{
   const url=new URL('./index.html',win.location.href);url.searchParams.set('ops-build-check',String(lastCheck));
   const response=await fetcher(url,{cache:'no-store',credentials:'same-origin'});
   if(!response.ok||disposed)return;
   const latest=appBuildFromHtml(await response.text());
   if(disposed||!isEligible())return;
   let requested=null;try{requested=new URL(win.location.href).searchParams.get('ops-release');}catch{}
   if(!isNewerRelease(latest,build,requested)){doc.querySelector('#clientReleaseNotice')?.remove();return;}
   if(doc.querySelector('#clientReleaseNotice'))return;
   const notice=doc.createElement('section');notice.id='clientReleaseNotice';notice.setAttribute('role','status');notice.setAttribute('style','position:fixed;top:8px;left:12px;right:12px;z-index:2147483001;max-width:620px;margin:auto;padding:12px;background:#fff0e7;color:#513c32;border:2px solid #ff4b29;border-radius:12px;box-shadow:0 3px 14px #0002');
   const english=doc.documentElement.lang==='en',message=doc.createElement('span'),button=doc.createElement('button');
   message.textContent=english?'An updated screen is ready. Save your basket and reload.':'새 화면이 준비됐어요. 발주함을 저장하고 새로 불러와 주세요.';
   button.type='button';button.textContent=english?'Save & reload':'저장하고 새 화면 열기';button.setAttribute('style','margin:8px 0 0;padding:8px 12px;background:#ff4b29;color:white;border:0;border-radius:8px;font-weight:700');
   button.onclick=async()=>{button.disabled=true;try{if(!await prepareRefresh())return;const target=new URL(win.location.href);target.searchParams.set('ops-release',latest);win.location.replace(target.href);}catch{message.textContent=english?'Could not save. Your entries are still here; try again.':'저장하지 못했어요. 입력은 그대로 있으니 다시 시도해 주세요.';}finally{button.disabled=false;}};
   notice.append(message,doc.createElement('br'),button);doc.body.append(notice);
  }catch{/* Offline checks never interrupt ordering. */}finally{checking=false;}
 };
 doc.addEventListener('visibilitychange',check);win.addEventListener('focus',check);const timer=win.setInterval(check,300000);check();
 const stop=()=>{disposed=true;win.clearInterval(timer);doc.removeEventListener('visibilitychange',check);win.removeEventListener('focus',check);doc.querySelector('#clientReleaseNotice')?.remove();};
 stop.check=check;return stop;
}
