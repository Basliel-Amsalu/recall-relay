import {schedule, intervalLabel, dueCards} from './shared/scheduler.js';
import {loadDeck, saveDeck, starterDeck, validateDeck} from './storage.js';
const $ = id => document.getElementById(id);
const loaded = loadDeck();
let cards = loaded.cards, storageLocked = !!loaded.error, currentId = null, revealed = false, archivedView = false;
const el = (tag, className, text) => {const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node;};
function announce(message, error = false) {const target = $(error ? 'error' : 'status'); target.textContent = message; target.hidden = !message; if (!error) $('error').hidden = true;}
function persist(next, recovery = false) {
  if (storageLocked && !recovery) {announce('Saved data needs recovery. Import a valid backup or choose Reset before changing the preview deck.', true); return false;}
  try {saveDeck(next); cards = next; storageLocked = false; return true;}
  catch {announce('The deck could not be saved. Your current deck is unchanged. Check browser storage permissions or export a backup.', true); return false;}
}
function displayDate(value) {return new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(value));}
function renderDeck() {
  const query = $('deck-search').value.trim().toLocaleLowerCase();
  const visible = cards.filter(c => c.archived === archivedView && [c.question, c.answer].some(t => t.toLocaleLowerCase().includes(query)));
  $('deck-list').replaceChildren(); $('deck-empty').hidden = visible.length > 0;
  for (const card of visible) {
    const li = el('li', card.id === currentId ? 'current' : '');
    const open = el('button', 'deck-question', card.question); open.type = 'button'; open.disabled = card.archived;
    open.addEventListener('click', () => {currentId = card.id; revealed = false; if (card.due_at > Date.now()) {$('practice-ahead').checked = true; announce('Practicing ahead. Grading schedules this card from the current time.');} render(); $('study-card').focus();});
    const detail = el('span', 'deck-detail', card.archived ? 'Archived' : card.due_at <= Date.now() ? 'Due now' : `Next: ${displayDate(card.due_at)}`);
    const archive = el('button', 'archive-button', card.archived ? 'Restore' : 'Archive'); archive.type = 'button'; archive.setAttribute('aria-label', `${card.archived ? 'Restore' : 'Archive'} card: ${card.question}`);
    archive.addEventListener('click', () => {
      const next = cards.map(c => c.id === card.id ? {...c, archived: !c.archived, version: c.version + 1} : c);
      if (!persist(next)) return; currentId = null; revealed = false; render(); announce(card.archived ? 'Card restored.' : 'Card archived. Use Show archived to restore it.');
    });
    li.append(open, detail, archive); $('deck-list').append(li);
  }
}
function render() {
  const now = Date.now(), due = dueCards(cards, now), active = cards.filter(c => !c.archived);
  $('due-count').textContent = due.length; $('active-count').textContent = active.length; $('review-count').textContent = cards.reduce((n, c) => n + c.review_count, 0);
  const ahead = $('practice-ahead').checked;
  const queue = ahead ? active.slice().sort((a, b) => a.due_at - b.due_at || a.id.localeCompare(b.id)) : due;
  const current = queue.find(c => c.id === currentId) || queue[0];
  if (current?.id !== currentId) revealed = false;
  currentId = current?.id || null;
  $('study-card').hidden = !current; $('caught-up').hidden = !!current;
  $('session-label').textContent = ahead ? 'PRACTICE AHEAD · ALL ACTIVE CARDS' : 'DUE-NOW SESSION';
  if (current) {
    $('question').textContent = current.question; $('answer').textContent = current.answer;
    $('card-position').textContent = `${queue.length} ${ahead ? 'active' : 'due'} ${queue.length === 1 ? 'card' : 'cards'}`;
    $('answer-region').hidden = !revealed; $('grade-controls').hidden = !revealed; $('reveal-controls').hidden = revealed;
    $('card-tag').textContent = revealed ? 'A LITTLE MORE FAMILIAR' : 'THE QUESTION';
    document.querySelectorAll('[data-grade]').forEach(button => button.querySelector('span').textContent = intervalLabel(schedule(current, button.dataset.grade, now).interval_minutes));
  } else {
    const next = active.slice().sort((a, b) => a.due_at - b.due_at)[0];
    $('next-due').textContent = next ? `Next review: ${displayDate(next.due_at)}. Come back then, or choose to practice ahead.` : 'No active cards. Add a new question or restore an archived card.';
    $('ahead-open').hidden = !next;
  }
  renderDeck();
}
function reveal() {if (!currentId) return; revealed = true; render(); $('study-card').focus();}
function grade(value) {
  if (!revealed || !currentId) return;
  const current = cards.find(c => c.id === currentId), next = {...schedule(current, value), review_count: current.review_count + 1};
  if (!persist(cards.map(c => c.id === currentId ? next : c))) return;
  currentId = null; revealed = false; render(); announce(`Review saved. That card returns in ${intervalLabel(next.interval_minutes)}.`); $('study-card').hidden ? $('ahead-open').focus() : $('study-card').focus();
}
$('study-card').tabIndex = 0;
$('reveal').addEventListener('click', reveal);
document.querySelectorAll('[data-grade]').forEach(button => button.addEventListener('click', () => grade(button.dataset.grade)));
$('study-card').addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.code === 'Space' && !revealed) {event.preventDefault(); reveal();}
  if (revealed && ['1', '2', '3'].includes(event.key)) {event.preventDefault(); grade(['again', 'good', 'easy'][Number(event.key) - 1]);}
});
$('practice-ahead').addEventListener('change', () => {currentId = null; revealed = false; render();});
$('ahead-open').addEventListener('click', () => {$('practice-ahead').checked = true; render(); $('study-card').focus();});
$('show-archived').addEventListener('click', () => {archivedView = !archivedView; $('show-archived').textContent = archivedView ? 'Show active' : 'Show archived'; $('show-archived').setAttribute('aria-pressed', String(archivedView)); renderDeck();});
$('deck-search').addEventListener('input', renderDeck);
$('add-open').addEventListener('click', () => {if (cards.length >= 100) {announce('This demo stores up to 100 cards, including archived cards.', true); return;} $('add-dialog').showModal();});
$('add-cancel').addEventListener('click', () => $('add-dialog').close());
$('add-form').addEventListener('submit', event => {
  event.preventDefault(); const question = $('new-question').value.trim(), answer = $('new-answer').value.trim();
  if (!question || !answer || cards.length >= 100) return;
  const card = {id: crypto.randomUUID().replaceAll('-', '').slice(0, 16), question, answer, due_at: Date.now(), interval_minutes: 0, reps: 0, lapses: 0, review_count: 0, version: 1, archived: false};
  if (!persist([...cards, card])) return;
  currentId = card.id; revealed = false; $('add-dialog').close(); $('add-form').reset(); render(); announce('Card added. Your next rep is ready.');
});
$('export').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({format: 'recall-relay-v1', cards}, null, 2)], {type: 'application/json'}));
  const link = el('a'); link.href = url; link.download = 'recall-relay-deck.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); announce('Deck exported with its review history. Keep the file as a backup.');
});
$('import-open').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async event => {
  const file = event.target.files?.[0]; if (!file) return;
  try {
    if (file.size > 1000000) throw new Error('Choose a deck smaller than 1 MB.');
    const next = validateDeck(JSON.parse(await file.text()));
    if (!confirm(`Replace the browser deck with ${next.length} imported cards? Export your current deck first if you want to keep it.`)) return;
    if (persist(next, true)) {currentId = null; revealed = false; render(); announce('Deck imported. Telegram cards are separate and were not changed.');}
  } catch (error) {announce(error instanceof SyntaxError ? 'That file is not valid JSON. Your deck is unchanged.' : error.message, true);}
  finally {event.target.value = '';}
});
$('reset').addEventListener('click', () => {
  if (!confirm('Replace this browser deck and review history with the four starter cards? Export a backup first if you need it.')) return;
  if (persist(starterDeck(), true)) {currentId = null; revealed = false; render(); announce('Starter deck restored.');}
});
if (loaded.error) announce(loaded.error, true);
render(); setInterval(render, 60000);
fetch('https://recall-relay.issue-atlas.workers.dev/api/health').then(r => r.json()).then(health => {
  $('bot-state').textContent = health.botConfigured ? 'Telegram service configured · private owner-only demo.' : 'Telegram credentials are not connected yet. Browser practice works now.';
  if (health.botConfigured && /^[A-Za-z0-9_]{5,32}$/.test(health.botUsername || '')) {$('bot-link').href = `https://t.me/${health.botUsername}`; $('bot-link').textContent = 'View the Telegram bot';}
}).catch(() => {$('bot-state').textContent = 'Telegram status is unavailable. Browser practice works independently.';});

