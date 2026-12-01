const MINUTE = 60000;
export const GRADES = ['again', 'good', 'easy'];
export function schedule(card, grade, now = Date.now()) {
  if (!GRADES.includes(grade)) throw new Error('Unknown review grade.');
  if (!Number.isFinite(now) || now < 0) throw new Error('Invalid review time.');
  const reps = Number.isSafeInteger(card.reps) && card.reps >= 0 ? card.reps : 0;
  const previous = Number.isFinite(card.interval_minutes) && card.interval_minutes > 0 ? card.interval_minutes : 1440;
  const interval = grade === 'again' ? 1 : grade === 'good' ? (reps ? Math.min(129600, Math.round(previous * 2.2)) : 1440) : (reps ? Math.min(259200, Math.round(previous * 3)) : 4320);
  return {...card, reps: grade === 'again' ? 0 : reps + 1,
    lapses: (Number.isSafeInteger(card.lapses) && card.lapses >= 0 ? card.lapses : 0) + (grade === 'again' ? 1 : 0),
    interval_minutes: interval, due_at: now + interval * MINUTE, version: (card.version || 1) + 1};
}
export function intervalLabel(minutes) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} hr`;
  return `${Math.round(minutes / 1440)} day${minutes >= 2880 ? 's' : ''}`;
}
export function dueCards(cards, now = Date.now()) {
  return cards.filter(c => !c.archived && c.due_at <= now).slice().sort((a, b) => a.due_at - b.due_at || a.id.localeCompare(b.id));
}
