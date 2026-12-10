import { findBank, BANKS } from '../domain/banks.js';
import { parseAmountToKobo } from '../domain/money.js';

export interface SimCreditInput {
  amountKobo: number;
  senderName: string;
  bank?: string;
  reference?: string;
  receivedAt?: Date;
}

/**
 * Parses the hidden demo command:
 *   /sim_credit 85000 CHINEDU OKAFOR GTBank
 *   /sim_credit 85k Chinedu Okafor gtb ref=FT2612100001 at=14:05
 * The bank is optional. at= takes HH:MM (today, shop time zone offset given) or a full ISO time.
 */
export function parseSimCredit(args: string, now: Date, utcOffsetMinutes: number): SimCreditInput | { error: string } {
  let rest = args.trim();
  let reference: string | undefined;
  let receivedAt: Date | undefined;
  rest = rest.replace(/\bref=(\S+)/i, (_, r: string) => {
    reference = r;
    return '';
  });
  rest = rest.replace(/\bat=(\S+)/i, (_, a: string) => {
    if (/^\d{1,2}:\d{2}$/.test(a)) {
      const [h, m] = a.split(':').map(Number);
      const local = new Date(now.getTime() + utcOffsetMinutes * 60000);
      const utc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m) - utcOffsetMinutes * 60000;
      receivedAt = new Date(utc);
    } else if (!Number.isNaN(Date.parse(a))) {
      receivedAt = new Date(a);
    }
    return '';
  });
  const tokens = rest.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return { error: 'usage' };
  const amountKobo = parseAmountToKobo(tokens[0]) ?? (/^\d+$/.test(tokens[0]) ? Number(tokens[0]) * 100 : undefined);
  if (!amountKobo) return { error: 'usage' };
  let nameTokens = tokens.slice(1);
  let bank: string | undefined;
  // The bank is whatever trailing words name a known bank.
  for (let i = 1; i < nameTokens.length; i++) {
    const tail = nameTokens.slice(i).join(' ');
    const b = findBank(tail);
    const exact = b && [b.name, ...b.aliases].some((a) => a.toLowerCase() === tail.toLowerCase());
    if (exact) {
      bank = b!.name;
      nameTokens = nameTokens.slice(0, i);
      break;
    }
  }
  const senderName = nameTokens.join(' ').toUpperCase();
  if (!senderName) return { error: 'usage' };
  return { amountKobo, senderName, bank, reference, receivedAt };
}

export const SIM_CREDIT_BANK_EXAMPLES = BANKS.slice(0, 5).map((b) => b.name);
