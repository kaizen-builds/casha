import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = Database.Database;

// All timestamps are ISO-8601 UTC strings. All money is integer kobo.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS shops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  owner_user_id INTEGER NOT NULL,
  pin_hash TEXT,
  staff_invite_code TEXT UNIQUE,
  created_at TEXT NOT NULL
  -- Paystack account columns (owner_phone, paystack_customer_code, paystack_customer_id,
  -- account_number, account_bank, account_name) are added by migrate() below.
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,                  -- Telegram user id (also the private chat id)
  first_name TEXT,
  shop_id INTEGER REFERENCES shops(id),
  role TEXT,                               -- owner | staff
  language_pref TEXT NOT NULL DEFAULT 'auto', -- auto | pcm
  last_language TEXT NOT NULL DEFAULT 'en',   -- en | pcm
  unlocked_until TEXT,                     -- PIN unlock window for totals, export and delete
  pin_failures INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL
);

-- The payments feed: money that actually arrived. Source of truth for every check.
CREATE TABLE IF NOT EXISTS credits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
  sender_name TEXT NOT NULL,
  bank TEXT,
  reference TEXT,
  narration TEXT,
  source TEXT NOT NULL,                    -- sim | paystack
  received_at TEXT NOT NULL,
  claimed_check_id INTEGER,                -- set once; a credit can only be claimed one time
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_credits_shop_time ON credits(shop_id, received_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_credits_source_ref ON credits(shop_id, source, reference) WHERE reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS receipts_checked (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  checked_by INTEGER NOT NULL,
  input_type TEXT NOT NULL,                -- photo | text | voice
  amount_kobo INTEGER,
  sender_name TEXT,
  bank TEXT,
  reference TEXT,
  receipt_time TEXT,
  verdict TEXT NOT NULL,                   -- matched | not_found | amount_mismatch | name_mismatch | duplicate_receipt | already_claimed | unreadable
  credit_id INTEGER REFERENCES credits(id),
  sale_id INTEGER,
  flags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checks_shop_ref ON receipts_checked(shop_id, reference);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (shop_id, name_key)
);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  customer_id INTEGER REFERENCES customers(id),
  items TEXT,
  amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
  status TEXT NOT NULL,                    -- paid | credit
  verified INTEGER NOT NULL DEFAULT 0,     -- 1 when backed by a matched credit in the feed
  due_date TEXT,                           -- YYYY-MM-DD in the shop's time zone, for credit sales
  check_id INTEGER REFERENCES receipts_checked(id),
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sales_shop_time ON sales(shop_id, created_at);

CREATE TABLE IF NOT EXISTS debt_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
  credit_id INTEGER REFERENCES credits(id), -- set when the payment matched a credit in the feed
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS reminders_sent (
  sale_id INTEGER NOT NULL,
  local_date TEXT NOT NULL,
  PRIMARY KEY (sale_id, local_date)
);

CREATE TABLE IF NOT EXISTS states (
  user_id INTEGER PRIMARY KEY,
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export function openDatabase(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** Adds columns that later versions introduced, so an existing database keeps working after an upgrade. */
function migrate(db: DB): void {
  const shopColumns: Record<string, string> = {
    owner_phone: 'TEXT',
    paystack_customer_code: 'TEXT',
    paystack_customer_id: 'INTEGER',
    account_number: 'TEXT',
    account_bank: 'TEXT',
    account_name: 'TEXT',
  };
  const have = new Set((db.prepare('PRAGMA table_info(shops)').all() as { name: string }[]).map((c) => c.name));
  for (const [col, type] of Object.entries(shopColumns)) {
    if (!have.has(col)) db.exec(`ALTER TABLE shops ADD COLUMN ${col} ${type}`);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_shops_account ON shops(account_number) WHERE account_number IS NOT NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_shops_customer ON shops(paystack_customer_code)');
}
