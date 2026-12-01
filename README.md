# Recall Relay

**Learn it. Leave it. Recall it.** A Telegram flashcard bot and a browser-local practice room with one shared, inspectable review scheduler.

- Practice room: https://basliel-amsalu.github.io/recall-relay/
- Worker health: https://recall-relay.issue-atlas.workers.dev/api/health

The orange study-club interface is deliberately different from a dashboard or a simulated chat. The practice room works for everyone; the deployed Telegram bot is a dedicated **owner-only demo**. Browser and Telegram decks have separate storage and are not synchronized.

## Current verification

The Worker and D1 database are deployed. Fourteen automated tests pass using SQLite and simulated Telegram responses. Local browser checks verified revealing, grading, persistent review history after reload, card creation, archive/restore and a mobile layout without horizontal overflow. The practice site is published through a test-and-deploy GitHub Actions workflow. Real Telegram verification is complete: the owner securely configured @recallrelaybot and confirmed add → study → reveal → Good in the explicitly authorized private test chat. Aggregate D1 counters independently confirm saved cards, recorded reviews and delivered replies; no credentials or message contents were inspected. Production browser grading and reload persistence also passed. These are functional integration checks, not learning-efficacy results.

## Try the practice room

Start with four software-engineering flashcards, reveal an answer, then choose Again, Good or Easy. Add your own cards, practice ahead, search, archive/restore, and import/export validated JSON backups with review history. Data stays in this browser's local storage; clearing browser data loses it. The practice page has no analytics, sign-in, AI inference or background messaging. Import and Reset explicitly confirm replacement; malformed imports preserve the current deck.

## Telegram commands

```text
/add What is a queue? | First in, first out.
/study
/cards
/stats
/archive CARD_ID
/restore CARD_ID
```

`/study` selects the oldest due active card. Reveal shows the answer and versioned review buttons. An old or repeated button cannot grade the card twice. `/cards` shows the latest 20 cards, including IDs and archive status. Older due cards remain available through `/study`. The demo stores up to 100 cards, including archived cards.

The bot replies only to its configured owner's private chat. Groups and other users are silently ignored. It does not generate cards with AI, send unsolicited reminders, or charge for access. The five-minute Worker timer retries replies to commands already sent by the owner; it does not initiate study sessions.

## Review rules

- Again: return in 1 minute, reset the successful-review streak, increment lapses.
- First Good: return in 1 day. Later Good: previous interval × 2.2, capped at 90 days.
- First Easy: return in 3 days. Later Easy: previous interval × 3, capped at 180 days.

Intervals are rounded to minutes. This is a simple deterministic scheduler, **not** SM-2/FSRS, an efficacy benchmark, or a prediction of memory strength. The UI shows the actual next interval before grading. Telegram timestamps are UTC; the browser displays its local time zone. Total reviews are tracked separately from the current streak.

## Architecture walkthrough

1. `shared/scheduler.js` supplies interval calculation and due-card selection. The bot and browser use the same implementation.
2. `server/commands.js` accepts bounded text commands and compact callbacks under Telegram's 64-byte limit.
3. `server/worker.js` checks the webhook secret header before database access, bounds update bodies, and exposes a non-sensitive public connection status. It does not expose cards, chat IDs or credentials over HTTP.
4. `server/processor.js` restricts both chat and sender to the owner. A single atomic D1 batch records the update receipt, applies conditional mutations, queues replies and marks the update processed. Duplicate update IDs have no second effect. Version-conditional grading and `last_update_id` make concurrent stale-review responses truthful.
5. `server/outbox.js` leases pending replies, checks the destination again, and calls only the three allowed Telegram methods. Temporary failures back off; delivery is attempted at most five times. A five-minute scheduled Worker resumes pending work. Permanent provider failures become failed jobs.
6. `site/storage.js` validates imported/local data, strips unknown properties and preserves corrupt storage until the user chooses recovery. `site/app.js` renders user text through `textContent`, never HTML.

