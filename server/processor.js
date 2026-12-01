import {parseCommand, parseCallback, HELP} from './commands.js';
import {schedule, intervalLabel} from '../shared/scheduler.js';
const fresh = 'EXISTS (SELECT 1 FROM updates WHERE id=? AND processed=0)';
function message(text, owner, messageId) {return {chat_id: owner, text, ...(messageId ? {message_id: messageId} : {})};}
function questionPayload(card, owner) {
  return {...message(`YOUR NEXT CARD\n\n${card.question}\n\nThink it through, then reveal.\nID: ${card.id}`, owner), reply_markup: {inline_keyboard: [[{text: 'Reveal answer', callback_data: `r:${card.id}:${card.version}`}]]}};
}
export async function processUpdate(update, db, owner, now = Date.now()) {
  if (!Number.isSafeInteger(update?.update_id) || update.update_id < 0) return {handled: false};
  const callback = update.callback_query;
  const incoming = callback?.message || update.message;
  if (!incoming || incoming.chat?.type !== 'private' || String(incoming.chat.id) !== owner || String((callback?.from || incoming.from)?.id) !== owner) return {handled: false};
  if (callback && (typeof callback.id !== 'string' || callback.id.length > 150 || !Number.isSafeInteger(incoming.message_id))) return {handled: false};
  const updateId = update.update_id;
  const command = callback ? parseCallback(callback.data) : parseCommand(incoming.text);
  const mutations = [];
  let payload = message(HELP, owner), method = callback ? 'editMessageText' : 'sendMessage';
  let conditional = null;
  const card = command.id ? await db.prepare('SELECT * FROM cards WHERE id=? AND owner_id=?').bind(command.id, owner).first() : null;
  if (command.name === 'error') payload = message(command.message, owner);
  if (command.name === 'add') {
    const id = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
    mutations.push(db.prepare(`INSERT INTO cards(id,owner_id,question,answer,due_at,last_update_id,created_at)
      SELECT ?,?,?,?,?,?,? WHERE ${fresh} AND (SELECT count(*) FROM cards WHERE owner_id=?)<100`)
      .bind(id, owner, command.question, command.answer, now, updateId, now, updateId, owner));
    payload = message(`Saved!\n\n${command.question}\n\nSend /study to review it.\nID: ${id}`, owner);
    conditional = {id, good: payload, bad: message('This demo stores up to 100 cards, including archived ones. Export/copy important content before changing deployments.', owner)};
  }
  if (command.name === 'study') {
    const due = await db.prepare('SELECT * FROM cards WHERE owner_id=? AND archived=0 AND due_at<=? ORDER BY due_at,id LIMIT 1').bind(owner, now).first();
    if (due) payload = questionPayload(due, owner);
    else {
      const next = await db.prepare('SELECT min(due_at) AS next_due FROM cards WHERE owner_id=? AND archived=0').bind(owner).first();
      payload = message(next?.next_due ? `You're caught up.\n\nNext review: ${new Date(next.next_due).toISOString().replace('T', ' ').slice(0, 16)} UTC.\nUse /add to grow your deck.` : 'Your deck is empty.\n\nTry /add What is a queue? | A first-in, first-out collection.', owner);
    }
  }
  if (command.name === 'cards') {
    const {results} = await db.prepare('SELECT id,question,archived FROM cards WHERE owner_id=? ORDER BY created_at DESC,id LIMIT 20').bind(owner).all();
    payload = message(results.length ? 'YOUR LATEST CARDS (up to 20)\n\n' + results.map(c => `${c.archived ? '[archived]' : '[active]'} ${c.question.slice(0, 60)}\n${c.id}`).join('\n\n') + '\n\n/archive ID · /restore ID\nOlder due cards are still available through /study.' : 'No cards yet. Send /add Question | Answer to begin.', owner);
  }
  if (command.name === 'stats') {
    const row = await db.prepare('SELECT count(*) AS total,sum(CASE WHEN archived=0 THEN 1 ELSE 0 END) AS active,sum(CASE WHEN archived=0 AND due_at<=? THEN 1 ELSE 0 END) AS due,sum(review_count) AS reviews FROM cards WHERE owner_id=?').bind(now, owner).first();
    payload = message(`YOUR RELAY\n\n${row.total} cards saved\n${row.active || 0} active\n${row.due || 0} due now\n${row.reviews || 0} reviews recorded\n\nA short, regular practice is enough to start.`, owner);
  }
  if (['archive', 'restore', 'reveal', 'grade'].includes(command.name)) {
    if (!card || (callback && (card.archived || card.version !== command.version))) payload = message('That card or button is no longer current. Send /study for a fresh card, or /cards to see your deck.', owner);
    else if (command.name === 'reveal') {
      payload = {...message(`${card.question}\n\n${card.answer}\n\nHow did that feel?`, owner), reply_markup: {inline_keyboard: [[...['again', 'good', 'easy'].map(grade => ({text: `${grade[0].toUpperCase() + grade.slice(1)} · ${intervalLabel(schedule(card, grade, now).interval_minutes)}`, callback_data: `g:${grade}:${card.id}:${card.version}`}))]]}};
    } else {
      if (command.name === 'grade') {
        const next = schedule(card, command.grade, now);
        mutations.push(db.prepare(`UPDATE cards SET due_at=?,interval_minutes=?,reps=?,lapses=?,review_count=review_count+1,version=version+1,last_update_id=? WHERE id=? AND owner_id=? AND archived=0 AND version=? AND ${fresh}`)
          .bind(next.due_at, next.interval_minutes, next.reps, next.lapses, updateId, card.id, owner, card.version, updateId));
        payload = message(`Review recorded.\n\n${card.question}\n\nNext review in ${intervalLabel(next.interval_minutes)}.\nSend /study for the next due card.`, owner);
      } else {
        mutations.push(db.prepare(`UPDATE cards SET archived=?,version=version+1,last_update_id=? WHERE id=? AND owner_id=? AND version=? AND ${fresh}`).bind(command.name === 'archive' ? 1 : 0, updateId, card.id, owner, card.version, updateId));
        payload = message(command.name === 'archive' ? `Card archived. Restore it with /restore ${card.id}` : 'Card restored. Send /study when it is due.', owner);
      }
      conditional = {id: card.id, good: payload, bad: message('This card changed while you were reviewing. Nothing was graded twice. Send /study for a fresh card.', owner)};
    }
  }
  // Only an authenticated callback with a real private-chat message may edit that message.
  if (callback) {
    payload.message_id = incoming.message_id;
    if (conditional) {conditional.good.message_id = incoming.message_id; conditional.bad.message_id = incoming.message_id;}
  }
  const statements = [db.prepare('INSERT OR IGNORE INTO updates(id,received_at) VALUES (?,?)').bind(updateId, now), ...mutations];
  if (callback) statements.push(db.prepare(`INSERT OR IGNORE INTO outbox(id,owner_id,method,payload,created_at) SELECT ?,?,?,?,? WHERE ${fresh}`).bind(`${updateId}:ack`, owner, 'answerCallbackQuery', JSON.stringify({callback_query_id: callback.id}), now, updateId));
  if (conditional) statements.push(db.prepare(`INSERT OR IGNORE INTO outbox(id,owner_id,method,payload,created_at)
    SELECT ?,?,?,CASE WHEN EXISTS(SELECT 1 FROM cards WHERE id=? AND owner_id=? AND last_update_id=?) THEN ? ELSE ? END,? WHERE ${fresh}`)
    .bind(`${updateId}:reply`, owner, method, conditional.id, owner, updateId, JSON.stringify(conditional.good), JSON.stringify(conditional.bad), now, updateId));
  else statements.push(db.prepare(`INSERT OR IGNORE INTO outbox(id,owner_id,method,payload,created_at) SELECT ?,?,?,?,? WHERE ${fresh}`).bind(`${updateId}:reply`, owner, method, JSON.stringify(payload), now, updateId));
  statements.push(db.prepare('UPDATE updates SET processed=1 WHERE id=?').bind(updateId));
  const result = await db.batch(statements);
  return {handled: true, duplicate: result[0].meta.changes === 0};
}
