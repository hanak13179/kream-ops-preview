import {PreviewMenuRepository} from '../menu-display-store.mjs';
import {AtomicMenuCache} from './player-cache.mjs';
import {createPlayerChrome} from './player-chrome.mjs';
import {MENU_API,MENU_PUBLIC_KEY,MENU_PLAYER_ENDPOINT} from './player-config.mjs';
const params=new URLSearchParams(location.search),displayId=params.get('display')||'',demo=params.get('preview')==='1'&&['127.0.0.1','localhost','[::1]'].includes(location.hostname);
const fragment=new URLSearchParams(location.hash.slice(1)),savedKey=localStorage.getItem('kream-menu-tv:'+displayId),key=fragment.get('link')||savedKey;
if(fragment.has('link')){localStorage.setItem('kream-menu-tv:'+displayId,key);history.replaceState(null,'',location.pathname+location.search);}
const screen=document.querySelector('#screen'),status=document.querySelector('#status'),controls=document.querySelector('#controls');
const chrome=createPlayerChrome({target:window,render:visible=>{
 document.body.classList.toggle('tv-chrome-hidden',!visible);
 controls.setAttribute('aria-hidden',String(!visible));status.setAttribute('aria-hidden',String(!visible));
 if(!visible&&controls.contains(document.activeElement))document.activeElement.blur();
}});
const ledger=new PreviewMenuRepository({active:false}),cache=new AtomicMenuCache(ledger);
let active=null,index=0,timer=null,assetURL=null,polling=false,offlineTest=false,stopped=false;
function message(text){status.textContent=`${displayId} · ${text}`;}
function notice(text){chrome.setPlaying(false);screen.replaceChildren();const box=document.createElement('div');box.className='notice';const title=document.createElement('h1');title.textContent='kream';const p=document.createElement('p');p.textContent=text;box.append(title,p);screen.append(box);}
async function show(){
 clearTimeout(timer);if(!active?.manifest?.items?.length)return;
 const portrait=active.manifest.orientation==='portrait'&&innerWidth>innerHeight;screen.style.inset=portrait?'auto':'0';screen.style.width=portrait?'100vh':'100%';screen.style.height=portrait?'100vw':'100%';screen.style.left=portrait?'50%':'0';screen.style.top=portrait?'50%':'0';screen.style.transform=portrait?'translate(-50%,-50%) rotate(90deg)':'none';
 const item=active.manifest.items[index],oldURL=assetURL;
 try{const url=await cache.asset(item);if(stopped){URL.revokeObjectURL(url);return;}assetURL=url;const el=document.createElement(item.kind==='video'?'video':'img');el.style.objectFit=active.manifest.fit||'contain';
  if(item.kind==='video'){el.muted=true;el.autoplay=true;el.playsInline=true;el.loop=false;el.onended=next;el.onerror=()=>{message('Media unavailable · trying next item');timer=setTimeout(next,1500);};}
  const activate=()=>{screen.replaceChildren(el);chrome.setPlaying(true);if(oldURL)URL.revokeObjectURL(oldURL);timer=setTimeout(next,item.seconds*1000);};
  if(item.kind==='image'){el.onload=activate;el.onerror=()=>{URL.revokeObjectURL(url);message('Keeping last menu · unable to decode image');timer=setTimeout(next,3000);};}else{el.onloadeddata=()=>{activate();el.play().catch(()=>tapToPlay(el));};}el.src=url;
 }catch{message('Keeping last menu · cached item unavailable');timer=setTimeout(next,3000);}
}
function next(){if(!active)return;index=(index+1)%active.manifest.items.length;show();}
function tapToPlay(video){const b=document.createElement('button');b.className='tap-play';b.textContent='Tap to start playback';b.onclick=()=>video.play().then(()=>b.remove());document.body.append(b);}
async function cloudHeartbeat(){const r=await fetch(MENU_API+'/rest/v1/rpc/kream_menu_tv_heartbeat',{method:'POST',headers:{apikey:MENU_PUBLIC_KEY,'Content-Type':'application/json'},body:JSON.stringify({display_key:displayId,device_key:key,applied_key:active?.id||null}),signal:AbortSignal.timeout(10000)});if(r.status===401||r.status===403)throw Error('DEVICE_REVOKED');if(!r.ok)throw Error('NETWORK');const out=await r.json();if(out.revoked)throw Error('DEVICE_REVOKED');return out;}
async function cloudPublication(){const r=await fetch(MENU_PLAYER_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({display_id:displayId,device_key:key}),signal:AbortSignal.timeout(10000)});if(r.status===401||r.status===403)throw Error('DEVICE_REVOKED');if(!r.ok)throw Error('NETWORK');return r.json();}
async function poll(){
 if(polling||stopped)return;if(offlineTest||!navigator.onLine){message(active?`Offline · keeping v${active.version}`:'Offline · no downloaded menu yet');return;}
 polling=true;
 try{let publication;if(demo)publication=await ledger.playerPoll(displayId,key,active?.id);else{const heartbeat=await cloudHeartbeat();if(!heartbeat.publication_id||heartbeat.publication_id===active?.id){message(active?`Connected · v${active.version}`:'Connected · waiting for publication');if(!active)notice('Connected. Publish a menu from the admin page.');return;}publication=await cloudPublication();}
  if(!publication.id){if(!active)notice('Connected. Publish a menu from the admin page.');message('Connected · waiting for publication');return;}
  if(publication.id!==active?.id){message('Downloading new menu · keeping current screen');const media=publication.media||[];const prepared=await cache.install(displayId,publication,async item=>{const m=media.find(m=>m.id===item.mediaId);if(!m)throw Error('MEDIA_UNAVAILABLE');return demo?ledger.mediaURL(m):m.url;});if(stopped)return;active=prepared;index=0;await show();if(demo)await ledger.playerPoll(displayId,key,active.id);else await cloudHeartbeat();}
  message(`Connected · v${active.version}`);
 }catch(e){if(e.message==='DEVICE_REVOKED'){stopped=true;clearTimeout(timer);notice('This display connection was revoked. Open ops.kreamtoronto.com/tv and get a new connection code.');message('Connection revoked');const reconnect=document.createElement('button');reconnect.textContent='Get a new connection code';reconnect.onclick=()=>location.href='../../tv/?reconnect=1'+(demo?'&preview=1':'');controls.append(reconnect);}else message(active?`Unable to update · keeping v${active.version}`:'Unable to connect · retrying');}
 finally{polling=false;}
}
async function start(){
 if(!/^[DMRPT]\d{2,4}$/.test(displayId)||!key){notice('Open ops.kreamtoronto.com/tv to connect this screen.');message('Not paired');return;}
 if(demo){const tag=document.createElement('div');tag.className='preview-tag';tag.textContent='LOCAL TV TEST · NOT A STORE TV';document.body.append(tag);const b=document.createElement('button');b.textContent='Test offline';b.onclick=()=>{offlineTest=!offlineTest;b.textContent=offlineTest?'Reconnect':'Test offline';poll();};controls.append(b);}
 const fullscreen=document.createElement('button');fullscreen.textContent='Full screen';fullscreen.onclick=()=>{document.documentElement.requestFullscreen?.().catch(()=>message('Use the TV browser’s full-screen setting'));};controls.append(fullscreen);
 try{active=await cache.current(displayId);if(active)await show();}catch{/* Fresh device or unavailable cache. */}
 await poll();setInterval(poll,30000);addEventListener('online',poll);addEventListener('offline',()=>message(active?`Offline · keeping v${active.version}`:'Offline'));
 if(demo&&ledger.channel)ledger.channel.onmessage=()=>{if(!polling)poll();};
 addEventListener('pagehide',()=>{stopped=true;clearTimeout(timer);chrome.dispose();if(assetURL)URL.revokeObjectURL(assetURL);ledger.dispose();});
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>message('Playback ready · offline reload support unavailable'));
}
start();
