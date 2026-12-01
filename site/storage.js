const KEY = 'recall-relay:v1';
export function starterDeck(now = Date.now()) {
  return [
    ['0000000000000001', 'What does idempotent mean?', 'Repeating an operation has the same effect as applying it once.'],
    ['0000000000000002', 'Why split data into training and test sets?', 'To evaluate generalization on examples that did not influence training.'],
    ['0000000000000003', 'What is a database transaction?', 'A group of operations committed together or rolled back together.'],
    ['0000000000000004', 'What does retrieval add to an LLM workflow?', 'Relevant external context that can support a more grounded answer.']
  ].map(([id, question, answer]) => ({id, question, answer, due_at: now, interval_minutes: 0, reps: 0, lapses: 0, review_count: 0, version: 1, archived: false}));
}
export function validateDeck(input) {
  const cards = input?.format === 'recall-relay-v1' ? input.cards : input;
  if (!Array.isArray(cards) || cards.length > 100) throw new Error('Import an array of up to 100 Recall Relay cards.');
  const seen = new Set();
  return cards.map(c => {
    if (!c || typeof c !== 'object' || !/^[a-f0-9]{16}$/.test(c.id) || seen.has(c.id)) throw new Error('Each card needs a unique 16-character hexadecimal ID.');
    seen.add(c.id);
    if (typeof c.question !== 'string' || !c.question.trim() || c.question.length > 240 || typeof c.answer !== 'string' || !c.answer.trim() || c.answer.length > 1000) throw new Error('Questions need 1–240 characters and answers 1–1,000.');
    for (const field of ['reps', 'lapses', 'review_count', 'version', 'interval_minutes']) {
      if (!Number.isSafeInteger(c[field]) || c[field] < (field === 'version' ? 1 : 0) || c[field] > 1000000) throw new Error('Invalid card review history.');
    }
    if (!Number.isFinite(c.due_at) || c.due_at < 0 || c.due_at > 8640000000000000 || typeof c.archived !== 'boolean') throw new Error('Invalid due date or archive state.');
    return {id: c.id, question: c.question.trim(), answer: c.answer.trim(), due_at: c.due_at, reps: c.reps, lapses: c.lapses, review_count: c.review_count, version: c.version, interval_minutes: c.interval_minutes, archived: c.archived};
  });
}
export function loadDeck(storage = localStorage) {
  try {const raw = storage.getItem(KEY); return {cards: raw ? validateDeck(JSON.parse(raw)) : starterDeck(), error: ''};}
  catch {return {cards: starterDeck(), error: 'Saved data could not be loaded. The starter deck is a preview; use Reset or import a backup before saving changes.'};}
}
export function saveDeck(cards, storage = localStorage) {
  const valid = validateDeck(cards);
  storage.setItem(KEY, JSON.stringify({format: 'recall-relay-v1', cards: valid}));
}
