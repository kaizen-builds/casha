import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Seam for a live payments feed. Paystack signs each webhook body with HMAC-SHA512 using your
 * secret key, in the x-paystack-signature header. Not exercised against live Paystack yet.
 */
export function verifyPaystackSignature(rawBody: Buffer, signature: string | undefined, secretKey: string): boolean {
  if (!signature) return false;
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
}

interface PaystackEvent {
  event?: string;
  data?: {
    amount?: number;
    currency?: string;
    reference?: string;
    paid_at?: string;
    status?: string;
    customer?: { first_name?: string | null; last_name?: string | null; email?: string | null };
    authorization?: { sender_name?: string | null; sender_bank?: string | null; narration?: string | null };
  };
}

/** Maps a successful Paystack charge (including transfers into a dedicated account) to a feed credit. */
export function paystackEventToCredit(body: unknown): FeedCredit | null {
  const ev = body as PaystackEvent;
  if (ev?.event !== 'charge.success' || !ev.data || ev.data.status !== 'success') return null;
  const d = ev.data;
  if (!d.amount || d.amount <= 0 || (d.currency && d.currency !== 'NGN')) return null;
  const customerName = [d.customer?.first_name, d.customer?.last_name].filter(Boolean).join(' ');
  return {
    amountKobo: d.amount, // Paystack amounts are already in kobo
    senderName: (d.authorization?.sender_name || customerName || d.customer?.email || 'UNKNOWN SENDER').toUpperCase(),
    bank: d.authorization?.sender_bank ?? undefined,
    reference: d.reference,
    receivedAt: d.paid_at,
    narration: d.authorization?.narration ?? undefined,
  };
}
