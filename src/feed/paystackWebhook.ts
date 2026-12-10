import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CreditRow, Repo } from '../db/repo.js';

/**
 * Paystack is Casha's source of truth: when a customer transfers into a shop's Casha account,
 * Paystack sends a signed charge.success event, and that event is the proof the money landed.
 * Paystack signs each body with HMAC-SHA512 using your secret key, in the x-paystack-signature header.
 */
export function verifyPaystackSignature(rawBody: Buffer, signature: string | undefined, secretKey: string): boolean {
  if (!signature || !/^[0-9a-f]+$/i.test(signature)) return false;
  const expected = createHmac('sha512', secretKey).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signature, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface FeedCredit {
  amountKobo: number;
  senderName: string;
  bank?: string;
  reference?: string;
  receivedAt?: string;
  narration?: string;
  /** The shop's account number the money went into (dedicated account transfers). */
  receiverAccount?: string;
  customerCode?: string;
}

interface PaystackEvent {
  event?: string;
  data?: {
    amount?: number;
    currency?: string;
    reference?: string;
    paid_at?: string;
    status?: string;
    channel?: string;
    customer?: { first_name?: string | null; last_name?: string | null; email?: string | null; customer_code?: string | null };
    authorization?: {
      sender_name?: string | null;
      sender_bank?: string | null;
      narration?: string | null;
      receiver_bank_account_number?: string | null;
      account_name?: string | null;
    };
  };
}

/** Maps a successful Paystack charge (a transfer into a dedicated account) to a feed credit. */
export function paystackEventToCredit(body: unknown): FeedCredit | null {
  const ev = body as PaystackEvent;
  if (ev?.event !== 'charge.success' || !ev.data || ev.data.status !== 'success') return null;
  const d = ev.data;
  if (!d.amount || d.amount <= 0 || (d.currency && d.currency !== 'NGN')) return null;
  const auth = d.authorization ?? {};
  return {
    amountKobo: d.amount, // Paystack amounts are already in kobo
    // The shop owner is Paystack's "customer" on a dedicated account, so the payer's name comes from authorization.
    senderName: (auth.sender_name || auth.account_name || 'UNKNOWN SENDER').toUpperCase(),
    bank: auth.sender_bank ?? undefined,
    reference: d.reference,
    receivedAt: d.paid_at,
    narration: auth.narration ?? undefined,
    receiverAccount: auth.receiver_bank_account_number ?? undefined,
    customerCode: d.customer?.customer_code ?? undefined,
  };
}

export type WebhookOutcome =
  | { kind: 'stored'; credit: CreditRow }
  | { kind: 'duplicate'; credit: CreditRow }
  | { kind: 'ignored'; reason: string };

/**
 * Stores a charge.success against the shop that owns the receiving account (or the Paystack customer),
 * once per Paystack reference. Anything else is acknowledged and ignored.
 */
export function storePaystackEvent(
  repo: Repo,
  body: unknown,
  opts: { source?: 'paystack' | 'sim'; fallbackShopId?: number } = {},
): WebhookOutcome {
  const credit = paystackEventToCredit(body);
  if (!credit) return { kind: 'ignored', reason: 'not a successful NGN charge' };
  // The receiving account number decides; the Paystack customer is only used when the event has no account number.
  // fallbackShopId is only for /sim_credit on a shop that has no Casha account number yet.
  const shop = credit.receiverAccount
    ? repo.shopByAccountNumber(credit.receiverAccount)
    : credit.customerCode
      ? repo.shopByPaystackCustomer(credit.customerCode)
      : opts.fallbackShopId !== undefined
        ? repo.getShop(opts.fallbackShopId)
        : undefined;
  if (!shop) return { kind: 'ignored', reason: 'no shop owns that account' };
  const { credit: row, isNew } = repo.addCreditOnce({
    shopId: shop.id,
    amountKobo: credit.amountKobo,
    senderName: credit.senderName,
    bank: credit.bank,
    reference: credit.reference,
    narration: credit.narration,
    receivedAt: credit.receivedAt,
    source: opts.source ?? 'paystack',
  });
  return isNew ? { kind: 'stored', credit: row } : { kind: 'duplicate', credit: row };
}

/**
 * Builds a Paystack-shaped charge.success body for the /sim_credit demo command, so a fake credit
 * goes through exactly the same parsing, routing, idempotency and announcement as a real webhook.
 */
export function simulatedChargeSuccess(input: {
  amountKobo: number;
  senderName: string;
  bank?: string;
  reference: string;
  paidAt: string;
  receiverAccount?: string | null;
}): unknown {
  return {
    event: 'charge.success',
    data: {
      amount: input.amountKobo,
      currency: 'NGN',
      reference: input.reference,
      paid_at: input.paidAt,
      status: 'success',
      channel: 'dedicated_nuban',
      authorization: {
        sender_name: input.senderName,
        sender_bank: input.bank ?? null,
        narration: 'Casha test credit',
        receiver_bank_account_number: input.receiverAccount ?? null,
      },
    },
  };
}
