import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/worker.js';
import {processUpdate} from '../server/processor.js';
import {flushOutbox} from '../server/outbox.js';
import {createDatabase} from '../scripts/sqlite-adapter.mjs';
const owner = '123456789';
const message = (id, text, chat = owner) => ({update_id: id, message: {message_id: id, text, from: {id: Number(chat)}, chat: {id: Number(chat), type: 'private'}}});
const callback = (id, data, chat = owner) => ({update_id: id, callback_query: {id: `callback-${id}`, data, from: {id: Number(chat)}, message: {message_id: 90, chat: {id: Number(chat), type: 'private'}}}});
function harness(t, fetcher) {
  const db = createDatabase(); t.after(() => db.close()); const calls = [];
  const env = {DB: db, TELEGRAM_BOT_TOKEN: 'fake-test-token', TELEGRAM_WEBHOOK_SECRET: 'test-secret', OWNER_CHAT_ID: owner, FETCH: fetcher || (async (url, options) => {calls.push({method: url.split('/').pop(), payload: JSON.parse(options.body)}); return Response.json({ok: true, result: {message_id: 90}});})};
  const send = async (update, secret = 'test-secret') => worker.fetch(new Request('https://relay.test/telegram', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret}, body: JSON.stringify(update)}), env);
  return {db, env, calls, send};
}
test('bad secrets, foreign chats and group events never write cards or send replies', async t => {
  const h = harness(t);
  assert.equal((await h.send(message(1, '/add Q | A'), 'wrong')).status, 401);
  assert.equal((await h.send(message(2, '/add Q | A', '999999999'))).status, 200);
  const group = message(3, '/help'); group.message.chat.type = 'group'; await h.send(group);
  assert.equal(h.calls.length, 0); assert.equal((await h.db.prepare('SELECT count(*) AS n FROM updates').first()).n, 0);
});
test('duplicate message updates insert one card and one reply', async t => {
  const h = harness(t); const update = message(1, '/add What is a queue? | First in, first out.');
  await h.send(update); await h.send(update);
  assert.equal((await h.db.prepare('SELECT count(*) AS n FROM cards').first()).n, 1);
  assert.equal(h.calls.length, 1); assert.equal(h.calls[0].payload.chat_id, owner);
});
test('study, reveal and grade persist history; repeated and stale buttons cannot grade twice', async t => {
  const h = harness(t); await h.send(message(1, '/add What is a queue? | First in, first out.')); await h.send(message(2, '/study'));
  const reveal = h.calls.at(-1).payload.reply_markup.inline_keyboard[0][0].callback_data;
  assert.ok(Buffer.byteLength(reveal) <= 64); await h.send(callback(3, reveal));
  const good = h.calls.at(-1).payload.reply_markup.inline_keyboard[0][1].callback_data;
  assert.ok(Buffer.byteLength(good) <= 64); await h.send(callback(4, good)); await h.send(callback(4, good)); await h.send(callback(5, good));
  const card = await h.db.prepare('SELECT * FROM cards').first(); assert.equal(card.review_count, 1); assert.equal(card.version, 2); assert.equal(card.interval_minutes, 1440);
  assert.match(h.calls.at(-1).payload.text, /no longer current/);
});
test('concurrent grade plans have one winner and a truthful stale response', async t => {
  const h = harness(t); await processUpdate(message(1, '/add Q | A'), h.db, owner, 1000);
  const card = await h.db.prepare('SELECT * FROM cards').first();
  await Promise.all([processUpdate(callback(2, `g:good:${card.id}:1`), h.db, owner, 1000), processUpdate(callback(3, `g:easy:${card.id}:1`), h.db, owner, 1000)]);
  assert.equal((await h.db.prepare('SELECT review_count FROM cards').first()).review_count, 1);
  const rows = (await h.db.prepare("SELECT payload FROM outbox WHERE id IN ('2:reply','3:reply')").all()).results;
  assert.equal(rows.filter(row => JSON.parse(row.payload).text.includes('Review recorded.')).length, 1);
});
test('archive, restore and due filtering preserve cards without permanent deletion', async t => {
  const h = harness(t); await h.send(message(1, '/add Q | A')); const card = await h.db.prepare('SELECT * FROM cards').first();
  await h.send(message(2, `/archive ${card.id}`)); await h.send(message(3, '/study')); assert.match(h.calls.at(-1).payload.text, /deck is empty/);
  await h.send(message(4, `/restore ${card.id}`)); await h.send(message(5, '/study')); assert.match(h.calls.at(-1).payload.text, /YOUR NEXT CARD/);
  await h.send(message(6, '/stats')); assert.match(h.calls.at(-1).payload.text, /1 cards saved/);
});
test('invalid adds and storage cap never create partial or excess cards', async t => {
  const h = harness(t); await processUpdate(message(1, '/add bad'), h.db, owner, 1000);
  assert.equal((await h.db.prepare('SELECT count(*) AS n FROM cards').first()).n, 0);
  for (let i = 2; i <= 102; i++) await processUpdate(message(i, '/add Q | A'), h.db, owner, 1000);
  assert.equal((await h.db.prepare('SELECT count(*) AS n FROM cards').first()).n, 100);
  assert.match(JSON.parse((await h.db.prepare("SELECT payload FROM outbox WHERE id='102:reply'").first()).payload).text, /100 cards/);
});
test('a transient provider failure queues a bounded retry instead of losing the reply', async t => {
  const h = harness(t); await processUpdate(message(1, '/help'), h.db, owner, 1000);
  await flushOutbox(h.db, h.env, async () => Response.json({ok: false}, {status: 503}), 1000);
  const pending = await h.db.prepare('SELECT * FROM outbox').first(); assert.equal(pending.status, 'pending'); assert.equal(pending.attempts, 1); assert.ok(pending.next_at > 1000);
  const result = await flushOutbox(h.db, h.env, h.env.FETCH, pending.next_at); assert.equal(result.sent, 1); assert.equal((await h.db.prepare('SELECT status FROM outbox').first()).status, 'sent');
});
test('outbox leases prevent overlapping delivery and enforce the owner destination', async t => {
  const h = harness(t); await processUpdate(message(1, '/help'), h.db, owner, 1000);
  let sends = 0; const fetcher = async () => {sends++; await Promise.resolve(); return Response.json({ok: true});};
  await Promise.all([flushOutbox(h.db, h.env, fetcher, 1000), flushOutbox(h.db, h.env, fetcher, 1000)]); assert.equal(sends, 1);
  await processUpdate(message(2, '/help'), h.db, owner, 1000);
  await h.db.prepare("UPDATE outbox SET payload=? WHERE id='2:reply'").bind(JSON.stringify({chat_id: 'someone-else', text: 'blocked'})).run();
  await flushOutbox(h.db, h.env, fetcher, 1000); assert.equal(sends, 1);
});
test('health exposes no credentials or private chat identifiers', async t => {
  const h = harness(t); const r = await worker.fetch(new Request('https://relay.test/api/health'), h.env); const body = await r.text();
  assert.equal(r.headers.get('access-control-allow-origin'), '*'); assert.ok(body.includes('botConfigured')); assert.equal(body.includes(owner), false); assert.equal(body.includes(h.env.TELEGRAM_BOT_TOKEN), false);
});
