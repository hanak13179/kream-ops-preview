export class AtomicMenuCache{
 constructor(ledger,storage=globalThis.caches){this.ledger=ledger;this.storage=storage;this.displayId=null;}
 key(item){return new URL(`./cached/${encodeURIComponent(item.mediaId)}/${encodeURIComponent(item.hash)}`,import.meta.url).href;}
 name(id){return `kream-menu-assets-v2-${id}`;}
 async current(id){this.displayId=id;const state=await this.ledger.readPlayerState(id);if(!state)return null;const cache=await this.storage.open(this.name(id));for(const item of state.manifest.items)if(!await cache.match(this.key(item)))return null;return state;}
 async install(id,publication,resolveAsset,fetcher=fetch){
  if(!publication?.id||!publication.manifest?.items?.length)throw Error('EMPTY_MANIFEST');
  this.displayId=id;const cache=await this.storage.open(this.name(id)),added=[];
  // The active pointer changes only after every file is downloaded and verified.
  try{
   for(const item of publication.manifest.items){
    if(await cache.match(this.key(item)))continue;
    const url=await resolveAsset(item),controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);let response;
    try{response=await fetcher(url,{cache:'no-store',signal:controller.signal});if(!response.ok)throw Error('ASSET_DOWNLOAD_FAILED');const blob=await response.blob();if(!blob.size)throw Error('EMPTY_ASSET');
     if(/^[a-f0-9]{64}$/.test(item.hash)){const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');if(digest!==item.hash)throw Error('ASSET_HASH_MISMATCH');}
     await cache.put(this.key(item),new Response(blob,{headers:{'Content-Type':item.mime||blob.type}}));added.push(this.key(item));
    }finally{clearTimeout(timeout);}
   }
   const active={id:publication.id,version:publication.version,manifest:structuredClone(publication.manifest),displayId:id,installedAt:new Date().toISOString()};
   await this.ledger.savePlayerState(id,active);
   const keep=new Set(active.manifest.items.map(i=>this.key(i)));
   // Cleanup is best effort after commit; an unrelated TV has a separate cache.
   try{for(const request of await cache.keys())if(!keep.has(request.url))await cache.delete(request);}catch{}
   return active;
  }catch(e){for(const key of added)try{await cache.delete(key);}catch{}throw e;}
 }
 async asset(item){const cache=await this.storage.open(this.name(this.displayId)),response=await cache.match(this.key(item));if(!response)throw Error('CACHED_ASSET_MISSING');return URL.createObjectURL(await response.blob());}
}
