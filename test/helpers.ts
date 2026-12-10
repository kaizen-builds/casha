import { openDatabase } from '../src/db/database.js';
import { Repo } from '../src/db/repo.js';
import { Engine } from '../src/engine/engine.js';
import type { Ai, IntentContext } from '../src/ai/service.js';
import type { ReceiptReading, TextIntent } from '../src/ai/schemas.js';
import { ruleParse } from '../src/ai/ruleParser.js';
import type { Incoming, Outgoing } from '../src/engine/types.js';
import type { DedicatedAccount, PaystackApi, PaystackCustomer } from '../src/paystack/client.js';

/** Paystack stub: records calls and hands out test-bank accounts. */
export class StubPaystack implements PaystackApi {
  testMode = true;
  calls: string[] = [];
  customers: { email: string; firstName: string; lastName: string; phone: string }[] = [];
  failNext = 0;
  pending = false;
  private next = 9930000001;

  async createCustomer(input: { email: string; firstName: string; lastName: string; phone: string }): Promise<PaystackCustomer> {
    this.calls.push('createCustomer');
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('Paystack is down');
    }
    this.customers.push(input);
    return { code: `CUS_test${this.customers.length}`, id: 500 + this.customers.length };
  }
  async createDedicatedAccount(customerCode: string): Promise<DedicatedAccount | null> {
    this.calls.push(`createDedicatedAccount:${customerCode}`);
    if (this.pending) return null;
    return { accountNumber: String(this.next++), bankName: 'Test Bank', accountName: 'CASHA/EMMY PROVISIONS' };
  }
  async findDedicatedAccount(_customerId: number): Promise<DedicatedAccount | null> {
    this.calls.push('findDedicatedAccount');
    return null;
  }
}

/** AI stub: text goes through the rule parser unless a test overrides it; photos and audio are looked up by content. */
export class StubAi implements Ai {
  textOverrides = new Map<string, Partial<TextIntent>>();
  receipts = new Map<string, ReceiptReading>();
  transcripts = new Map<string, string>();
  calls: string[] = [];
  down = false;

  async parseText(text: string, _ctx: IntentContext): Promise<TextIntent> {
    this.calls.push(`text:${text}`);
    const base = ruleParse(text);
    const o = this.textOverrides.get(text);
    return o ? { ...base, ...o } : base;
  }
  async readReceipt(image: Buffer): Promise<ReceiptReading | null> {
    if (this.down) return null;
    return this.receipts.get(image.toString()) ?? { is_payment_receipt: false, suspicious_signs: [] } as unknown as ReceiptReading;
  }
  async transcribe(mp3: Buffer): Promise<string | null> {
    if (this.down) return null;
    return this.transcripts.get(mp3.toString()) ?? null;
  }
}

export function receipt(r: Partial<ReceiptReading>): ReceiptReading {
  return {
    is_payment_receipt: true,
    amount: undefined,
    sender_name: undefined,
    sender_bank: undefined,
    recipient_name: undefined,
    recipient_bank: undefined,
    reference: undefined,
    timestamp: undefined,
    status_text: 'Successful',
    suspicious_signs: [],
    ...r,
  } as ReceiptReading;
}

export const OWNER = { id: 1001, firstName: 'Emmy' };
export const STAFF = { id: 2002, firstName: 'Bayo' };
export const PIN = '4826';

export function setup(startIso = '2026-12-10T13:14:00Z', opts: { paystack?: PaystackApi } = {}) {
  let now = new Date(startIso);
  const clock = () => now;
  const db = openDatabase(':memory:');
  const repo = new Repo(db, clock);
  const ai = new StubAi();
  const engine = new Engine({
    repo,
    ai,
    convertAudio: async (b) => b, // the stub "converts" by passing the bytes through
    paystack: opts.paystack,
    now: clock,
    options: { botUsername: 'CashaTestBot' },
    log: () => undefined,
  });
  let msgId = 1;
  const send = (user: { id: number; firstName?: string }, msg: Incoming) => engine.handle(user, msg);
  const api = {
    db,
    repo,
    ai,
    engine,
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
    setNow(iso: string) {
      now = new Date(iso);
    },
    text: (user: { id: number; firstName?: string }, text: string) => send(user, { type: 'text', text, messageId: msgId++ }),
    cmd: (user: { id: number; firstName?: string }, command: Extract<Incoming, { type: 'command' }>['command'], args = '') =>
      send(user, { type: 'command', command, args, messageId: msgId++ }),
    tap: (user: { id: number; firstName?: string }, data: string) => send(user, { type: 'callback', data }),
    photo: (user: { id: number; firstName?: string }, key: string, caption?: string) =>
      send(user, { type: 'photo', image: Buffer.from(key), mimeType: 'image/jpeg', caption, messageId: msgId++ }),
    voice: (user: { id: number; firstName?: string }, key: string, durationSec = 5) =>
      send(user, { type: 'voice', audio: Buffer.from(key), durationSec, messageId: msgId++ }),
    /** Runs onboarding for the owner: shop "Emmy Provisions", PIN 4826. */
    async onboard() {
      await api.cmd(OWNER, 'start');
      await api.text(OWNER, 'Emmy Provisions');
      await api.text(OWNER, PIN);
      const out = await api.text(OWNER, PIN);
      return opts.paystack ? api.text(OWNER, '0803 123 4567') : out;
    },
    /** Adds Bayo as staff through an invite link. */
    async addStaff() {
      const invite = texts(await api.cmd(OWNER, 'addstaff'));
      const code = invite.match(/start=(join_[a-f0-9]+)/)![1];
      return api.cmd(STAFF, 'start', code);
    },
  };
  return api;
}

export function texts(outs: Outgoing[]): string {
  return outs
    .filter((o): o is Extract<Outgoing, { type: 'text' }> => o.type === 'text')
    .map((o) => o.text)
    .join('\n---\n');
}

export function buttons(outs: Outgoing[]): { text: string; data: string }[] {
  return outs.flatMap((o) => (o.type === 'text' && o.buttons ? o.buttons.flat() : []));
}

export function button(outs: Outgoing[], startsWith: string): string {
  const b = buttons(outs).find((x) => x.data.startsWith(startsWith));
  if (!b) throw new Error(`No button starting with ${startsWith} in ${JSON.stringify(buttons(outs))}`);
  return b.data;
}
