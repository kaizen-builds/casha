import { describe, expect, it } from 'vitest';
import { hashPin, pinProblem, verifyPin } from '../src/security/pin.js';
import { parseAmountToKobo, formatNaira, amountFromAi } from '../src/domain/money.js';
import { namesMatch } from '../src/domain/names.js';
import { ruleParse } from '../src/ai/ruleParser.js';
import { detectLanguage } from '../src/ai/language.js';
import { resolveDueDate, localTime, periodRange } from '../src/domain/time.js';
import { parseSimCredit } from '../src/feed/simCredit.js';
import { findBank, findAccountNumber } from '../src/domain/banks.js';
import { extractJson } from '../src/ai/schemas.js';

describe('PIN', () => {
  it('rejects weak PINs', () => {
    for (const p of ['1234', '0000', '1111', '4321', '1212', '2580', '0123', '9876']) expect(pinProblem(p), p).toBeDefined();
    for (const p of ['123', '12345', 'abcd', '12 4']) expect(pinProblem(p)).toBe('format');
    expect(pinProblem('4826')).toBeUndefined();
  });
  it('stores a salted hash, never the PIN', () => {
    const a = hashPin('4826');
    const b = hashPin('4826');
    expect(a).not.toContain('4826');
    expect(a).not.toBe(b);
    expect(verifyPin('4826', a)).toBe(true);
    expect(verifyPin('4827', a)).toBe(false);
  });
});

describe('amounts', () => {
  it('parses Nigerian shorthand', () => {
    expect(parseAmountToKobo('85k')).toBe(8_500_000);
    expect(parseAmountToKobo('Chinedu say e don send 85k')).toBe(8_500_000);
    expect(parseAmountToKobo('2.5k')).toBe(250_000);
    expect(parseAmountToKobo('₦85,000')).toBe(8_500_000);
    expect(parseAmountToKobo('N5000')).toBe(500_000);
    expect(parseAmountToKobo('1m')).toBe(100_000_000);
    expect(parseAmountToKobo('no amount here')).toBeUndefined();
    expect(amountFromAi(85000)).toBe(8_500_000);
    expect(amountFromAi('85k')).toBe(8_500_000);
    expect(formatNaira(8_500_000)).toBe('₦85,000');
    expect(formatNaira(8_500_050)).toBe('₦85,000.50');
  });
});

describe('names and banks', () => {
  it('matches the same person loosely and different people not at all', () => {
    expect(namesMatch('Chinedu', 'CHINEDU OKAFOR')).toBe(true);
    expect(namesMatch('Okafor Chinedu E.', 'CHINEDU OKAFOR')).toBe(true);
    expect(namesMatch('Mama Ngozi', 'NGOZI EZE')).toBe(true);
    expect(namesMatch('Tunde', 'CHINEDU OKAFOR')).toBe(false);
    expect(namesMatch(undefined, 'X')).toBe(false);
  });
  it('finds banks and account numbers in text', () => {
    expect(findBank('sent with gtb')?.name).toBe('GTBank');
    expect(findBank('First Bank of Nigeria')?.name).toBe('First Bank of Nigeria');
    expect(findBank('opay')?.code).toBe('999992');
    expect(findAccountNumber('acct 0123456789 zenith')).toBe('0123456789');
  });
});

describe('rule parser (AI fallback)', () => {
  it('understands the spec phrases', () => {
    expect(ruleParse('Chinedu say e don send 85k')).toMatchObject({ intent: 'check_payment', customer_name: 'Chinedu', amount: '85k', language: 'pcm' });
    expect(ruleParse('Tunde buy 2 carton indomie, 18k, e pay')).toMatchObject({ intent: 'record_sale', customer_name: 'Tunde', items: '2 carton indomie', paid: true });
    expect(ruleParse('Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday')).toMatchObject({
      intent: 'record_sale',
      customer_name: 'Mama Ngozi',
      items: '3 paint',
      paid: false,
      due: 'friday',
    });
    expect(ruleParse('Mama Ngozi don pay 10k')).toMatchObject({ intent: 'debt_payment', customer_name: 'Mama Ngozi', amount: '10k' });
    expect(ruleParse('Who dey owe me?').intent).toBe('who_owes');
    expect(ruleParse('Wetin I sell today?')).toMatchObject({ intent: 'report', period: 'today' });
    expect(ruleParse('wetin i sell this week')).toMatchObject({ intent: 'report', period: 'week' });
    expect(ruleParse('Chinedu say e send too much, make I send back the extra').intent).toBe('overpayment_claim');
    expect(ruleParse('blah blah').intent).toBe('unknown');
  });
  it('detects Pidgin', () => {
    expect(detectLanguage('Wetin I sell today?')).toBe('pcm');
    expect(detectLanguage('What did I sell today?')).toBe('en');
  });
});

