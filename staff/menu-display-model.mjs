export const MENU_STORES=[
 {id:'downtown',name:'Downtown',prefix:'D',count:3,inches:null,sizeKo:'50인치 이하 예정',sizeEn:'Up to 50 in · planned'},
 {id:'midland',name:'Midland',prefix:'M',count:3,inches:55},
 {id:'richmond-hill',name:'Richmond Hill',prefix:'R',count:3,inches:32},
 {id:'finch',name:'Pantry',prefix:'P',count:2,inches:85},
];
export const MENU_FOLDERS=[['common','Common'],['downtown','Downtown'],['midland','Midland'],['richmond-hill','Richmond Hill'],['finch','Pantry'],['seasonal','Seasonal'],['promotions','Promotions']];
export const MEDIA_TYPES=new Set(['image/jpeg','image/png','image/webp','video/mp4','video/webm']);
export const MAX_MEDIA_BYTES=50*1024*1024;
export const clone=value=>structuredClone(value);
export const uid=()=>crypto.randomUUID();
export function canManageMenu(profile,storeId){
 if(!profile?.active||profile.access_blocked)return false;
 if(profile.role==='owner')return true;
 if(storeId==='home-test'||storeId==null)return false;
 if(!MENU_STORES.some(s=>s.id===storeId))return false;
 const assigned=profile.store_ids?.includes(storeId)===true;
 if(storeId==='midland')return profile.role==='midland_owner'&&assigned;
 if(profile.role==='midland_owner')return false;
 const staff=['manager','general_manager','manager_factory','manager_factory_staff'].includes(profile.role)||profile.store_manager===true;
 return staff&&(assigned||profile.general_manager===true||profile.role==='general_manager');
}
export function canConnectMenu(profile,storeId){
 if(!profile?.active||profile.access_blocked)return false;
 if(profile.role==='owner')return true;
 if(!MENU_STORES.some(s=>s.id===storeId))return false;
 if(profile.role==='midland_owner'&&storeId!=='midland')return false;
 const staff=['employee','manager','general_manager','factory','employee_factory','employee_factory_manager','manager_factory','manager_factory_staff','midland_owner'].includes(profile.role);
 return staff&&(profile.store_ids?.includes(storeId)===true||profile.general_manager===true||profile.role==='general_manager');
}
export function canAccessMenu(profile){return MENU_STORES.some(s=>canConnectMenu(profile,s.id));}
export function hasMenuManagement(profile){return MENU_STORES.some(s=>canManageMenu(profile,s.id));}
export function connectionDisplays(state,profile){return (state.connections||state.displays).filter(d=>!d.archived&&canConnectMenu(profile,d.store_id));}
export function canWriteFolder(profile,folder){return MENU_STORES.some(s=>s.id===folder)?canManageMenu(profile,folder):profile?.active&&!profile.access_blocked&&profile.role==='owner';}
export function canReadMedia(profile,media){return ['common','seasonal','promotions'].includes(media.folder)?MENU_STORES.some(s=>canManageMenu(profile,s.id)):canManageMenu(profile,media.folder);}
export function initialMenuState(){
 const media=[
  {id:'demo-drinks',title:'Drinks · layout example',folder:'common',kind:'image',mime:'image/svg+xml',width:3840,height:2160,bytes:0,hash:'sample-drinks-v1',sample:true,url:'assets/menu-display/drinks.svg'},
  {id:'demo-desserts',title:'Desserts · layout example',folder:'common',kind:'image',mime:'image/svg+xml',width:3840,height:2160,bytes:0,hash:'sample-desserts-v1',sample:true,url:'assets/menu-display/desserts.svg'},
  {id:'demo-seasonal',title:'Seasonal · portrait example',folder:'seasonal',kind:'image',mime:'image/svg+xml',width:2160,height:3840,bytes:0,hash:'sample-seasonal-v1',sample:true,url:'assets/menu-display/seasonal.svg'},
 ];
 const playlists=[{id:'demo-common',store_id:null,title:'Common menu · example',revision:1,items:[{mediaId:'demo-drinks',seconds:10}],updatedAt:new Date().toISOString()},{id:'demo-pantry',store_id:'finch',title:'Pantry slideshow · example',revision:1,items:[{mediaId:'demo-drinks',seconds:8},{mediaId:'demo-desserts',seconds:8}],updatedAt:new Date().toISOString()}];
 return {schema:1,revision:1,displays:MENU_STORES.flatMap(s=>Array.from({length:s.count},(_,i)=>({id:s.prefix+String(i+1).padStart(2,'0'),store_id:s.id,alias:`${s.name} TV ${i+1}`,inches:s.inches,sizeKo:s.sizeKo,sizeEn:s.sizeEn,orientation:'landscape',ratio:'16:9',fit:'contain',playlist_id:s.id==='finch'?'demo-pantry':'demo-common',published_id:null,revision:1,archived:false,lastSeen:null,lastApplied:null,deviceHash:null}))),media,playlists,publications:[],schedules:[],audit:[],settings:{timezone:'America/Toronto',pollSeconds:30}};
}
export function activeDisplays(state,profile){return state.displays.filter(d=>!d.archived&&canManageMenu(profile,d.store_id));}
export function nextDisplayId(state,storeId){const s=MENU_STORES.find(s=>s.id===storeId);if(!s)throw Error('INVALID_STORE');const max=Math.max(0,...state.displays.filter(d=>d.store_id===storeId).map(d=>Number(d.id.slice(1))||0));return s.prefix+String(max+1).padStart(2,'0');}
export function validateMedia(file){if(!MEDIA_TYPES.has(file.type))throw Error('UNSUPPORTED_MEDIA');if(!file.size||file.size>MAX_MEDIA_BYTES)throw Error('MEDIA_SIZE');}
export function validatePlaylist(playlist,state,profile){
 if(!playlist.title?.trim()||playlist.title.length>100||!Array.isArray(playlist.items)||!playlist.items.length||playlist.items.length>100)throw Error('INVALID_PLAYLIST');
 if(playlist.store_id? !canManageMenu(profile,playlist.store_id):profile.role!=='owner')throw Error('MENU_ACCESS_DENIED');
 for(const item of playlist.items){const m=state.media.find(m=>m.id===item.mediaId&&!m.archived);if(!m||!canReadMedia(profile,m))throw Error('MEDIA_UNAVAILABLE');if(!Number.isInteger(Number(item.seconds))||item.seconds<1||item.seconds>3600)throw Error('INVALID_DURATION');}
}
export function manifestFor(state,display,playlistId,profile){
 if(!canManageMenu(profile,display.store_id))throw Error('MENU_ACCESS_DENIED');
 const p=state.playlists.find(p=>p.id===(playlistId||display.playlist_id));if(!p)throw Error('PLAYLIST_REQUIRED');
 if(p.store_id&&p.store_id!==display.store_id)throw Error('PLAYLIST_STORE_MISMATCH');
 if(p.items.some(i=>{const m=state.media.find(m=>m.id===i.mediaId);return m&&!['common','seasonal','promotions',display.store_id].includes(m.folder)}))throw Error('MEDIA_STORE_MISMATCH');
 // Managers can publish a shared playlist, but cannot edit its shared definition.
 const author=p.store_id===null?{...profile,role:'owner'}:profile;
 validatePlaylist(p,state,author);
 return {schema:1,playlistId:p.id,title:p.title,orientation:display.orientation,ratio:display.ratio,fit:display.fit,items:p.items.map(i=>{const m=state.media.find(m=>m.id===i.mediaId);return {mediaId:m.id,hash:m.hash,kind:m.kind,mime:m.mime,width:m.width,height:m.height,seconds:Number(i.seconds),productLink:null};})};
}
export function publishMenu(state,ids,profile,{playlistId=null,restoreId=null,scheduled=null}={}){
 const targets=[...new Set(ids)].map(id=>state.displays.find(d=>d.id===id&&!d.archived));
 if(!targets.length||targets.some(d=>!d||!canManageMenu(profile,d.store_id)))throw Error('MENU_ACCESS_DENIED');
 const plans=targets.map(d=>{
  if(restoreId){const old=state.publications.find(p=>p.id===restoreId&&p.displayId===d.id);if(!old)throw Error('VERSION_NOT_FOUND');return clone(old.manifest);}
  return manifestFor(state,d,playlistId,profile);
 });
 const now=new Date().toISOString(),publications=targets.map((d,i)=>({id:uid(),displayId:d.id,version:1+Math.max(0,...state.publications.filter(p=>p.displayId===d.id).map(p=>p.version)),manifest:plans[i],createdAt:now,actor:profile.display_name||profile.role,restoredFrom:restoreId,scheduled}));
 publications.forEach((p,i)=>{state.publications.push(p);targets[i].published_id=p.id;targets[i].revision++;});
 state.audit.push({id:uid(),action:restoreId?'restore':'publish',displayIds:targets.map(d=>d.id),actor:profile.display_name||profile.role,at:now});
 return publications;
}
export function connectionState(display,now=Date.now()){if(!display.lastSeen)return 'unpaired';return now-Date.parse(display.lastSeen)<90000?'online':'offline';}
export function formatToronto(iso,lang='ko'){return new Intl.DateTimeFormat(lang==='en'?'en-CA':'ko-KR',{timeZone:'America/Toronto',dateStyle:'medium',timeStyle:'short'}).format(new Date(iso));}
export function torontoLocalToInstant(value,occurrence='reject'){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('INVALID_SCHEDULE_TIME');
 const matches=[4,5].map(hours=>new Date(Date.parse(value+'Z')+hours*3600000)).filter(d=>{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d).map(p=>[p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`===value;
 });
 if(!matches.length)throw Error('NONEXISTENT_TORONTO_TIME');
 if(matches.length>1&&occurrence==='reject')throw Error('AMBIGUOUS_TORONTO_TIME');
 return matches[occurrence==='later'?matches.length-1:0].toISOString();
}
export function dueSchedules(state,now=Date.now()){
 const due=state.schedules.filter(s=>s.status==='scheduled'&&Date.parse(s.at)<=now).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.id.localeCompare(b.id));
 for(const s of due){
  const targets=s.targets.map(id=>state.displays.find(d=>d.id===id&&!d.archived));
  if(targets.some(d=>!d)){s.status='failed';s.error='DISPLAY_UNAVAILABLE';continue;}
  for(const d of targets){const p={id:uid(),displayId:d.id,version:1+Math.max(0,...state.publications.filter(p=>p.displayId===d.id).map(p=>p.version)),manifest:clone(s.manifests[d.id]),createdAt:new Date(now).toISOString(),actor:s.actor,scheduled:s.id};state.publications.push(p);d.published_id=p.id;d.revision++;}
  s.status='published';s.publishedAt=new Date(now).toISOString();
  state.audit.push({id:uid(),action:'scheduled-publish',displayIds:s.targets,actor:s.actor,at:s.publishedAt});
 }
 return due;
}
