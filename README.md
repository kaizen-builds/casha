# Casha: no credit, no goods

Casha is a Telegram shop assistant for Nigerian vendors. **Don't check the screenshot. Wait for Casha.**

Each shop gets its own Casha account number (a Paystack dedicated account). When a customer
pays into it, Paystack tells Casha, and Casha pings the owner and staff in Telegram within
seconds: "₦85,000 from CHINEDU OKAFOR don land. Release goods." Nobody has to judge a receipt,
because the proof comes from Paystack itself. Casha also keeps the books (paid sales and
credit), tracks who owes what, and answers in English or Pidgin, from text, voice notes or photos.

> **Status: MVP in test mode.** With a Paystack test key, accounts and transfers are Paystack
> test money. Without a key, money comes from the hidden `/sim_credit` test feed. Casha never
> moves money, and it never says money landed unless Paystack (or the test feed) says so.

## What it does

- **Casha account per shop.** At sign-up the owner sets a shop name, a 4-digit PIN and a phone
  number, and Casha opens the shop's account and shows an account card to share with customers.
  `/account` shows it again (staff can see it too).
- **Money landed ping.** Every credit is announced to the owner and staff. The owner taps
  **🧾 A sale** (saved as a verified sale, then "what did they buy?") or **💳 A debt payment**
  (matched to the customer who owes, or Casha asks who paid). Each credit can be booked once.
- **Receipt check, as a backup.** Forward a screenshot or SMS, or say "Chinedu say e don send 85k".
  Casha looks for that money among credits that landed in the Casha account:
  - ✅ found and not yet used, so it is saved as a sale
  - ❌ "This money no land for your Casha account. No release goods o." If the customer paid
    into another account, Casha says plainly that it can't see it.
  - ⚠ amount or name doesn't match, receipt already used, or the money already covered another order
  - fake-receipt hints (time in the future, odd reference) and a warning about the
    "I sent too much, send back the extra" trick
- **Books.** "Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday" becomes a card with
  ✅ Save / ✏ Edit. Voice notes work the same way.
- **Debts.** "Who dey owe me?" lists customers, amounts and due dates, with a reminder message
  to forward. On the due date Casha reminds the owner.
- **Reports.** "Wetin I sell today?" gives paid, credit and still-owed totals and a chart.
- **Extras, kept small:** staff invites (`/addstaff`), CSV export (`/export`), `/pidgin` and `/english`.
- **PIN.** Totals, debts, export and deleting need the PIN (unlocked for 10 minutes; 3 wrong tries lock it for 15).

## How it's built