describe('time', () => {
  const now = new Date('2026-12-10T13:14:00Z'); // Thursday 2:14pm in Lagos
  it('resolves due words in Lagos time', () => {
    expect(resolveDueDate('Friday', now, 'Africa/Lagos')).toBe('2026-12-11');
    expect(resolveDueDate('thursday', now, 'Africa/Lagos')).toBe('2026-12-17');
    expect(resolveDueDate('tomorrow', now, 'Africa/Lagos')).toBe('2026-12-11');
    expect(resolveDueDate('2026-12-24', now, 'Africa/Lagos')).toBe('2026-12-24');
    expect(resolveDueDate('someday', now, 'Africa/Lagos')).toBeUndefined();
    expect(localTime(now, 'Africa/Lagos')).toBe('2:14pm');
  });
  it('starts weeks on Monday', () => {
    const r = periodRange('week', now, 'Africa/Lagos');
    expect(r.fromDate).toBe('2026-12-07');
    expect(r.from.toISOString()).toBe('2026-12-06T23:00:00.000Z');
    expect(r.days).toHaveLength(4);
  });
});

describe('sim credit command', () => {
  const now = new Date('2026-12-10T13:14:00Z');
  it('parses amount, name, bank, ref and time', () => {
    expect(parseSimCredit('85000 CHINEDU OKAFOR GTBank', now, 60)).toMatchObject({ amountKobo: 8_500_000, senderName: 'CHINEDU OKAFOR', bank: 'GTBank' });
    const p = parseSimCredit('85k chinedu okafor first bank ref=FT123456789 at=14:05', now, 60);
    expect(p).toMatchObject({ amountKobo: 8_500_000, senderName: 'CHINEDU OKAFOR', bank: 'First Bank of Nigeria', reference: 'FT123456789' });
    expect((p as { receivedAt: Date }).receivedAt.toISOString()).toBe('2026-12-10T13:05:00.000Z');
    expect(parseSimCredit('hello', now, 60)).toEqual({ error: 'usage' });
  });
});

describe('JSON extraction', () => {
  it('reads fenced and chatty model replies', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a":{"b":2}} thanks')).toEqual({ a: { b: 2 } });
    expect(() => extractJson('nothing')).toThrow();
  });
});

describe('speed', () => {
  it('runs one chat in order but never makes other chats wait', async () => {
    const { laneRunner } = await import('../src/bot/lanes.js');
    const lane = laneRunner(() => undefined);
    const log: string[] = [];
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const h = (ctx: { chat: { id: number }; tag: string; ms: number }) =>
      lane(ctx, async () => {
        await wait(ctx.ms);
        log.push(ctx.tag);
      });
    h({ chat: { id: 1 }, tag: 'shopA-slow', ms: 60 });
    h({ chat: { id: 1 }, tag: 'shopA-next', ms: 0 });
    h({ chat: { id: 2 }, tag: 'shopB', ms: 0 });
    await wait(100);
    expect(log).toEqual(['shopB', 'shopA-slow', 'shopA-next']);
  });

  it('answers plain questions without calling the AI', async () => {
    const { AiService } = await import('../src/ai/service.js');
    let calls = 0;
    const backend = { name: 'slow', handles: ['text'] as const, complete: async () => { calls++; return '{}'; } };
    const ai = new AiService([backend], () => undefined);
    const ctx = { today: '2026-12-10', timezone: 'Africa/Lagos', customers: [] };
    expect((await ai.parseText('who dey owe me?', ctx)).intent).toBe('who_owes');
    expect((await ai.parseText('Wetin I sell today?', ctx)).intent).toBe('report');
    expect(calls).toBe(0);
  });
});
