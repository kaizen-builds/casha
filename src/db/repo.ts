import type { DB } from './database.js';
import { nameKey } from '../domain/names.js';

export type Role = 'owner' | 'staff';
export type LangPref = 'auto' | 'pcm';
export type Lang = 'en' | 'pcm';

export interface UserRow {
  id: number;
  first_name: string | null;
  shop_id: number | null;
  role: Role | null;
  language_pref: LangPref;
  last_language: Lang;
  unlocked_until: string | null;
  pin_failures: number;
  locked_until: string | null;
}

export interface ShopRow {
  id: number;
  name: string;
  owner_user_id: number;
  pin_hash: string | null;
  staff_invite_code: string | null;
  owner_phone: string | null;
  paystack_customer_code: string | null;
  paystack_customer_id: number | null;
  account_number: string | null;
  account_bank: string | null;
  account_name: string | null;
}

export interface CreditRow {
  id: number;
  shop_id: number;
  amount_kobo: number;
  sender_name: string;
  bank: string | null;
  reference: string | null;
  narration: string | null;
  source: string;
  received_at: string;
  claimed_check_id: number | null;
}

export interface CheckRow {
  id: number;
  shop_id: number;
  checked_by: number;
  input_type: string;
  amount_kobo: number | null;
  sender_name: string | null;
  bank: string | null;
  reference: string | null;
  receipt_time: string | null;
  verdict: string;
  credit_id: number | null;
  sale_id: number | null;
  flags_json: string;
  created_at: string;
}

export interface CustomerRow {
  id: number;
  shop_id: number;
  name: string;
}

export interface SaleRow {
  id: number;
  shop_id: number;
  customer_id: number | null;
  items: string | null;
  amount_kobo: number;
  status: 'paid' | 'credit';
  verified: number;
  due_date: string | null;
  check_id: number | null;
  created_by: number;
  created_at: string;
  deleted_at: string | null;
}

export interface DebtorRow {
  customer_id: number;
  name: string;
  owed_kobo: number;
  next_due: string | null;
}

export class Repo {
  constructor(
    readonly db: DB,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private ts(): string {
    return this.now().toISOString();
  }

  tx<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  // ---------- users & shops ----------

  getUser(id: number): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  }

  ensureUser(id: number, firstName?: string): UserRow {
    this.db
      .prepare(
        `INSERT INTO users (id, first_name, created_at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET first_name = COALESCE(excluded.first_name, users.first_name)`,
      )
      .run(id, firstName ?? null, this.ts());
    return this.getUser(id)!;
  }

  setUserLanguage(id: number, patch: { pref?: LangPref; last?: Lang }): void {
    if (patch.pref) this.db.prepare('UPDATE users SET language_pref = ? WHERE id = ?').run(patch.pref, id);
    if (patch.last) this.db.prepare('UPDATE users SET last_language = ? WHERE id = ?').run(patch.last, id);
  }

  setUnlock(id: number, until: string | null): void {
    this.db.prepare('UPDATE users SET unlocked_until = ?, pin_failures = 0, locked_until = NULL WHERE id = ?').run(until, id);
  }

  recordPinFailure(id: number, lockUntilIfMax: string, max: number): { failures: number; locked: boolean } {
    return this.tx(() => {
      const u = this.getUser(id)!;
      const failures = u.pin_failures + 1;
      const locked = failures >= max;
      this.db
        .prepare('UPDATE users SET pin_failures = ?, locked_until = ? WHERE id = ?')
        .run(locked ? 0 : failures, locked ? lockUntilIfMax : u.locked_until, id);
      return { failures, locked };
    });
  }

  createShop(ownerId: number, name: string): ShopRow {
    return this.tx(() => {
      const info = this.db
        .prepare('INSERT INTO shops (name, owner_user_id, created_at) VALUES (?, ?, ?)')
        .run(name, ownerId, this.ts());
      const shopId = Number(info.lastInsertRowid);
      this.db.prepare("UPDATE users SET shop_id = ?, role = 'owner' WHERE id = ?").run(shopId, ownerId);
      return this.getShop(shopId)!;
    });
  }

  getShop(id: number): ShopRow | undefined {
    return this.db.prepare('SELECT * FROM shops WHERE id = ?').get(id) as ShopRow | undefined;
  }

  setShopPin(shopId: number, pinHash: string): void {
    this.db.prepare('UPDATE shops SET pin_hash = ? WHERE id = ?').run(pinHash, shopId);
  }

  setShopPhone(shopId: number, phone: string): void {
    this.db.prepare('UPDATE shops SET owner_phone = ? WHERE id = ?').run(phone, shopId);
  }

  setShopPaystackCustomer(shopId: number, code: string, id: number | null): void {
    this.db.prepare('UPDATE shops SET paystack_customer_code = ?, paystack_customer_id = ? WHERE id = ?').run(code, id, shopId);
  }

