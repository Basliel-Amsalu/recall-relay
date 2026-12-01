import {processUpdate} from './processor.js';
import {flushOutbox} from './outbox.js';
const json = (data, status = 200, cors = false) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cors ? {'Access-Control-Allow-Origin': '*'} : {})}});
const ready = env => !!(env.DB && env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_WEBHOOK_SECRET && /^\d{1,16}$/.test(env.OWNER_CHAT_ID || ''));
function matchesSecret(given, expected) {
  if (!given || !expected || given.length !== expected.length) return false;
  let mismatch = 0; for (let i = 0; i < given.length; i++) mismatch |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return mismatch === 0;
}
async function readUpdate(request) {
  const reader = request.body?.getReader(); if (!reader) throw new Error('No body');
  let size = 0; const parts = [];
  while (true) {const {done, value} = await reader.read(); if (done) break; size += value.length; if (size > 64000) {await reader.cancel(); throw new Error('Body too large');} parts.push(value);}
  const bytes = new Uint8Array(size); let offset = 0; for (const p of parts) {bytes.set(p, offset); offset += p.length;}
  return JSON.parse(new TextDecoder().decode(bytes));
}
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/api/health' && request.method === 'GET') return json({service: 'Recall Relay', status: 'ok', botConfigured: ready(env), botUsername: ready(env) && /^[A-Za-z0-9_]{5,32}$/.test(env.BOT_USERNAME || '') ? env.BOT_USERNAME : null}, 200, true);
    if (path !== '/telegram' || request.method !== 'POST') return json({error: 'Not found'}, 404);
    if (!ready(env)) return json({error: 'Bot setup pending'}, 503);
    if (!matchesSecret(request.headers.get('X-Telegram-Bot-Api-Secret-Token'), env.TELEGRAM_WEBHOOK_SECRET)) return json({error: 'Unauthorized'}, 401);
    if (!request.headers.get('content-type')?.includes('application/json')) return json({error: 'JSON required'}, 415);
    let update;
    try {update = await readUpdate(request);} catch {return json({error: 'Invalid or oversized update'}, 400);}
    try {
      const result = await processUpdate(update, env.DB, env.OWNER_CHAT_ID);
      if (result.handled) await flushOutbox(env.DB, env, env.FETCH || fetch);
      return json({ok: true});
    } catch {return json({error: 'Temporary processing failure'}, 503);}
  },
  async scheduled(_event, env) {
    if (!ready(env)) return;
    await flushOutbox(env.DB, env);
    const now = Date.now();
    await env.DB.prepare("UPDATE outbox SET status='failed' WHERE status='pending' AND attempts>=5 AND lease_until<?").bind(now).run();
    await env.DB.prepare('DELETE FROM updates WHERE received_at<?').bind(now - 30 * 86400000).run();
    await env.DB.prepare("DELETE FROM outbox WHERE status!='pending' AND created_at<?").bind(now - 7 * 86400000).run();
  }
};
