import test from 'node:test';
import assert from 'node:assert/strict';
import {schedule, dueCards} from '../shared/scheduler.js';
import {parseCommand, parseCallback} from '../server/commands.js';
import {validateDeck, loadDeck, saveDeck, starterDeck} from '../site/storage.js';
test('initial review intervals and a lapse preserve an inspectable schedule', () => {
  const card = starterDeck(0)[0], now = 100000;
  assert.equal(schedule(card, 'again', now).due_at, now + 60000);
  assert.equal(schedule(card, 'good', now).due_at, now + 86400000);
  assert.equal(schedule(card, 'easy', now).due_at, now + 259200000);
  const repeated = schedule(schedule(card, 'easy', now), 'good', now);
  assert.equal(repeated.interval_minutes, 9504); assert.equal(repeated.reps, 2);
  const lapsed = schedule(repeated, 'again', now); assert.equal(lapsed.reps, 0); assert.equal(lapsed.lapses, 1);
  assert.equal(schedule({...card, reps: 999, interval_minutes: 259200}, 'good', now).interval_minutes, 129600);
  assert.throws(() => schedule(card, 'unknown', now));
});
test('due selection excludes archived and future cards and sorts ties deterministically', () => {
  const cards = starterDeck(100);
  cards[1].archived = true; cards[2].due_at = 101;
  assert.deepEqual(dueCards(cards, 100).map(c => c.id), [cards[0].id, cards[3].id]);
});
test('command parsing bounds fields, supports bot suffixes and treats text as data', () => {
  assert.deepEqual(parseCommand('/add@RecallBot What is A? | An answer.'), {name: 'add', question: 'What is A?', answer: 'An answer.'});
  for (const text of ['/add only one side', '/add Q | A | B', '/add ' + 'q'.repeat(241) + ' | A']) assert.equal(parseCommand(text).name, 'error');
  assert.equal(parseCommand(null).name, 'help'); assert.equal(parseCallback(null).name, 'error');
  assert.equal(parseCallback('g:easy:0000000000000001:1').version, 1);
  assert.equal(parseCallback('g:easy:0000000000000001:0').name, 'error');
});
test('deck import validates whole input and strips unknown properties', () => {
  const cards = starterDeck(100); cards[0].untrusted = '<script>bad</script>';
  assert.equal('untrusted' in validateDeck(cards)[0], false);
  assert.throws(() => validateDeck([cards[0], cards[0]]));
  assert.throws(() => validateDeck([{...cards[0], due_at: Infinity}]));
  assert.throws(() => validateDeck([{...cards[0], question: ''}]));
  assert.throws(() => validateDeck(Array(101).fill(cards[0])));
});
test('storage round-trips history and reports corruption without overwriting it', () => {
  let raw = null; const storage = {getItem: () => raw, setItem: (_key, value) => {raw = value;}};
  const cards = starterDeck(100); cards[0] = {...schedule(cards[0], 'good', 100), review_count: 1};
  saveDeck(cards, storage); assert.deepEqual(loadDeck(storage).cards, cards);
  raw = '{broken'; assert.ok(loadDeck(storage).error); assert.equal(raw, '{broken');
  assert.throws(() => saveDeck(cards, {setItem: () => {throw new Error('blocked');}}));
});
