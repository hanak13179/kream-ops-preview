const SHELL='kream-menu-player-shell-v3';
const FILES=['./','./index.html','./player.mjs?v=20261203-clean-tv','./player-chrome.mjs','./player-cache.mjs','./player-config.mjs','../menu-display-store.mjs','../menu-display-model.mjs','../menu-pairing.mjs'];
self.addEventListener('install',event=>event.waitUntil(caches.open(SHELL).then(cache=>cache.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 // Do not cache auth requests, private connection URLs, or API responses.
 if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
 if(event.request.mode==='navigate')event.respondWith(fetch(event.request).catch(()=>caches.match(new URL('./index.html',self.registration.scope).href)));
 else if(FILES.some(file=>url.pathname===new URL(file,self.registration.scope).pathname))event.respondWith(fetch(event.request).catch(()=>caches.match(event.request)));
});
