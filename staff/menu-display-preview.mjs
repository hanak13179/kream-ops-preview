import {renderMenuDisplay} from './menu-display.mjs';
const allowed=['localhost','127.0.0.1','[::1]'];
if(!allowed.includes(location.hostname)){
 document.querySelector('#menuPreview').textContent='Development preview is available only on the local development server.';
}else{
 let lang=localStorage.getItem('kream-menu-preview-language')==='en'?'en':'ko';
 const profile={id:'local-preview-owner',active:true,role:'owner',display_name:'Preview owner',store_ids:['downtown','midland','richmond-hill','finch']};
 const draw=async()=>{document.documentElement.lang=lang;document.querySelector('#previewLanguage').textContent=lang==='ko'?'English':'한국어';await renderMenuDisplay(document.querySelector('#menuPreview'),{lang,profile,localDemo:true});};
 document.querySelector('#previewLanguage').onclick=()=>{lang=lang==='ko'?'en':'ko';localStorage.setItem('kream-menu-preview-language',lang);draw();};
 draw();
}
