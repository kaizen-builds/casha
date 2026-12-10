# Casha: no credit, no goods

Casha is a Telegram shop assistant for Nigerian vendors. It checks whether a customer's
"I don send am" is real before the goods leave the shop, keeps the books (paid sales and
credit), tracks who owes what, and answers in English or Pidgin, from text, voice notes or
photos.

> **Status: test mode.** Payments come from a test feed (the hidden `/sim_credit` command).
> Casha never moves money, and it never says "paid" unless a matching credit is in the feed.

## What it does

- **Payment check.** Forward a receipt screenshot, paste a bank SMS, or say
  "Chinedu say e don send 85k" (typed or as a voice note). Casha reads the amount, sender, bank
  and reference with AI and looks for a matching credit in the shop's feed:
  - ✅ "₦85,000 from CHINEDU OKAFOR don enter 2:14pm. Release goods." The sale is saved and
    linked to the check; Casha asks what was bought.
  - ❌ "I no see this money for your account. No release goods o." with a "Check again" button.
  - ⚠ amount doesn't match, name doesn't match, receipt already used, or the credit was
    already claimed by another check. Each credit can be claimed once.
  - Fake-receipt hints (a time in the future, an odd reference, things the AI noticed). These
    are hints only; the feed decides.
  - "He sent too much, abeg send back the change" gets a warning about the overpayment trick.
- **Books.** "Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday" becomes a card
  with ✅ Save / ✏ Edit. Paid sales work the same way. A confirmed check is saved as a sale
  automatically.
- **Debts.** "Who dey owe me?" lists customers, amounts and due dates. "Mama Ngozi don pay 10k"
  records a payment (oldest credit first) and links it to a feed credit when one matches.
  On the due date Casha reminds the owner and drafts a polite message they can forward.
- **Reports.** "Wetin I sell today / this week?" or `/report week` gives paid, credit and
  still-owed totals plus a chart. `/export` sends three CSV files (sales, payment checks,
  debt payments).
- **Shop and staff.** `/start` asks for the shop name and a 4-digit PIN (hashed with scrypt;
  easy PINs like 1234 or 0000 are refused). `/addstaff` makes an invite link. Staff can check
  payments (the owner gets a copy of every check) but cannot see totals, debts or exports.
- **PIN.** Totals, debts, export, staff list and deleting a sale ask for the PIN. The PIN
  message is deleted right away. One correct PIN unlocks for 10 minutes; 3 wrong tries lock
  it for 15 minutes.
- **Language.** Replies follow the language you write in. `/pidgin` or `/english` fixes it.

Commands: `/start /help /report /owing /export /addstaff /staff /pidgin /english /cancel`,
plus the hidden `/sim_credit` (owner only, not in the menu).

## How it's built

