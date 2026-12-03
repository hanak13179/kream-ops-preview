export const PAIR_TTL_MS=10*60*1000;
export const PAIR_ALPHABET='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const TV_SHORT_URL='https://ops.kreamtoronto.com/tv';
export function normalizePairCode(value){return String(value||'').toUpperCase().replace(/[\s-]/g,'');}
export function validPairCode(value){return /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(normalizePairCode(value));}
export function formatPairCode(value){const code=normalizePairCode(value);return code.slice(0,4)+' '+code.slice(4);}
export function randomSecret(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');}
export function newPairCode(){return Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>PAIR_ALPHABET[b%32]).join('');}
export function remainingPairSeconds(expires,now=Date.now()){return Math.max(0,Math.ceil((Date.parse(expires)-now)/1000));}