Delivery is **at least once**, not exactly once: if Telegram accepts a reply and the Worker stops before marking it sent, a retry can duplicate that reply. Update processing and grading remain idempotent. Receipts are retained for 30 days; sent/failed reply payloads for 7 days. Flashcards persist until the operator changes storage. There is no end-to-end encryption, account recovery or server-deck export in this milestone. Avoid sensitive study material in the public demonstration account.

## Local development

Node 22.13+ and Python 3 are sufficient. The practice room needs no runtime dependencies; Wrangler is only deployment tooling.

```sh
npm ci
npm test
npm run dev
# http://127.0.0.1:4177
npm run build
```

Tests use a local SQLite adapter and simulated provider responses. They never send real Telegram messages. The static build copies the shared scheduler into `dist/shared/`; generated files are ignored by Git.

## Telegram setup

Use a **fresh, dedicated bot** created with [@BotFather](https://t.me/BotFather). Do not reuse a bot connected to another service. This setup uses only the standard free Bot API; no premium subscription, payment card or AI key is required.

After deploying the Worker, run the helper in your own interactive terminal:

```sh
python scripts/configure_bot.py
```

It hides the token, verifies the bot, refuses to replace an existing webhook, and asks you to press Start in your own private chat. It then lists private chats locally and requires the exact selected chat ID plus `ENABLE` before configuring secrets or enabling real replies. It never writes tokens to files, shell history or command arguments, and never prints credential-bearing URLs or provider bodies. Do not paste tokens in chat or Git.

Worker secrets:

- `TELEGRAM_BOT_TOKEN`: the dedicated BotFather token, permits use of that bot only.
- `TELEGRAM_WEBHOOK_SECRET`: generated by the helper; authenticates incoming updates.
- `OWNER_CHAT_ID`: the private chat explicitly confirmed by the owner.
- `BOT_USERNAME`: the verified public username, stored with deployment settings and safe to show on the practice page.

The helper enables only `message` and `callback_query` updates, uses one webhook connection, and preserves pending updates. Your pending `/start` should receive the welcome reply after registration. Then try add → study → reveal → Good, and inspect `/stats`. The helper does not request access to your Telegram account, contacts or other chats. Token rotation is a separate operator action; this first-time helper deliberately stops when a webhook already exists.

## Free deployment

The practice room uses GitHub Pages and a public-repository Actions workflow. The backend uses the existing Cloudflare Workers Free account with D1 Free and one five-minute retry trigger. These have finite shared quotas; exceeding free quotas can stop service. No paid upgrade or fallback is configured. Keep the account on its Free plan.

For your own deployment, create a new free D1 database and update its ID in `wrangler.jsonc`, the Worker URL in `site/app.js` and `scripts/configure_bot.py`, and repository links in the site. Never use another owner's database or bot.

```sh
node node_modules/wrangler/bin/wrangler.js d1 migrations apply recall-relay --remote
node node_modules/wrangler/bin/wrangler.js deploy
```

Enable GitHub Pages with GitHub Actions as its build source. The workflow runs tests, copies the static site and shared module into `dist/`, and deploys the verified artifact. No deployment token is committed; GitHub's scoped job credentials handle publication.

## Extension exercises

- Implement Telegram deck export and deletion with an explicit recovery/confirmation flow.
- Evaluate a validated spaced-repetition algorithm against the simple baseline using synthetic histories before claiming a learning benefit.
- Add independent users and explicit consent/quotas before turning the private demonstration into a public multi-user bot.
- Add an opt-in reminder schedule with time-zone handling and unsubscribe controls; do not turn retry delivery into unsolicited reminders.
- Explore a different verified free Python hosting provider for a later AI project; avoid depending on sleeping free servers for reliable webhook replies.

Built by [Basliel Amsalu](https://github.com/Basliel-Amsalu). See [DESIGN.md](DESIGN.md) for the visual direction.