Node 22, TypeScript, [grammY](https://grammy.dev), SQLite (better-sqlite3).

- `src/engine/` is the conversation logic. It knows nothing about Telegram: it takes an
  incoming event and returns messages, photos, files and buttons. `src/bot/` connects it to
  Telegram (long polling, private chats only).
- `src/ai/` talks to any OpenAI-compatible API with structured JSON output. Order of tries:
  1. OpenServ `gemini-3-flash-preview` (text, photos, voice)
  2. OpenServ `gpt-5.4-mini` (text only, fast fallback)
  3. Your own Gemini key through Google's OpenAI-compatible endpoint
  4. For text only, a built-in rule parser, so simple English and Pidgin messages still work
     with no AI at all.
  Voice notes are converted from OGG to MP3 with ffmpeg before they go to the model.
- `src/feed/` has the matcher, the `/sim_credit` parser, and a Paystack webhook seam for a
  live feed later.
- `src/charts/` draws the PNG charts; `src/export/` writes the CSVs.
- Money is stored as whole kobo. Times are stored in UTC and shown in Lagos time.

Tables: `shops`, `users`, `credits`, `receipts_checked`, `customers`, `sales`,
`debt_payments`, `reminders_sent`, `states`.

## Run it on your computer

You need Node 22+ and ffmpeg (for voice notes).

```bash
npm install
cp .env.example .env        # fill in what you have
npm test                    # 49 tests, AI stubbed, no keys needed
npm run chat                # talk to Casha in the terminal, no Telegram needed
```

`npm run chat` uses your AI keys from `.env` if they are there, otherwise the rule parser.
Type `photo ./receipt.jpg` to send a picture, `voice ./note.ogg` for a voice note, `#2` to
tap the second button, `as staff` / `as owner` to switch users. Charts and CSVs land in `./out`.

To run the real bot locally, put your bot token in `.env` and:

```bash
npm run dev                 # restarts on code changes
# or
npm run build && npm start
```

## Deploy on Railway (your checklist)

Your keys go into Railway's Variables only. Don't paste them in chat or commit them to the code.

1. Push this folder to a GitHub repo of yours, then in Railway: **New Project → Deploy from GitHub repo** and pick it. Railway builds the `Dockerfile` (ffmpeg and fonts included).
2. Add a **volume** to the service, mounted at `/data`. That is where the SQLite file lives (`/data/casha.db`), so the books survive redeploys.
3. In **Variables**, paste your three keys: `TELEGRAM_BOT_TOKEN` (from @BotFather), `OPENSERV_API_KEY`, `GEMINI_API_KEY`. Everything else has a working default.

Keep one replica (Telegram allows one running copy per bot). When the logs show `[casha] @yourbot running`, send `/start` to your bot, then follow [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).

## Defaults I chose

The brief left these open, so I picked sensible values. All are easy to change.

- **Match window:** a claimed payment is matched against credits from the last 48 hours, or,
  when the receipt shows a time, from 30 minutes before to 24 hours after it.
- **Name match** is loose: one shared name part is enough ("Chinedu" matches "CHINEDU OKAFOR"),
  titles like Mama, Oga, Mr are ignored. Amounts must match exactly.
- **PIN:** unlocked for 10 minutes (`PIN_UNLOCK_MINUTES`); 3 wrong tries lock for 15 minutes.
- **Reminders** go to the owner from 9am Lagos time (`REMINDER_HOUR`) on the due date, once per
  sale per day. Casha drafts the message; it never messages customers itself.
- **Weeks** start on Monday.
- **Paid sales** you record by hand are marked "your word" unless a feed check confirmed them.
- **Debt payments** with no matching feed credit are recorded as cash.
- **Deleting a sale** keeps its feed credit claimed, so the same money can't be reused.
- **Staff** can check payments and link items to their own check, nothing else.
- **Export** is CSV only (no PDF yet), with spreadsheet-formula injection blocked.
- **Voice notes** longer than 2 minutes are refused (`MAX_VOICE_SECONDS`).

## Not done yet / check before going live

- **Live bank feed.** Only the test feed is wired. `src/feed/paystackWebhook.ts` verifies
  Paystack's signature and turns `charge.success` into a credit for one shop
  (`PAYSTACK_SECRET_KEY`, `PAYSTACK_SHOP_ID`), but it has not been tried against Paystack.
  Turn off `SIM_CREDIT_ENABLED` once a real feed is in.
- **Bank list** in `src/domain/banks.ts` (names and codes) should be checked against your
  provider's list.
- **AI model names** (`gemini-3-flash-preview`, `gpt-5.4-mini`) come from the brief; confirm
  they are live on your OpenServ account. They are set by environment variables, so no code
  change is needed if they differ.
- **Docker image** was written but not built here (no Docker daemon in my sandbox); Railway
  builds it for you.
- **Beyond the demo:** staff invites, CSV export and the Paystack webhook are small extras that
  stay out of the way. The webhook only runs if you set its variables.
- **WhatsApp** and multi-shop accounts are not in this version.

## Project layout

```
src/
  index.ts           start-up: config, database, bot, reminders, web server
  config.ts          environment variables
  bot/bot.ts         Telegram wiring (grammY)
  engine/            conversation logic and state
  ai/                AI backends, prompts, schemas, rule parser, language detection
  feed/              matcher, /sim_credit, Paystack webhook
  db/                SQLite schema and queries
  domain/            money, banks, names, Lagos time
  security/pin.ts    PIN rules and hashing
  charts/ export/ i18n/ media/
scripts/cli.ts       terminal chat
scripts/seed-demo.ts sample sales for the demo chart
test/                vitest suites (AI stubbed)
docs/DEMO_SCRIPT.md  the 2-minute video plan
```