  setShopAccount(shopId: number, a: { number: string; bank: string; name: string }): void {
    this.db.prepare('UPDATE shops SET account_number = ?, account_bank = ?, account_name = ? WHERE id = ?').run(a.number, a.bank, a.name, shopId);
  }

  shopByAccountNumber(accountNumber: string): ShopRow | undefined {
    return this.db.prepare('SELECT * FROM shops WHERE account_number = ?').get(accountNumber) as ShopRow | undefined;
  }

  shopByPaystackCustomer(code: string): ShopRow | undefined {
    return this.db.prepare('SELECT * FROM shops WHERE paystack_customer_code = ?').get(code) as ShopRow | undefined;
  }

  setInviteCode(shopId: number, code: string): void {
    this.db.prepare('UPDATE shops SET staff_invite_code = ? WHERE id = ?').run(code, shopId);
  }

  shopByInvite(code: string): ShopRow | undefined {
    return this.db.prepare('SELECT * FROM shops WHERE staff_invite_code = ?').get(code) as ShopRow | undefined;
  }

  joinShopAsStaff(userId: number, shopId: number): void {
    this.db.prepare("UPDATE users SET shop_id = ?, role = 'staff' WHERE id = ?").run(shopId, userId);
  }

  listStaff(shopId: number): UserRow[] {
    return this.db.prepare("SELECT * FROM users WHERE shop_id = ? AND role = 'staff' ORDER BY created_at").all(shopId) as UserRow[];
  }

  removeStaff(shopId: number, userId: number): boolean {
    const info = this.db
      .prepare("UPDATE users SET shop_id = NULL, role = NULL WHERE id = ? AND shop_id = ? AND role = 'staff'")
      .run(userId, shopId);
    return info.changes > 0;
  }

  allShops(): ShopRow[] {
    return this.db.prepare('SELECT * FROM shops WHERE pin_hash IS NOT NULL').all() as ShopRow[];
  }

  // ---------- conversation state ----------

  getState<T>(userId: number): T | undefined {
    const row = this.db.prepare('SELECT state_json FROM states WHERE user_id = ?').get(userId) as { state_json: string } | undefined;
    return row ? (JSON.parse(row.state_json) as T) : undefined;
  }

