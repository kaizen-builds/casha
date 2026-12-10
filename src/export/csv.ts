import type { Repo } from '../db/repo.js';

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Stop spreadsheet formula injection from customer names and items.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

const naira = (kobo: number | null) => (kobo === null ? '' : (kobo / 100).toFixed(2));

/** Builds CSV files for every record type in a shop. */
export function exportShopCsv(repo: Repo, shopId: number): { filename: string; content: Buffer }[] {
  const sales = repo.allSales(shopId);
  const checks = repo.allChecks(shopId);
  const payments = repo.allDebtPayments(shopId);
  const debtors = repo.debtors(shopId);
  return [
    {
      filename: 'casha-sales.csv',
      content: Buffer.from(
        toCsv(
          ['sale_id', 'created_at_utc', 'customer', 'items', 'amount_ngn', 'status', 'verified_in_feed', 'due_date', 'payment_check_id'],
          sales.map((s) => [s.id, s.created_at, s.customer_name, s.items, naira(s.amount_kobo), s.status, s.verified ? 'yes' : 'no', s.due_date, s.check_id]),
        ),
      ),
    },
    {
      filename: 'casha-payment-checks.csv',
      content: Buffer.from(
        toCsv(
          ['check_id', 'created_at_utc', 'input', 'sender_on_receipt', 'amount_on_receipt_ngn', 'bank', 'reference', 'receipt_time', 'verdict', 'feed_credit_id', 'sale_id', 'flags'],
          checks.map((c) => [c.id, c.created_at, c.input_type, c.sender_name, naira(c.amount_kobo), c.bank, c.reference, c.receipt_time, c.verdict, c.credit_id, c.sale_id, c.flags_json]),
        ),
      ),
    },
    {
      filename: 'casha-debts.csv',
      content: Buffer.from(
        toCsv(
          ['type', 'id', 'date_utc_or_due', 'customer', 'amount_ngn', 'seen_in_feed'],
          [
            ...payments.map((p) => ['payment', p.id, p.created_at, p.customer_name, naira(p.amount_kobo), p.credit_id ? 'yes' : 'no']),
            ...debtors.map((d) => ['still_owed', d.customer_id, d.next_due, d.name, naira(d.owed_kobo), '']),
          ],
        ),
      ),
    },
  ];
}
