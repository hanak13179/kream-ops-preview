// Device-authenticated menu download endpoint.
// Heartbeats use the device-key-authenticated database RPC. This function runs
// only for menu downloads, reducing 30-second Edge Function invocation costs.
import { createClient } from 'npm:@supabase/supabase-js@2.78.0';

const cors = {
  'Access-Control-Allow-Origin': 'https://ops.kreamtoronto.com',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
  'Referrer-Policy': 'no-referrer',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return reply({ error: 'METHOD_NOT_ALLOWED' }, 405);
  if (Number(request.headers.get('content-length') || 0) > 4096) return reply({ error: 'INVALID_REQUEST' }, 400);
  let input;
  try {
    const text = await request.text();
    if (text.length > 4096) return reply({ error: 'INVALID_REQUEST' }, 400);
    input = JSON.parse(text);
  } catch { return reply({ error: 'INVALID_REQUEST' }, 400); }
  if (!/^[DMRPT]\d{2,4}$/.test(input?.display_id || '') || !/^[a-f0-9]{64}$/.test(input?.device_key || '')) return reply({ error: 'DEVICE_REVOKED' }, 401);
  const url = Deno.env.get('SUPABASE_URL'), serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return reply({ error: 'SERVICE_UNAVAILABLE' }, 503);
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // No anonymous/direct media access: authenticate the TV before signing any file.
  const { data, error } = await db.rpc('kream_menu_tv_snapshot', { display_key: input.display_id, device_key: input.device_key });
  if (error) return reply({ error: error.code === '42501' ? 'DEVICE_REVOKED' : 'SERVICE_UNAVAILABLE' }, error.code === '42501' ? 401 : 503);
  if (!data?.id) return reply(data || { id: null });
  const media = [];
  for (const file of data.media || []) {
    if (!/^[a-z-]+\/[a-f0-9-]+\.(jpg|png|webp|mp4|webm)$/.test(file.path)) return reply({ error: 'INVALID_MEDIA' }, 503);
    const { data: signed, error: signError } = await db.storage.from('kream-menu-media').createSignedUrl(file.path, 86400);
    if (signError || !signed?.signedUrl) return reply({ error: 'MEDIA_UNAVAILABLE' }, 503);
    media.push({ id: file.id, mime: file.mime, hash: file.hash, url: signed.signedUrl });
  }
  // Device keys, service credentials and storage paths never appear in output/logs.
  return reply({ id: data.id, displayId: data.displayId, version: data.version, manifest: data.manifest, media });
});