  setState(userId: number, state: unknown): void {
    this.db
      .prepare(
        `INSERT INTO states (user_id, state_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
      )
      .run(userId, JSON.stringify(state), this.ts());
  }

  // ---------- payments feed ----------

  addCredit(c: {
    shopId: number;
    amountKobo: number;
    senderName: string;
    bank?: string | null;
    reference?: string | null;
    narration?: string | null;
    source: string;
    receivedAt?: string;
  }): CreditRow {
    const info = this.db
      .prepare(
        `INSERT INTO credits (shop_id, amount_kobo, sender_name, bank, reference, narration, source, received_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        c.shopId,
        c.amountKobo,
        c.senderName,
        c.bank ?? null,
        c.reference ?? null,
        c.narration ?? null,
        c.source,
        c.receivedAt ?? this.ts(),
        this.ts(),
      );
    return this.getCredit(Number(info.lastInsertRowid))!;
  }

  /**
   * Stores a credit unless the same provider reference is already stored for this shop.
   * Paystack retries webhooks, so the same event can arrive more than once.
   */
  addCreditOnce(c: Parameters<Repo['addCredit']>[0]): { credit: CreditRow; isNew: boolean } {
    if (c.reference) {
      const existing = this.db
        .prepare('SELECT * FROM credits WHERE shop_id = ? AND source = ? AND reference = ?')
        .get(c.shopId, c.source, c.reference) as CreditRow | undefined;
      if (existing) return { credit: existing, isNew: false };
    }
    return { credit: this.addCredit(c), isNew: true };
  }

  getCredit(id: number): CreditRow | undefined {
    return this.db.prepare('SELECT * FROM credits WHERE id = ?').get(id) as CreditRow | undefined;
  }

  creditsBetween(shopId: number, fromIso: string, toIso: string): CreditRow[] {
    return this.db
      .prepare('SELECT * FROM credits WHERE shop_id = ? AND received_at >= ? AND received_at <= ? ORDER BY received_at DESC')
      .all(shopId, fromIso, toIso) as CreditRow[];
  }

  creditByReference(shopId: number, reference: string): CreditRow | undefined {
    return this.db
      .prepare('SELECT * FROM credits WHERE shop_id = ? AND lower(reference) = lower(?) ORDER BY id DESC LIMIT 1')
      .get(shopId, reference) as CreditRow | undefined;
  }

  /** Atomically claims a credit for one check. Returns false if someone already claimed it. */
  claimCredit(creditId: number, checkId: number): boolean {
    const info = this.db
      .prepare('UPDATE credits SET claimed_check_id = ? WHERE id = ? AND claimed_check_id IS NULL')
      .run(checkId, creditId);
    return info.changes === 1;
  }

  // ---------- receipt checks ----------

  insertCheck(c: Omit<CheckRow, 'id' | 'created_at' | 'sale_id'>): CheckRow {
    const info = this.db
      .prepare(
        `INSERT INTO receipts_checked (shop_id, checked_by, input_type, amount_kobo, sender_name, bank, reference, receipt_time,
           verdict, credit_id, flags_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        c.shop_id,
        c.checked_by,
        c.input_type,
        c.amount_kobo,
        c.sender_name,
        c.bank,
        c.reference,
        c.receipt_time,
        c.verdict,
        c.credit_id,
        c.flags_json,
        this.ts(),
      );
    return this.getCheck(Number(info.lastInsertRowid))!;
  }

  getCheck(id: number): CheckRow | undefined {
    return this.db.prepare('SELECT * FROM receipts_checked WHERE id = ?').get(id) as CheckRow | undefined;
  }

  updateCheck(id: number, patch: { verdict?: string; credit_id?: number | null; sale_id?: number | null; flags_json?: string }): void {
    const cur = this.getCheck(id)!;
    this.db
      .prepare('UPDATE receipts_checked SET verdict = ?, credit_id = ?, sale_id = ?, flags_json = ? WHERE id = ?')
      .run(
        patch.verdict ?? cur.verdict,
        patch.credit_id !== undefined ? patch.credit_id : cur.credit_id,
        patch.sale_id !== undefined ? patch.sale_id : cur.sale_id,
        patch.flags_json ?? cur.flags_json,
        id,
      );
  }

  /** A previous check of the same receipt reference that already matched money. */
  matchedCheckByReference(shopId: number, reference: string, excludeId?: number): CheckRow | undefined {
    return this.db
      .prepare(
        `SELECT * FROM receipts_checked WHERE shop_id = ? AND lower(reference) = lower(?) AND verdict = 'matched'
         AND id != ? ORDER BY id LIMIT 1`,
      )
      .get(shopId, reference, excludeId ?? -1) as CheckRow | undefined;
  }

  checksBetween(shopId: number, fromIso: string, toIso: string): CheckRow[] {
    return this.db
      .prepare('SELECT * FROM receipts_checked WHERE shop_id = ? AND created_at >= ? AND created_at < ? ORDER BY id')
      .all(shopId, fromIso, toIso) as CheckRow[];
  }

  allChecks(shopId: number): CheckRow[] {
    return this.db.prepare('SELECT * FROM receipts_checked WHERE shop_id = ? ORDER BY id').all(shopId) as CheckRow[];
  }

  // ---------- customers ----------

  findCustomer(shopId: number, name: string): CustomerRow | undefined {
    return this.db
      .prepare('SELECT id, shop_id, name FROM customers WHERE shop_id = ? AND name_key = ?')
      .get(shopId, nameKey(name)) as CustomerRow | undefined;
  }

  ensureCustomer(shopId: number, name: string): CustomerRow {
    const existing = this.findCustomer(shopId, name);
    if (existing) return existing;
    const info = this.db
      .prepare('INSERT INTO customers (shop_id, name, name_key, created_at) VALUES (?, ?, ?, ?)')
      .run(shopId, name.trim(), nameKey(name), this.ts());
    return { id: Number(info.lastInsertRowid), shop_id: shopId, name: name.trim() };
  }

  listCustomers(shopId: number): CustomerRow[] {
    return this.db.prepare('SELECT id, shop_id, name FROM customers WHERE shop_id = ? ORDER BY name').all(shopId) as CustomerRow[];
  }

  getCustomer(id: number): CustomerRow | undefined {
    return this.db.prepare('SELECT id, shop_id, name FROM customers WHERE id = ?').get(id) as CustomerRow | undefined;
  }

  // ---------- sales & debts ----------

  insertSale(s: {
    shopId: number;
    customerId: number | null;
    items: string | null;
    amountKobo: number;
    status: 'paid' | 'credit';
    verified: boolean;
    dueDate: string | null;
    checkId: number | null;
    createdBy: number;
  }): SaleRow {
    const info = this.db
      .prepare(
        `INSERT INTO sales (shop_id, customer_id, items, amount_kobo, status, verified, due_date, check_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        s.shopId,
        s.customerId,
        s.items,
        s.amountKobo,
        s.status,
        s.verified ? 1 : 0,
        s.dueDate,
        s.checkId,
        s.createdBy,
        this.ts(),
      );
    return this.getSale(Number(info.lastInsertRowid))!;
  }

  getSale(id: number): SaleRow | undefined {
    return this.db.prepare('SELECT * FROM sales WHERE id = ?').get(id) as SaleRow | undefined;
  }

  setSaleItems(id: number, items: string): void {
    this.db.prepare('UPDATE sales SET items = ? WHERE id = ?').run(items, id);
  }

  deleteSale(shopId: number, id: number): boolean {
    const info = this.db
      .prepare('UPDATE sales SET deleted_at = ? WHERE id = ? AND shop_id = ? AND deleted_at IS NULL')
      .run(this.ts(), id, shopId);
    return info.changes === 1;
  }

  salesBetween(shopId: number, fromIso: string, toIso: string): SaleRow[] {
    return this.db
      .prepare('SELECT * FROM sales WHERE shop_id = ? AND deleted_at IS NULL AND created_at >= ? AND created_at < ? ORDER BY id')
      .all(shopId, fromIso, toIso) as SaleRow[];
  }

  allSales(shopId: number): (SaleRow & { customer_name: string | null })[] {
    return this.db
      .prepare(
        `SELECT s.*, c.name AS customer_name FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
         WHERE s.shop_id = ? AND s.deleted_at IS NULL ORDER BY s.id`,
      )
      .all(shopId) as (SaleRow & { customer_name: string | null })[];
  }

  insertDebtPayment(p: { shopId: number; customerId: number; amountKobo: number; creditId: number | null; createdBy: number }): number {
    const info = this.db
      .prepare(
        'INSERT INTO debt_payments (shop_id, customer_id, amount_kobo, credit_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(p.shopId, p.customerId, p.amountKobo, p.creditId, p.createdBy, this.ts());
    return Number(info.lastInsertRowid);
  }

  allDebtPayments(shopId: number): { id: number; customer_name: string; amount_kobo: number; credit_id: number | null; created_at: string }[] {
    return this.db
      .prepare(
        `SELECT p.id, c.name AS customer_name, p.amount_kobo, p.credit_id, p.created_at FROM debt_payments p
         JOIN customers c ON c.id = p.customer_id WHERE p.shop_id = ? AND p.deleted_at IS NULL ORDER BY p.id`,
      )
      .all(shopId) as { id: number; customer_name: string; amount_kobo: number; credit_id: number | null; created_at: string }[];
  }

  debtPaymentsBetween(shopId: number, fromIso: string, toIso: string): { amount_kobo: number; created_at: string }[] {
    return this.db
      .prepare('SELECT amount_kobo, created_at FROM debt_payments WHERE shop_id = ? AND deleted_at IS NULL AND created_at >= ? AND created_at < ?')
      .all(shopId, fromIso, toIso) as { amount_kobo: number; created_at: string }[];
  }

  creditSalesFor(customerId: number): SaleRow[] {
    return this.db
      .prepare("SELECT * FROM sales WHERE customer_id = ? AND status = 'credit' AND deleted_at IS NULL ORDER BY COALESCE(due_date, '9999-12-31'), id")
      .all(customerId) as SaleRow[];
  }

  paidTowardDebt(customerId: number): number {
    const row = this.db
      .prepare('SELECT COALESCE(SUM(amount_kobo), 0) AS total FROM debt_payments WHERE customer_id = ? AND deleted_at IS NULL')
      .get(customerId) as { total: number };
    return row.total;
  }

  /**
   * Outstanding balance per customer. Payments are applied oldest-due first, so next_due is the due date
   * of the earliest credit sale that is not fully paid yet.
   */
  debtors(shopId: number): DebtorRow[] {
    const out: DebtorRow[] = [];
    for (const c of this.listCustomers(shopId)) {
      const d = this.debtFor(c.id);
      if (d.owedKobo > 0) out.push({ customer_id: c.id, name: c.name, owed_kobo: d.owedKobo, next_due: d.nextDue });
    }
    return out.sort((a, b) => (a.next_due ?? '9999').localeCompare(b.next_due ?? '9999') || b.owed_kobo - a.owed_kobo);
  }

  debtFor(customerId: number): { owedKobo: number; nextDue: string | null; openSales: SaleRow[] } {
    let paid = this.paidTowardDebt(customerId);
    const open: SaleRow[] = [];
    let owed = 0;
    for (const s of this.creditSalesFor(customerId)) {
      const covered = Math.min(paid, s.amount_kobo);
      paid -= covered;
      const left = s.amount_kobo - covered;
      if (left > 0) {
        owed += left;
        open.push({ ...s, amount_kobo: left });
      }
    }
    return { owedKobo: owed, nextDue: open.find((s) => s.due_date)?.due_date ?? null, openSales: open };
  }

  markReminded(saleId: number, localDate: string): boolean {
    const info = this.db.prepare('INSERT OR IGNORE INTO reminders_sent (sale_id, local_date) VALUES (?, ?)').run(saleId, localDate);
    return info.changes === 1;
  }
}
