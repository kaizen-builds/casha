import type { TextIntent } from './schemas.js';
import { detectLanguage } from './language.js';
import { findBank } from '../domain/banks.js';

const NAME = "([A-Za-z][A-Za-z'.-]*(?:\\s+[A-Za-z][A-Za-z'.-]*){0,2}?)";
const AMOUNT = '(₦?\\s?\\d[\\d,]*(?:\\.\\d+)?\\s*(?:k|m|thousand|naira)?)';

function base(text: string): TextIntent {
  return {
    intent: 'unknown',
    language: detectLanguage(text),
    customer_name: undefined,
    amount: undefined,
    bank: undefined,
    reference: undefined,
    time: undefined,
    items: undefined,
    paid: undefined,
    due: undefined,
    period: undefined,
    clarification: undefined,
  };
}

function period(t: string): 'today' | 'week' | 'month' {
  if (/\bmonth\b/.test(t)) return 'month';
  if (/\bweek\b/.test(t)) return 'week';
  return 'today';
}

/**
 * Deterministic fallback for when every AI backend is down. It understands the common phrasings
 * from the spec; anything else becomes "unknown" so Casha asks instead of guessing.
 */
export function ruleParse(text: string): TextIntent {
  const out = base(text);
  const t = text.toLowerCase().trim();

  if (/\b(who|which people|wetin people)\b.*\b(owe|owing|debt)/.test(t) || /\bdebtors?\b/.test(t)) return { ...out, intent: 'who_owes' };
  if (/\bexport\b|\bdownload\b.*\brecords?\b/.test(t)) return { ...out, intent: 'export' };
  if (/\b(wetin|what|how much)\b.*\b(i|we)\b.*\b(sell|sold|make)\b|\bsales\b.*\b(today|week|month)\b|\breport\b/.test(t)) {
    return { ...out, intent: 'report', period: period(t) };
  }
  if (/\b(send back|refund|return|sent too much|send too much|overpaid|over pay|extra)\b/.test(t)) {
    const m = text.match(new RegExp(`^\\s*${NAME}\\s+(?:say|said|claims?)`, 'i'));
    const amt = text.match(new RegExp(`(?:send|sent)\\s+${AMOUNT}`, 'i'));
    return { ...out, intent: 'overpayment_claim', customer_name: m?.[1], amount: amt?.[1] };
  }
  let m = text.match(new RegExp(`^\\s*${NAME}\\s+(?:don\\s+pay|paid|has paid|pay)\\s+${AMOUNT}\\s*$`, 'i'));
  if (m) return { ...out, intent: 'debt_payment', customer_name: m[1], amount: m[2] };

  m = text.match(new RegExp(`^\\s*${NAME}\\s+(?:say\\s+(?:e|she|he)\\s+(?:don\\s+)?send|says?\\s+(?:she|he)\\s+(?:has\\s+)?sent|sent|don\\s+send|transferred)\\s+${AMOUNT}`, 'i'));
  if (m) return { ...out, intent: 'check_payment', customer_name: m[1], amount: m[2], bank: findBank(text)?.name };
  if (/\b(trf|transfer)\s+from\b|\bcredit alert\b|\bcr\b.*\bamt\b/i.test(text)) {
    const from = text.match(/from\s+([A-Za-z ]{3,40}?)(?:\s+to\b|[\n,.;]|$)/i);
    const amt = text.match(/(?:ngn|₦|amt:?\s*(?:ngn)?)\s*([\d,]+(?:\.\d+)?)/i);
    return { ...out, intent: 'check_payment', customer_name: from?.[1]?.trim(), amount: amt?.[1], bank: findBank(text)?.name };
  }

  m = text.match(new RegExp(`^\\s*${NAME}\\s+(?:buy|bought|carry|carried|take|took|collect|collected)\\s+(.+?),\\s*${AMOUNT}(.*)$`, 'i'));
  if (m) {
    const rest = m[4].toLowerCase();
    const onCredit = /credit|owe|go pay|will pay|pay (on|by|next|tomorrow)|\bfriday|monday|tuesday|wednesday|thursday|saturday|sunday/.test(
      `${m[2].toLowerCase()} ${rest}`,
    );
    const paid = /\b(e|she|he)\s+(don\s+)?pay\b|\bpaid\b|\bcash\b/.test(rest) && !/go pay|will pay/.test(rest);
    const due = rest.match(/\b(today|tomorrow|next week|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2})\b/)?.[1];
    return {
      ...out,
      intent: 'record_sale',
      customer_name: m[1],
      items: m[2].replace(/\bfor credit\b/i, '').trim(),
      amount: m[3],
      paid: onCredit ? false : paid ? true : undefined,
      due,
    };
  }
  if (/^(hi|hello|hey|good (morning|afternoon|evening)|how far|wetin dey)\b/.test(t)) return { ...out, intent: 'greeting' };
  if (/\bhelp\b|\bwetin you fit do\b|\bwhat can you do\b/.test(t)) return { ...out, intent: 'help' };
  return out;
}
