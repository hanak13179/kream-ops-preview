import {readAllRows} from './read-rows.mjs';
const sessions=new WeakMap(),active=new Set();
export function receivingSourceStores({profile,stores=[],store}){
 const all=stores.map(s=>s.id);
 return [...new Set(profile?.role==='owner'||profile?.general_manager?all:profile?.store_ids?.length?profile.store_ids:store?[store]:[])].sort();
}
export function receivingSourceKey(orders=[],stores=[]){const allowed=new Set(stores);return JSON.stringify(orders.filter(o=>allowed.has(o.store_id)&&o.dispatch_finalized_at&&!['cancelled','received'].includes(o.status)).map(o=>[o.id,o.store_id,o.status,o.delivery_date,o.dispatch_finalized_at,Number(o.order_revision||0),o.amended_at||null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));}
export function stopReceivingSources(){for(const s of active)s.stop();}
// Watch the collection, including orders that were not in the selected receipt.
// Realtime is a signal; a scoped, paginated database read remains authoritative.
export function watchReceivingSources(host,{db,stores=[],initial=[],onChange,onStatus,pollMs=10000}){
 if(!db?.channel||!db?.from||!stores.length)return null;
 const scope=[...new Set(stores)].sort().join(','),prior=sessions.get(host);
 if(prior&&!prior.stopped&&prior.scope===scope){prior.onChange=onChange;prior.onStatus=onStatus;return prior;}prior?.stop();
 const allowed=new Set(stores),s={scope,stopped:false,onChange,onStatus},doc=host.ownerDocument||globalThis.document;let last=receivingSourceKey(initial,stores),loading=false,again=false,timer,poll,channel,waiters=[];
 sessions.set(host,s);active.add(s);
 s.refresh=async()=>{if(s.stopped||host.isConnected===false){s.stop();return;}if(loading){again=true;return new Promise(resolve=>waiters.push(resolve));}loading=true;try{const rows=await readAllRows(()=>db.from('kream_orders').select('id,store_id,status,delivery_date,dispatch_finalized_at,order_revision,amended_at').in('store_id',stores).not('dispatch_finalized_at','is',null).neq('status','cancelled').neq('status','received').order('id'));if(s.stopped)return;const next=receivingSourceKey(rows,stores);if(next!==last){last=next;s.onChange?.();}s.onStatus?.(s.connected?'live':'polling');}catch{if(!s.stopped)s.onStatus?.('offline');}finally{loading=false;if(again){again=false;await s.refresh();}for(const resolve of waiters.splice(0))resolve();}};
 const signal=p=>{if(!allowed.has(p?.new?.store_id)&&!allowed.has(p?.old?.store_id))return;clearTimeout(timer);timer=setTimeout(()=>void s.refresh(),60);};
 channel=db.channel('receiving-sources-'+Math.random().toString(36).slice(2)).on('postgres_changes',{event:'*',schema:'public',table:'kream_orders'},signal).subscribe(status=>{s.connected=status==='SUBSCRIBED';s.onStatus?.(s.connected?'live':'connecting');if(s.connected)void s.refresh();});
 const visible=()=>{if(!doc?.hidden)void s.refresh();};doc?.addEventListener?.('visibilitychange',visible);globalThis.addEventListener?.('online',visible);
 poll=setInterval(()=>{if(host.isConnected===false)s.stop();else if(!doc?.hidden)void s.refresh();},pollMs);
 s.stop=()=>{if(s.stopped)return;s.stopped=true;for(const resolve of waiters.splice(0))resolve();active.delete(s);clearTimeout(timer);clearInterval(poll);doc?.removeEventListener?.('visibilitychange',visible);globalThis.removeEventListener?.('online',visible);void db.removeChannel(channel);};
 void s.refresh();return s;
}
