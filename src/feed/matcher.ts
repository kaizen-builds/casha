import type { CreditRow, Repo } from '../db/repo.js';
import { namesMatch } from '../domain/names.js';

/** What the vendor showed us: read from a receipt photo, a forwarded SMS, or a voice note. */
export interface Evidence {
  amountKobo?: number;
  senderName?: string;
  bank?: string;
  reference?: string;
  receiptTime?: Date;
  /** Hints from the AI about editing or forgery. Never decide the verdict on their own. */
  suspiciousSigns?: string[];
}

export type Verdict =
  | 'matched'
  | 'not_found'
  | 'amount_mismatch'
  | 'name_mismatch'
  | 'duplicate_receipt'
  | 'already_claimed'
  | 'needs_amount';

export interface MatchResult {
  verdict: Verdict;
  /** The credit to claim when verdict is matched. */
  credit?: CreditRow;
  /** For mismatches: the nearest credit we did see, so the vendor knows what really arrived. */
  nearest?: CreditRow;
  /** For duplicate_receipt: when the receipt was first used. */
  firstUsedAt?: string;
}

export type FlagCode = 'future_time' | 'odd_reference' | 'ai_sign';
export interface Flag {
  code: FlagCode;
  detail?: string;
}

export const MATCH_WINDOW = {
  /** Without a readable receipt time, look at credits from the last 48 hours. */
  noTimeLookbackMs: 48 * 3600_000,
  /** With a receipt time, allow the credit to land 30 minutes before (clock drift) to 24 hours after. */
  beforeReceiptMs: 30 * 60_000,
  afterReceiptMs: 24 * 3600_000,
  /** A receipt time more than 5 minutes in the future is a red flag. */
  futureToleranceMs: 5 * 60_000,
};

/** Signs that a receipt may be fake. These are only flags: the feed is the real proof. */
export function fakeReceiptFlags(ev: Evidence, now: Date): Flag[] {
  const flags: Flag[] = [];
  if (ev.receiptTime && ev.receiptTime.getTime() > now.getTime() + MATCH_WINDOW.futureToleranceMs) flags.push({ code: 'future_time' });
  if (ev.reference) {
    const r = ev.reference.trim();
    const odd = r.length < 8 || r.length > 40 || /[^A-Za-z0-9\-_/]/.test(r) || /^(\d)\1+$/.test(r);
    if (odd) flags.push({ code: 'odd_reference' });
  }
  for (const s of ev.suspiciousSigns ?? []) if (s.trim()) flags.push({ code: 'ai_sign', detail: s.trim() });
  return flags;
}

function closest(credits: CreditRow[], t: Date | undefined): CreditRow | undefined {
  if (credits.length === 0) return undefined;
  if (!t) return credits[0];
  return [...credits].sort(
    (a, b) => Math.abs(Date.parse(a.received_at) - t.getTime()) - Math.abs(Date.parse(b.received_at) - t.getTime()),
  )[0];
}

/**
 * Decides whether the money on a receipt really arrived, using only the payments feed.
 * It does not claim anything; the caller claims the credit atomically after saving the check.
 */
export function matchEvidence(repo: Repo, shopId: number, ev: Evidence, now: Date, excludeCheckId?: number): MatchResult {
  if (ev.reference) {
    const used = repo.matchedCheckByReference(shopId, ev.reference, excludeCheckId);
    if (used) return { verdict: 'duplicate_receipt', firstUsedAt: used.created_at };
  }

  const byRef = ev.reference ? repo.creditByReference(shopId, ev.reference) : undefined;
  if (byRef) {
    if (ev.amountKobo && ev.amountKobo !== byRef.amount_kobo) return { verdict: 'amount_mismatch', nearest: byRef };
    if (byRef.claimed_check_id) return { verdict: 'already_claimed', nearest: byRef };
    return { verdict: 'matched', credit: byRef };
  }

  if (!ev.amountKobo) return { verdict: 'needs_amount' };

  const t = ev.receiptTime && ev.receiptTime.getTime() <= now.getTime() + MATCH_WINDOW.futureToleranceMs ? ev.receiptTime : undefined;
  const from = t ? new Date(t.getTime() - MATCH_WINDOW.beforeReceiptMs) : new Date(now.getTime() - MATCH_WINDOW.noTimeLookbackMs);
  const to = t ? new Date(Math.min(now.getTime(), t.getTime() + MATCH_WINDOW.afterReceiptMs)) : now;
  const credits = repo.creditsBetween(shopId, from.toISOString(), to.toISOString());

  const nameOk = (c: CreditRow) => !ev.senderName || namesMatch(ev.senderName, c.sender_name);
  const exact = credits.filter((c) => c.amount_kobo === ev.amountKobo);
  const exactNamed = exact.filter(nameOk);

  const free = exactNamed.filter((c) => !c.claimed_check_id);
  if (free.length) return { verdict: 'matched', credit: closest(free, t) };
  if (exactNamed.length) return { verdict: 'already_claimed', nearest: closest(exactNamed, t) };

  const exactFree = exact.filter((c) => !c.claimed_check_id);
  if (exactFree.length) return { verdict: 'name_mismatch', nearest: closest(exactFree, t) };

  const sameSender = ev.senderName ? credits.filter((c) => namesMatch(ev.senderName, c.sender_name)) : [];
  if (sameSender.length) {
    const unclaimed = sameSender.filter((c) => !c.claimed_check_id);
    return { verdict: 'amount_mismatch', nearest: closest(unclaimed.length ? unclaimed : sameSender, t) };
  }
  return { verdict: 'not_found' };
}

/** Credits from a sender over the last 7 days, used to answer "I sent too much, send back the extra". */
export function recentCreditsFrom(repo: Repo, shopId: number, senderName: string, now: Date): CreditRow[] {
  const from = new Date(now.getTime() - 7 * 24 * 3600_000);
  return repo.creditsBetween(shopId, from.toISOString(), now.toISOString()).filter((c) => namesMatch(senderName, c.sender_name));
}
