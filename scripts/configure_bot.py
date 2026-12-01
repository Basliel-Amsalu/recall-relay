"""Interactive first-time setup; secrets stay in memory and stdin, never files/argv."""
import getpass
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import urllib.request
import urllib.error

ROOT = Path(__file__).resolve().parents[1]
WORKER = 'https://recall-relay.issue-atlas.workers.dev'


def telegram(token, method, payload=None):
    try:
        request = urllib.request.Request(
            f'https://api.telegram.org/bot{token}/{method}',
            data=json.dumps(payload or {}).encode(),
            headers={'Content-Type': 'application/json'}, method='POST')
        with urllib.request.urlopen(request, timeout=20) as response:
            data = json.load(response)
        if not data.get('ok'):
            raise RuntimeError(f'Telegram {method} did not succeed.')
        return data['result']
    except urllib.error.HTTPError as error:
        # Never print credential-bearing request URLs or full provider bodies.
        raise RuntimeError(f'Telegram {method} returned HTTP {error.code}. Check the token and try again.') from None
    except (urllib.error.URLError, TimeoutError):
        raise RuntimeError(f'Telegram {method} could not connect securely. Try again later.') from None


def put_secret(name, value):
    node = shutil.which('node')
    cli = ROOT / 'node_modules/wrangler/bin/wrangler.js'
    if not node or not cli.exists():
        raise RuntimeError('Run npm ci in the Recall Relay checkout first.')
    env = dict(os.environ, WRANGLER_SEND_METRICS='false', WRANGLER_LOG='error')
    result = subprocess.run([node, str(cli), 'secret', 'put', name], cwd=ROOT,
                            input=value + '\n', text=True, capture_output=True, env=env)
    if result.returncode:
        raise RuntimeError(f'Wrangler could not configure {name}. Check wrangler whoami, then retry. No secret output was displayed.')
    print(f'Configured {name}.')


def main():
    if not sys.stdin.isatty():
        raise RuntimeError('Run this helper in your own interactive terminal; do not pipe a token into it.')
    print('Recall Relay: first-time setup for a fresh, dedicated Telegram bot.')
    print('No paid services are used. No secrets are written to files or shell arguments.')
    token = getpass.getpass('BotFather token (hidden): ').strip()
    if not re.fullmatch(r'\d{5,16}:[A-Za-z0-9_-]{20,180}', token):
        raise RuntimeError('That does not look like a BotFather token. Nothing was configured.')
    bot = telegram(token, 'getMe')
    username = bot.get('username') or next(iter(bot.get('active_usernames', [])), '')
    if not re.fullmatch(r'[A-Za-z0-9_]{5,32}', username):
        raise RuntimeError('The bot has no recognized public username.')
    webhook = telegram(token, 'getWebhookInfo')
    if webhook.get('url'):
        raise RuntimeError('This bot already has a webhook. The first-time helper will not replace an existing integration. Use a fresh unused bot.')
    print(f'Bot verified: @{username}')
    print(f'Open https://t.me/{username} in your own Telegram account and press Start.')
    input('Press Enter here after sending /start in your private chat: ')
    updates = telegram(token, 'getUpdates', {'limit': 100, 'timeout': 0, 'allowed_updates': ['message', 'callback_query']})
    chats = {}
    for update in updates:
        msg = update.get('message', {})
        chat = msg.get('chat', {})
        if chat.get('type') == 'private' and chat.get('id') == msg.get('from', {}).get('id'):
            chats[str(chat['id'])] = chat.get('username') or chat.get('first_name') or 'Private chat'
    if not chats:
        raise RuntimeError('No private chat was found. Send /start to this fresh bot, then run the helper again.')
    print('Private chats available locally (never published):')
    for chat_id, label in chats.items():
        print(f'  {chat_id}: {label}')
    owner = input('Type YOUR exact chat ID above to authorize replies only to that private chat: ').strip()
    if owner not in chats or not re.fullmatch(r'\d{1,16}', owner):
        raise RuntimeError('No matching private chat was selected. Nothing was configured.')
    confirmation = input('Enable real bot replies and test messages only in that selected chat? Type ENABLE: ').strip()
    if confirmation != 'ENABLE':
        print('Stopped before changing bot or Worker configuration.')
        return
    webhook_secret = secrets.token_urlsafe(32)
    for name, value in [('TELEGRAM_BOT_TOKEN', token), ('TELEGRAM_WEBHOOK_SECRET', webhook_secret), ('BOT_USERNAME', username), ('OWNER_CHAT_ID', owner)]:
        put_secret(name, value)
    telegram(token, 'setWebhook', {'url': WORKER + '/telegram', 'secret_token': webhook_secret,
                                  'allowed_updates': ['message', 'callback_query'], 'max_connections': 1,
                                  'drop_pending_updates': False})
    info = telegram(token, 'getWebhookInfo')
    if info.get('url') != WORKER + '/telegram':
        raise RuntimeError('Webhook registration could not be verified. Secrets were configured; check Telegram webhook status locally.')
    print('Webhook registered and verified. Your pending /start should receive a reply.')
    print('In your private chat, try /add What is a queue? | First in, first out.')
    print('Then send /study, reveal the answer, and choose Good. Keep the token private.')
    print('Return to the assistant with: configured. No token or chat ID is needed in chat.')


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, ValueError) as error:
        print(f'Setup stopped: {error}', file=sys.stderr)
        sys.exit(1)
    except (KeyboardInterrupt, EOFError):
        print('\nSetup stopped.', file=sys.stderr)
        sys.exit(1)
