export async function flushOutbox(db, env, fetcher = fetch, now = Date.now()) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.OWNER_CHAT_ID) return {sent: 0};
  const {results} = await db.prepare("SELECT * FROM outbox WHERE owner_id=? AND status='pending' AND next_at<=? AND lease_until<=? AND attempts<5 ORDER BY created_at,id LIMIT 6").bind(env.OWNER_CHAT_ID, now, now).all();
  let sent = 0;
  for (const job of results) {
    const claimed = await db.prepare("UPDATE outbox SET lease_until=?,attempts=attempts+1 WHERE id=? AND status='pending' AND lease_until<=? AND attempts<5").bind(now + 30000, job.id, now).run();
    if (!claimed.meta.changes) continue;
    let ok = false, permanent = false, retryAfter = 0;
    try {
      const payload = JSON.parse(job.payload);
      if (!['sendMessage', 'editMessageText', 'answerCallbackQuery'].includes(job.method) || (job.method !== 'answerCallbackQuery' && String(payload.chat_id) !== env.OWNER_CHAT_ID)) throw new Error('Blocked destination.');
      const response = await fetcher(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${job.method}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000)});
      const data = await response.json();
      ok = response.ok && data.ok === true;
      // Telegram rejects unchanged edit text although the desired state is already present.
      if (job.method === 'editMessageText' && data.error_code === 400 && String(data.description).includes('message is not modified')) ok = true;
      permanent = response.status >= 400 && response.status < 500 && response.status !== 429;
      retryAfter = Math.min(3600, Math.max(0, Number(data.parameters?.retry_after) || 0));
    } catch { /* Never log credential-bearing URLs, user payloads, or provider bodies. */ }
    if (ok) {await db.prepare("UPDATE outbox SET status='sent',lease_until=0 WHERE id=?").bind(job.id).run(); sent++;}
    else await db.prepare('UPDATE outbox SET status=?,next_at=?,lease_until=0 WHERE id=?').bind(permanent || job.attempts >= 4 ? 'failed' : 'pending', now + Math.max(retryAfter * 1000, 30000 * 2 ** job.attempts), job.id).run();
  }
  return {sent};
}