Node 22, TypeScript, [grammY](https://grammy.dev), SQLite (better-sqlite3).

- `src/paystack/client.ts` creates the Paystack customer and dedicated account for each shop.
- `src/server.ts` and `src/feed/paystackWebhook.ts` receive Paystack's `charge.success` events,
  check the signature, store each payment once (Paystack retries), and route it to the shop
  that owns the receiving account number. Casha then pings that shop.
- `src/engine/` is the conversation logic, separate from Telegram (`src/bot/`).
- `src/ai/` uses OpenServ `gemini-3-flash-preview` for text, photos and voice, then OpenServ
  `gpt-5.4-mini` for text, then your Gemini key, then a built-in rule parser for simple text.
  Voice notes are converted to MP3 with ffmpeg first.
- Money is stored as whole kobo; times in UTC, shown in Lagos time.

## Run it on your computer

You need Node 22+ and ffmpeg.

```bash
npm install
cp .env.example .env        # fill in what you have
npm test                    # 64 tests, AI and Paystack stubbed, no keys needed
npm run sim                 # scripted end-to-end demo with the real AI chain (alerts, receipts, voice, reports)
npm run chat                # talk to Casha in the terminal (test feed, no Telegram)
npm run dev                 # the real bot, with TELEGRAM_BOT_TOKEN in .env
```

Paystack can't reach your laptop, so the money-landed ping only works locally through
`/sim_credit 85000 CHINEDU OKAFOR GTBank`. That command builds a Paystack-shaped `charge.success`
event and sends it through the same parse → route-by-account → store-once → announce code as the
real webhook, so the demo shows exactly what a real payment does. On Railway it works for real.

`TELEGRAM_BOT_TOKEN` may hold the whole pasted BotFather message; Casha pulls the token out of it.
The HTTP server (`GET /health`, `POST /webhooks/paystack`) always starts, on `PORT` (8080 locally).

## Deploy on Railway (your checklist)

Your keys go into Railway's Variables only. Don't paste them in chat or commit them to the code.

1. In Railway: **New Project → Deploy from GitHub repo** and pick your `casha` repo.
2. Add a **volume** to the service, mounted at `/data`. The Dockerfile sets `DATA_DIR=/data`, so the
   SQLite file lives at `/data/casha.db` and survives redeploys. (The Dockerfile is needed because
   voice notes need ffmpeg.)
3. In **Variables**, paste your four keys: `TELEGRAM_BOT_TOKEN` (from @BotFather),
   `OPENSERV_API_KEY`, `GEMINI_API_KEY`, and `PAYSTACK_SECRET_KEY` (your Paystack **test**
   secret key, starting `sk_test_`).
4. Under **Settings → Networking**, click **Generate Domain**. Then in the Paystack Dashboard
   (test mode) go to **Settings → API Keys & Webhooks** and set the test webhook URL to
   `https://<your-railway-domain>/webhooks/paystack`.

Keep one replica. When the logs show `[casha] @yourbot running` and `Casha accounts: Paystack TEST mode`,
send `/start` to your bot.

If onboarding says it couldn't open the account, Paystack may not have dedicated accounts
switched on for your business yet; check with Paystack. Everything else still works on the test
feed, and `/account` tries again.

## Defaults I chose

- **Customer details sent to Paystack:** owner's Telegram first name, shop name as last name,
  the phone number they type, and a made-up email `shop<id>-<telegram id>@example.com`
  (set `PAYSTACK_EMAIL_DOMAIN` to your own domain before going live).
- **Bank:** `test-bank` with a test key; `wema-bank` with a live key (`PAYSTACK_PREFERRED_BANK` changes it).
- **Routing:** a payment belongs to the shop whose account number received it. Events for unknown
  accounts are acknowledged and ignored.
- **Announcements** go to the owner and all staff; only the owner can book the money.
- **Receipt match window:** last 48 hours, or 30 minutes before to 24 hours after the receipt time.
  Name match is loose (titles like Mama are ignored); amounts must match exactly.
- **Reminders** go to the owner from 9am Lagos time on the due date. Casha never messages customers.
- **Weeks** start on Monday. Hand-recorded paid sales are marked "your word" unless Paystack confirmed them.

## Not done yet / check before going live

- **Test transfer event.** Confirm in Paystack test mode that paying the test account from
  Paystack's demo bank fires `charge.success` with `authorization.receiver_bank_account_number`.
  Casha routes on that field. Keep `/sim_credit` as a backup while filming.
- **Live mode** needs Casha registered as a business and approved by Paystack. Ask Paystack
  whether per-shop accounts split to each vendor's own bank account are allowed for your category,
  and whether customer BVN checks apply. Splitting to vendor subaccounts is not built yet.
- **Costs to vendors:** Paystack charges 1% per payment, capped at ₦300, and pays out the next working day.
- **Not built:** pay links per order, WhatsApp, Monnify for same-day payout, reading the NIP
  session ID on receipts.
- The Docker image was written but not built in my sandbox; Railway builds it.
- Before deploying to Railway, stop any copy of the bot running elsewhere with the same token:
  Telegram only allows one long-polling client per bot.

## Project layout

```
src/
  index.ts             start-up: config, database, bot, Paystack, reminders, web server
  paystack/client.ts   Paystack customer and dedicated account calls
  server.ts            /health and the Paystack webhook
  feed/                webhook routing, receipt matcher, /sim_credit
  engine/              conversation logic and state
  ai/                  AI backends, prompts, schemas, rule parser, language detection
  db/                  SQLite schema, upgrades and queries
  bot/  charts/  export/  i18n/  media/  domain/  security/
scripts/cli.ts         terminal chat
scripts/seed-demo.ts   sample sales for the demo chart
test/                  vitest suites (AI and Paystack stubbed)
docs/DEMO_SCRIPT.md    the 2-minute video plan
```
