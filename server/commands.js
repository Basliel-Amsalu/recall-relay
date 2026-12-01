export function parseCommand(text = '') {
  if (typeof text !== 'string') return {name: 'help'};
  const match = text.trim().match(/^\/([a-z]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/);
  if (!match) return {name: 'help'};
  const [, name, raw = ''] = match;
  if (name === 'add') {
    const parts = raw.split('|').map(s => s.trim());
    if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0].length > 240 || parts[1].length > 1000)
      return {name: 'error', message: 'Use /add Question | Answer\nQuestion: 1–240 characters. Answer: 1–1,000 characters. Use one | separator.'};
    return {name, question: parts[0], answer: parts[1]};
  }
  if (['archive', 'restore'].includes(name)) return /^[a-f0-9]{16}$/.test(raw.trim()) ? {name, id: raw.trim()} : {name: 'error', message: `Use /${name} followed by the card ID from /cards.`};
  return {name: ['start', 'help', 'study', 'cards', 'stats'].includes(name) ? name : 'help'};
}
export function parseCallback(data = '') {
  if (typeof data !== 'string') return {name: 'error', message: 'That button is invalid. Send /study for a fresh card.'};
  const reveal = data.match(/^r:([a-f0-9]{16}):([1-9]\d{0,8})$/);
  if (reveal) return {name: 'reveal', id: reveal[1], version: Number(reveal[2])};
  const grade = data.match(/^g:(again|good|easy):([a-f0-9]{16}):([1-9]\d{0,8})$/);
  if (grade) return {name: 'grade', grade: grade[1], id: grade[2], version: Number(grade[3])};
  return {name: 'error', message: 'That button has expired. Send /study for a fresh card.'};
}
export const HELP = `RECALL RELAY\nA small study habit, right in your chat.\n\n/add Question | Answer — save a flashcard\n/study — review the oldest due card\n/cards — list active and archived cards\n/stats — see your review counts\n/archive ID — put a card aside\n/restore ID — bring it back\n\nReveal first, then choose Again, Good, or Easy. New Good = 1 day; Easy = 3 days; Again = 1 minute. Later intervals grow with your reviews.\n\nThis dedicated demo replies only in its configured owner's private chat. No AI generation, group messages, automatic reminders, or payments.`;
