import { randomBytes } from 'node:crypto';
import type { Ai } from '../ai/service.js';
import type { TextIntent } from '../ai/schemas.js';
import { detectLanguage, languageSignal } from '../ai/language.js';
import { ruleParse } from '../ai/ruleParser.js';
import type { Lang, Repo, ShopRow, UserRow } from '../db/repo.js';
import { amountFromAi, parseAmountToKobo } from '../domain/money.js';
import { findBank } from '../domain/banks.js';
import { namesMatch, titleCase } from '../domain/names.js';
import { localDate, localHour, localTime, periodRange, prettyDate, resolveDueDate, zoneOffsetMinutes } from '../domain/time.js';
import { hashPin, looksLikePin, pinProblem, verifyPin } from '../security/pin.js';
import { fakeReceiptFlags, matchEvidence, recentCreditsFrom, type Evidence, type Flag } from '../feed/matcher.js';
import { parseSimCredit } from '../feed/simCredit.js';
import { simulatedChargeSuccess, storePaystackEvent } from '../feed/paystackWebhook.js';
import { messages, esc, type Messages } from '../i18n/messages.js';
import { renderDailyChart, renderSummaryChart } from '../charts/salesChart.js';
import { exportShopCsv } from '../export/csv.js';
import type { AudioConverter } from '../media/audio.js';
import type { PaystackApi } from '../paystack/client.js';
import type { CreditRow } from '../db/repo.js';
import type { EvidenceJson, Gated, Incoming, Outgoing, SaleDraft, State, UserRef } from './types.js';

export interface EngineOptions {
  timezone: string;
  simCreditEnabled: boolean;
  pinUnlockMinutes: number;
  pinLockMinutes: number;
  maxPinAttempts: number;
  maxVoiceSeconds: number;
  reminderHourLocal: number;
  botUsername?: string;
  /** Paystack needs an email per customer; Casha makes one per shop at this domain. */
  paystackEmailDomain: string;
}

export interface EngineDeps {
  repo: Repo;
  ai: Ai;
  convertAudio: AudioConverter;
  /** When set, each shop gets its own Paystack account at onboarding. */
  paystack?: PaystackApi;
  now?: () => Date;
  options?: Partial<EngineOptions>;
  log?: (msg: string) => void;
}

const DEFAULTS: EngineOptions = {
  timezone: 'Africa/Lagos',
  simCreditEnabled: true,
  pinUnlockMinutes: 10,
  pinLockMinutes: 15,
  maxPinAttempts: 3,
  maxVoiceSeconds: 120,
  reminderHourLocal: 9,
  paystackEmailDomain: 'example.com',
};

const STAFF_INTENTS = new Set(['check_payment', 'overpayment_claim', 'greeting', 'help', 'unknown']);

type Ctx = { u: UserRow; shop?: ShopRow; lang: Lang; m: Messages };

/**
 * Casha's brain. Takes one incoming event for one user and returns what to send back.
 * It knows nothing about Telegram, which keeps every flow testable.
 */
export class Engine {
  readonly options: EngineOptions;
  private readonly repo: Repo;
  private readonly ai: Ai;
  private readonly convertAudio: AudioConverter;
  private readonly paystack?: PaystackApi;
  private readonly now: () => Date;
  private readonly log: (msg: string) => void;
  private readonly locks = new Map<number, Promise<unknown>>();

  constructor(deps: EngineDeps) {
    this.repo = deps.repo;
    this.ai = deps.ai;
    this.convertAudio = deps.convertAudio;
    this.paystack = deps.paystack;
    this.now = deps.now ?? (() => new Date());
    this.options = { ...DEFAULTS, ...deps.options };
    this.log = deps.log ?? ((m) => console.warn(m));
  }

  setBotUsername(name: string): void {
    this.options.botUsername = name;
  }

  /** Processes one event. Events for the same user run one at a time, in order. */
  handle(user: UserRef, msg: Incoming): Promise<Outgoing[]> {
    const prev = this.locks.get(user.id) ?? Promise.resolve();
    const next = prev.then(
      () => this.process(user, msg),
      () => this.process(user, msg),
    );
    this.locks.set(user.id, next.catch(() => undefined));
    return next;
  }

  // ------------------------------------------------------------------ routing

  private ctxFor(u: UserRow, detected?: Lang): Ctx {
    const lang: Lang = u.language_pref === 'pcm' ? 'pcm' : (detected ?? u.last_language);
    if (detected && detected !== u.last_language) this.repo.setUserLanguage(u.id, { last: detected });
    const shop = u.shop_id ? this.repo.getShop(u.shop_id) : undefined;
    return { u: { ...u, last_language: detected ?? u.last_language }, shop, lang, m: messages(lang) };
  }

  private state(userId: number): State {
    return this.repo.getState<State>(userId) ?? { name: 'idle' };
  }

  private setState(userId: number, s: State): void {
    this.repo.setState(userId, s);
  }

  private ready(c: Ctx): c is Ctx & { shop: ShopRow } {
    return !!c.shop && !!c.shop.pin_hash && !!c.u.role;
  }

  private isOwner(c: Ctx): boolean {
    return c.u.role === 'owner';
  }

  private async process(user: UserRef, msg: Incoming): Promise<Outgoing[]> {
    const u = this.repo.ensureUser(user.id, user.firstName);
    try {
      switch (msg.type) {
        case 'command':
          return await this.onCommand(this.ctxFor(u), msg.command, msg.args, msg.messageId);
        case 'callback':
          return await this.onCallback(this.ctxFor(u), msg.data);
        case 'text':
          return await this.onText(u, msg.text, msg.messageId, 'text');
        case 'voice':
          return await this.onVoice(u, msg.audio, msg.durationSec);
        case 'photo':
          return await this.onPhoto(u, msg.image, msg.mimeType, msg.caption);
      }
    } catch (err) {
      this.log(`[engine] error for user ${user.id}: ${(err as Error).stack ?? err}`);
      const m = messages(u.language_pref === 'pcm' ? 'pcm' : u.last_language);
      return [text(m.error)];
    }
  }

  // ------------------------------------------------------------------ commands

  private async onCommand(c: Ctx, cmd: string, args: string, messageId: number): Promise<Outgoing[]> {
    const { m } = c;
    if (cmd === 'start') return this.onStart(c, args);
    if (cmd === 'pidgin') {
      this.repo.setUserLanguage(c.u.id, { pref: 'pcm', last: 'pcm' });
      return [text(messages('pcm').pidginOn)];
    }
    if (cmd === 'english') {
      this.repo.setUserLanguage(c.u.id, { pref: 'auto', last: 'en' });
      return [text(messages('en').englishOn)];
    }
    if (cmd === 'cancel') {
      const s = this.state(c.u.id);
      this.setState(c.u.id, { name: 'idle' });
      return [text(s.name === 'idle' ? m.nothingToCancel : m.cancelled)];
    }
    if (!this.ready(c)) return [text(m.notRegistered)];
    if (cmd === 'help') return [text(m.help(this.isOwner(c)))];

    if (cmd === 'sim_credit') {
      if (!this.options.simCreditEnabled) return [text(m.simDisabled)];
      if (!this.isOwner(c)) return [text(m.ownerOnly)];
      const now = this.now();
      const parsed = parseSimCredit(args, now, zoneOffsetMinutes(now, this.options.timezone));
      if ('error' in parsed) return [text(m.simUsage)];
      // Same path as a real Paystack webhook: a charge.success body → parse → route by account → store once.
      const body = simulatedChargeSuccess({
        amountKobo: parsed.amountKobo,
        senderName: parsed.senderName,
        bank: parsed.bank,
        reference: parsed.reference ?? `SIM-${now.getTime().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`,
        paidAt: (parsed.receivedAt ?? now).toISOString(),
        receiverAccount: c.shop.account_number,
      });
      const outcome = storePaystackEvent(this.repo, body, { source: 'sim', fallbackShopId: c.shop.id });
      if (outcome.kind === 'ignored') return [text(m.simUsage)];
      if (outcome.kind === 'duplicate') return [text(m.simDuplicate)];
      const credit = outcome.credit;
      // Delete the command so the hidden demo step does not show up in a screen recording,
      // then announce the money exactly as a real Paystack credit would be announced.
      const announced = this.announceCredit(credit.id).flatMap((a) =>
        a.chatId === c.u.id ? a.messages : a.messages.map((o) => (o.type === 'delete' ? o : { ...o, chatId: a.chatId })),
      );
      return [{ type: 'delete', messageId }, ...announced];
    }

    if (cmd === 'account') return this.account(c);

    if (!this.isOwner(c)) return [text(m.ownerOnly)];
    switch (cmd) {
      case 'export':
        return this.gate(c, { kind: 'export' });
      case 'report':
        return this.gate(c, { kind: 'report', period: args.includes('month') ? 'month' : args.includes('week') ? 'week' : 'today' });
      case 'owing':
        return this.gate(c, { kind: 'who_owes' });
      case 'staff':
        return this.gate(c, { kind: 'staff_list' });
      case 'addstaff': {
        const code = randomBytes(6).toString('hex');
        this.repo.setInviteCode(c.shop.id, code);
        const link = this.options.botUsername ? `https://t.me/${this.options.botUsername}?start=join_${code}` : `/start join_${code}`;
        return [text(m.invite(link))];
      }
    }
    return [text(m.unknown)];
  }

  private onStart(c: Ctx, args: string): Outgoing[] {
    const { m, u } = c;
    const payload = args.trim();
    if (this.ready(c)) return [text(m.alreadySetUp(c.shop.name, u.role ?? ''))];
    if (payload.startsWith('join_')) {
      const shop = this.repo.shopByInvite(payload.slice(5));
      if (!shop || !shop.pin_hash || shop.owner_user_id === u.id) return [text(m.badInvite)];
      this.repo.joinShopAsStaff(u.id, shop.id);
      this.setState(u.id, { name: 'idle' });
      const owner = this.repo.getUser(shop.owner_user_id);
      const om = messages(owner?.language_pref === 'pcm' ? 'pcm' : (owner?.last_language ?? 'en'));
      return [text(m.staffJoined(shop.name)), { type: 'text', text: om.ownerStaffJoined(u.first_name ?? `User ${u.id}`), chatId: shop.owner_user_id }];
    }
    if (c.shop && !c.shop.pin_hash && c.u.role === 'owner') {
      this.setState(u.id, { name: 'set_pin', shopId: c.shop.id });
      return [text(m.askPin(c.shop.name))];
    }
    this.setState(u.id, { name: 'shop_name' });
    return [text(m.welcome)];
  }

  // ------------------------------------------------------------------ text, voice and photos

  private async onVoice(u: UserRow, audio: Buffer, durationSec: number): Promise<Outgoing[]> {
    const c = this.ctxFor(u);
    if (!this.ready(c)) return [text(c.m.notRegistered)];
    if (durationSec > this.options.maxVoiceSeconds) return [text(c.m.voiceTooLong(this.options.maxVoiceSeconds))];
    let transcript: string | null = null;
    try {
      transcript = await this.ai.transcribe(await this.convertAudio(audio));
    } catch (err) {
      this.log(`[engine] voice conversion failed: ${(err as Error).message}`);
    }
    if (!transcript) return [text(c.m.voiceFailed)];
    const lang = u.language_pref === 'pcm' ? 'pcm' : detectLanguage(transcript);
    const out = await this.onText(u, transcript, undefined, 'voice');
    return [text(messages(lang).heard(transcript)), ...out];
  }

  private async onPhoto(u: UserRow, image: Buffer, mimeType: string, caption?: string): Promise<Outgoing[]> {
    const c = this.ctxFor(u, caption ? languageSignal(caption) : undefined);
    if (!this.ready(c)) return [text(c.m.notRegistered)];
    const nowD = this.now();
    const reading = await this.ai.readReceipt(image, mimeType, caption, {
      now: `${localDate(nowD, this.options.timezone)} ${localTime(nowD, this.options.timezone)}`,
      timezone: this.options.timezone,
      shopAccount: c.shop.account_number ? { number: c.shop.account_number, bank: c.shop.account_bank ?? '', name: c.shop.account_name ?? '' } : null,
      testMode: !!this.paystack?.testMode || !c.shop.account_number,
    });
    if (!reading) return [text(c.m.mediaDown)];
    if (!reading.is_payment_receipt) return [text(c.m.unreadable)];
    const ev: Evidence = {
      amountKobo: amountFromAi(reading.amount),
      senderName: reading.sender_name,
      bank: reading.sender_bank ?? findBank(caption)?.name,
      reference: reading.reference,
      receiptTime: parseTime(reading.timestamp),
      suspiciousSigns: reading.suspicious_signs,
    };
    if (!ev.amountKobo && caption) ev.amountKobo = parseAmountToKobo(caption);
    return this.runCheck(c, ev, 'photo');
  }

  private async onText(u: UserRow, raw: string, messageId: number | undefined, inputType: 'text' | 'voice'): Promise<Outgoing[]> {
    const input = raw.trim();
    const st = this.state(u.id);
    const quick = this.ctxFor(u, inputType === 'text' ? languageSignal(input) : undefined);

    // Onboarding and PIN steps come before anything else.
    if (st.name === 'shop_name') return this.onShopName(quick, input);
    if (st.name === 'set_pin' || st.name === 'confirm_pin') return this.onSetPin(quick, st, input, messageId);
    if (!this.ready(quick)) return [text(quick.m.notRegistered)];
    if (st.name === 'pin_gate') {
      if (looksLikePin(input)) return this.onGatePin(quick, st.purpose, input.trim(), messageId);
      this.setState(u.id, { name: 'idle' });
    }

    // Answers to a question Casha just asked.
    if (st.name === 'account_phone') return this.onPhone(quick, input, !quick.shop.account_number && !quick.shop.paystack_customer_code);
    if (st.name === 'debt_credit') {
      this.setState(u.id, { name: 'idle' });
      const credit = this.repo.getCredit(st.creditId);
      if (credit && input.length <= 60 && ruleParse(input).intent === 'unknown') return this.recordDebtPayment(quick, input, credit.amount_kobo, credit);
    }
    if (st.name === 'check_amount') {
      const amount = parseAmountToKobo(input);
      if (amount) {
        this.setState(u.id, { name: 'idle' });
        return this.runCheck(quick, { ...fromJson(st.evidence), amountKobo: amount }, st.inputType);
      }
    }
    if (st.name === 'debt_amount') {
      const amount = parseAmountToKobo(input);
      if (amount) {
        this.setState(u.id, { name: 'idle' });
        const cust = this.repo.getCustomer(st.customerId);
        if (cust) return this.recordDebtPayment(quick, cust.name, amount);
      }
    }
    if (st.name === 'link_items') {
      const looksNew = ruleParse(input).intent;
      if (looksNew === 'unknown' || looksNew === 'greeting') {
        this.setState(u.id, { name: 'idle' });
        this.repo.setSaleItems(st.saleId, input);
        const sale = this.repo.getSale(st.saleId);
        const cust = sale?.customer_id ? this.repo.getCustomer(sale.customer_id) : undefined;
        return [text(quick.m.linked(input, sale?.amount_kobo ?? 0, cust?.name ?? ''))];
      }
      this.setState(u.id, { name: 'idle' });
    }
    if (st.name === 'sale_draft' && st.asking && st.asking !== 'edit') {
      const d = { ...st.draft };
      if (st.asking === 'amount') d.amountKobo = parseAmountToKobo(input) ?? d.amountKobo;
      if (st.asking === 'customer' && input.length <= 60) d.customer = input;
      if (st.asking === 'paid') {
        if (/\b(credit|owe|go pay|will pay)\b/i.test(input)) d.paid = false;
        else if (/\b(paid|pay|cash|yes)\b/i.test(input)) d.paid = true;
      }
      if (st.asking === 'amount' && !d.amountKobo) return [text(quick.m.askSaleAmount)];
      return this.advanceSale(quick, d);
    }

    // A fresh request: let the AI work out what it is.
    const intent = await this.ai.parseText(input, {
      today: localDate(this.now(), this.options.timezone),
      timezone: this.options.timezone,
      customers: this.repo.listCustomers(quick.shop.id).map((x) => x.name),
    });
    // Short replies ("85k", "skip") carry no language signal, so keep the last one.
    const c = this.ctxFor(quick.u, languageSignal(input) ? intent.language : undefined);
    if (!this.ready(c)) return [text(c.m.notRegistered)];

    if (st.name === 'sale_draft' && st.asking === 'edit' && intent.intent !== 'record_sale') {
      this.setState(u.id, { name: 'idle' });
    }
    if (!this.isOwner(c) && !STAFF_INTENTS.has(intent.intent)) return [text(c.m.ownerOnly)];
    return this.dispatch(c, intent, input, inputType, st);
  }

  private async dispatch(c: Ctx & { shop: ShopRow }, intent: TextIntent, input: string, inputType: 'text' | 'voice', st: State): Promise<Outgoing[]> {
    const { m } = c;
    switch (intent.intent) {
      case 'check_payment':
        return this.runCheck(
          c,
          {
            amountKobo: amountFromAi(intent.amount),
            senderName: intent.customer_name,
            bank: intent.bank ?? findBank(input)?.name,
            reference: intent.reference,
            receiptTime: parseTime(intent.time),
          },
          inputType,
        );
      case 'overpayment_claim':
        return this.overpayment(c, intent.customer_name, amountFromAi(intent.amount));
      case 'record_sale': {
        const nonce = st.name === 'sale_draft' && st.asking === 'edit' ? st.draft.nonce : newNonce();
        const due = resolveDueDate(intent.due, this.now(), this.options.timezone) ?? null;
        const draft: SaleDraft = {
          nonce,
          customer: intent.customer_name,
          items: intent.items,
          amountKobo: amountFromAi(intent.amount),
          paid: intent.paid ?? (due ? false : undefined),
          due,
        };
        return this.advanceSale(c, draft);
      }
      case 'debt_payment': {
        if (!intent.customer_name) return [text(m.askWho)];
        const amount = amountFromAi(intent.amount);
        if (!amount) {
          const cust = this.repo.findCustomer(c.shop.id, intent.customer_name);
          if (!cust) return [text(m.noSuchDebtor(intent.customer_name))];
          this.setState(c.u.id, { name: 'debt_amount', customerId: cust.id });
          return [text(m.askDebtAmount(cust.name))];
        }
        return this.recordDebtPayment(c, intent.customer_name, amount);
      }
      case 'who_owes':
        return this.gate(c, { kind: 'who_owes' });
      case 'report':
        return this.gate(c, { kind: 'report', period: intent.period ?? 'today' });
      case 'export':
        return this.gate(c, { kind: 'export' });
      case 'greeting':
        return [text(m.greeting(c.u.first_name ?? undefined))];
      case 'help':
        return [text(m.help(this.isOwner(c)))];
      default:
        return [text(intent.clarification ? esc(intent.clarification) : m.unknown)];
    }
  }

  // ------------------------------------------------------------------ onboarding

  private onShopName(c: Ctx, input: string): Outgoing[] {
    const name = input.replace(/\s+/g, ' ').trim();
    if (name.length < 2 || name.length > 60 || name.startsWith('/')) return [text(c.m.shopNameInvalid)];
    const shop = this.repo.createShop(c.u.id, name);
    this.setState(c.u.id, { name: 'set_pin', shopId: shop.id });
    return [text(c.m.askPin(shop.name))];
  }

  private onSetPin(c: Ctx, st: Extract<State, { name: 'set_pin' | 'confirm_pin' }>, input: string, messageId?: number): Outgoing[] {
    const del: Outgoing[] = messageId ? [{ type: 'delete', messageId }] : [];
    const pin = input.trim();
    if (st.name === 'set_pin') {
      const problem = pinProblem(pin);
      if (problem === 'format') return [...del, text(c.m.pinFormat)];
      if (problem) return [...del, text(c.m.pinWeak)];
      this.setState(c.u.id, { name: 'confirm_pin', shopId: st.shopId, pinHash: hashPin(pin) });
      return [...del, text(c.m.pinConfirm)];
    }
    if (!verifyPin(pin, st.pinHash)) {
      this.setState(c.u.id, { name: 'set_pin', shopId: st.shopId });
      return [...del, text(c.m.pinMismatch)];
    }
    this.repo.setShopPin(st.shopId, st.pinHash);
    if (this.paystack) {
      this.setState(c.u.id, { name: 'account_phone', shopId: st.shopId });
      return [...del, text(c.m.askPhone)];
    }
    this.setState(c.u.id, { name: 'idle' });
    return [...del, text(c.m.onboarded(this.repo.getShop(st.shopId)!.name, false))];
  }

  // ------------------------------------------------------------------ the shop's Casha account

  private async onPhone(c: Ctx & { shop: ShopRow }, input: string, firstTime: boolean): Promise<Outgoing[]> {
    const phone = normalizePhone(input);
    if (!phone) return [text(c.m.phoneInvalid)];
    this.repo.setShopPhone(c.shop.id, phone);
    this.setState(c.u.id, { name: 'idle' });
    const shop = this.repo.getShop(c.shop.id)!;
    const out = await this.openAccount({ ...c, shop });
    if (firstTime) out.push(text(c.m.onboarded(shop.name, !!this.repo.getShop(shop.id)!.account_number)));
    return out;
  }

  /** Creates the Paystack customer and dedicated account for a shop, or picks up one already assigned. */
  private async openAccount(c: Ctx & { shop: ShopRow }): Promise<Outgoing[]> {
    const ps = this.paystack!;
    let shop = c.shop;
    try {
      if (!shop.paystack_customer_code) {
        const owner = this.repo.getUser(shop.owner_user_id);
        const customer = await ps.createCustomer({
          email: `shop${shop.id}-${shop.owner_user_id}@${this.options.paystackEmailDomain}`,
          firstName: (owner?.first_name || 'Casha').slice(0, 50),
          lastName: shop.name.slice(0, 50),
          phone: shop.owner_phone!,
        });
        this.repo.setShopPaystackCustomer(shop.id, customer.code, customer.id);
        shop = this.repo.getShop(shop.id)!;
      }
      let account = shop.paystack_customer_id ? await ps.findDedicatedAccount(shop.paystack_customer_id).catch(() => null) : null;
      if (!account) account = await ps.createDedicatedAccount(shop.paystack_customer_code!);
      if (!account) return [text(c.m.accountPending)];
      this.repo.setShopAccount(shop.id, { number: account.accountNumber, bank: account.bankName, name: account.accountName });
      return [text(c.m.accountCard({ bank: account.bankName, number: account.accountNumber, name: account.accountName }, ps.testMode))];
    } catch (err) {
      this.log(`[engine] Paystack account for shop ${shop.id} failed: ${(err as Error).message}`);
      return [text(c.m.accountFailed)];
    }
  }

  private async account(c: Ctx & { shop: ShopRow }): Promise<Outgoing[]> {
    const { m, shop } = c;
    if (shop.account_number) {
      return [text(m.accountCard({ bank: shop.account_bank ?? '', number: shop.account_number, name: shop.account_name ?? '' }, !!this.paystack?.testMode))];
    }
    if (!this.paystack) return [text(m.accountOff)];
    if (!this.isOwner(c)) return [text(m.accountNotYet)];
    if (!shop.owner_phone) {
      this.setState(c.u.id, { name: 'account_phone', shopId: shop.id });
      return [text(m.askPhone)];
    }
    return this.openAccount(c);
  }

  /**
   * Builds the "money don land" messages for a credit that just arrived: the owner gets buttons to
   * book it as a sale or a debt payment, staff get the alert so they can release goods.
   */
  announceCredit(creditId: number): { chatId: number; messages: Outgoing[] }[] {
    const credit = this.repo.getCredit(creditId);
    if (!credit) return [];
    const shop = this.repo.getShop(credit.shop_id);
    if (!shop) return [];
    const time = localTime(new Date(credit.received_at), this.options.timezone);
    const test = credit.source === 'sim' || !!this.paystack?.testMode;
    const people = [this.repo.getUser(shop.owner_user_id), ...this.repo.listStaff(shop.id)].filter((x): x is UserRow => !!x);
    return people.map((p) => {
      const m = messages(p.language_pref === 'pcm' ? 'pcm' : p.last_language);
      const line = m.landed(credit.amount_kobo, credit.sender_name, credit.bank ?? undefined, time, test);
      if (p.role !== 'owner') return { chatId: p.id, messages: [text(line)] };
      return {
        chatId: p.id,
        messages: [
          {
            type: 'text',
            text: `${line}\n${m.landedAsk}`,
            buttons: [[{ text: m.buttons.recordSale, data: `cr:sale:${credit.id}` }, { text: m.buttons.debtPayment, data: `cr:debt:${credit.id}` }]],
          },
        ],
      };
    });
  }

  /** Books a landed credit as a verified sale and asks what was bought. */
  private creditAsSale(c: Ctx & { shop: ShopRow }, credit: CreditRow): Outgoing[] {
    const { m, shop } = c;
    const check = this.repo.insertCheck({
      shop_id: shop.id,
      checked_by: c.u.id,
      input_type: 'alert',
      amount_kobo: credit.amount_kobo,
      sender_name: credit.sender_name,
      bank: credit.bank,
      reference: credit.reference,
      receipt_time: credit.received_at,
      verdict: 'matched',
      credit_id: credit.id,
      flags_json: '[]',
    });
    if (!this.repo.claimCredit(credit.id, check.id)) {
      this.repo.updateCheck(check.id, { verdict: 'already_claimed' });
      return [text(m.creditRecorded)];
    }
    const customer = this.repo.ensureCustomer(shop.id, titleCase(credit.sender_name));
    const sale = this.repo.insertSale({
      shopId: shop.id,
      customerId: customer.id,
      items: null,
      amountKobo: credit.amount_kobo,
      status: 'paid',
      verified: true,
      dueDate: null,
      checkId: check.id,
      createdBy: c.u.id,
    });
    this.repo.updateCheck(check.id, { sale_id: sale.id });
    this.setState(c.u.id, { name: 'link_items', checkId: check.id, saleId: sale.id });
    return [
      text(m.savedAsSale(credit.amount_kobo, customer.name)),
      { type: 'text', text: m.askLinkItems, buttons: [[{ text: m.buttons.skip, data: `lnk:skip:${check.id}` }]] },
    ];
  }

  // ------------------------------------------------------------------ PIN gate

  private unlocked(u: UserRow): boolean {
    return !!u.unlocked_until && Date.parse(u.unlocked_until) > this.now().getTime();
  }

  private async gate(c: Ctx & { shop: ShopRow }, purpose: Gated): Promise<Outgoing[]> {
    const u = this.repo.getUser(c.u.id)!;
    if (this.unlocked(u)) return this.runGated(c, purpose);
    if (u.locked_until && Date.parse(u.locked_until) > this.now().getTime()) {
      return [text(c.m.pinLocked(localTime(new Date(u.locked_until), this.options.timezone)))];
    }
    this.setState(c.u.id, { name: 'pin_gate', purpose });
    const what = purpose.kind === 'export' ? 'export' : purpose.kind === 'delete_sale' ? 'delete' : purpose.kind.includes('staff') ? 'staff' : 'totals';
    return [text(c.m.askPinFor(what))];
  }

  private async onGatePin(c: Ctx & { shop: ShopRow }, purpose: Gated, pin: string, messageId?: number): Promise<Outgoing[]> {
    const del: Outgoing[] = messageId ? [{ type: 'delete', messageId }] : [];
    const now = this.now();
    const u = this.repo.getUser(c.u.id)!;
    if (u.locked_until && Date.parse(u.locked_until) > now.getTime()) {
      this.setState(c.u.id, { name: 'idle' });
      return [...del, text(c.m.pinLocked(localTime(new Date(u.locked_until), this.options.timezone)))];
    }
    if (c.shop.pin_hash && this.isOwner(c) && verifyPin(pin, c.shop.pin_hash)) {
      this.repo.setUnlock(c.u.id, new Date(now.getTime() + this.options.pinUnlockMinutes * 60000).toISOString());
      this.setState(c.u.id, { name: 'idle' });
      return [...del, ...(await this.runGated(c, purpose))];
    }
    const lockUntil = new Date(now.getTime() + this.options.pinLockMinutes * 60000);
    const r = this.repo.recordPinFailure(c.u.id, lockUntil.toISOString(), this.options.maxPinAttempts);
    if (r.locked) {
      this.setState(c.u.id, { name: 'idle' });
      return [...del, text(c.m.pinLocked(localTime(lockUntil, this.options.timezone)))];
    }
    return [...del, text(c.m.wrongPin(this.options.maxPinAttempts - r.failures))];
  }

  private async runGated(c: Ctx & { shop: ShopRow }, purpose: Gated): Promise<Outgoing[]> {
    switch (purpose.kind) {
      case 'report':
        return this.report(c, purpose.period);
      case 'who_owes':
        return this.whoOwes(c);
      case 'remind':
        return this.remind(c, purpose.customerId);
      case 'export':
        return exportShopCsv(this.repo, c.shop.id).map((f, i) => ({
          type: 'document' as const,
          filename: f.filename,
          content: f.content,
          caption: i === 0 ? c.m.exportCaption : undefined,
        }));
      case 'delete_sale':
        return [text(this.repo.deleteSale(c.shop.id, purpose.saleId) ? c.m.saleDeleted : c.m.saleNotFound)];
      case 'staff_list': {
        const staff = this.repo.listStaff(c.shop.id);
        return [
          {
            type: 'text',
            text: c.m.staffList(staff.map((s) => s.first_name ?? `User ${s.id}`)),
            buttons: staff.map((s) => [{ text: c.m.buttons.remove(s.first_name ?? `User ${s.id}`), data: `srm:${s.id}` }]),
          },
        ];
      }
      case 'remove_staff':
        this.repo.removeStaff(c.shop.id, purpose.userId);
        return [text(c.m.staffRemoved)];
    }
  }

  // ------------------------------------------------------------------ payment checks

  private async runCheck(c: Ctx, ev: Evidence, inputType: 'photo' | 'text' | 'voice', existingCheckId?: number): Promise<Outgoing[]> {
    if (!this.ready(c)) return [text(c.m.notRegistered)];
    const { m, shop } = c;
    const now = this.now();
    const flags = fakeReceiptFlags(ev, now);
    const result = matchEvidence(this.repo, shop.id, ev, now, existingCheckId);

    if (result.verdict === 'needs_amount') {
      this.setState(c.u.id, { name: 'check_amount', evidence: toJson(ev), inputType });
      return [text(m.askCheckAmount(ev.senderName))];
    }

    let check = existingCheckId
      ? this.repo.getCheck(existingCheckId)!
      : this.repo.insertCheck({
          shop_id: shop.id,
          checked_by: c.u.id,
          input_type: inputType,
          amount_kobo: ev.amountKobo ?? null,
          sender_name: ev.senderName ?? null,
          bank: ev.bank ?? null,
          reference: ev.reference ?? null,
          receipt_time: ev.receiptTime?.toISOString() ?? null,
          verdict: result.verdict,
          credit_id: result.credit?.id ?? null,
          flags_json: JSON.stringify(flags),
        });
    let verdict = result.verdict;
    if (verdict === 'matched' && result.credit && !this.repo.claimCredit(result.credit.id, check.id)) verdict = 'already_claimed';
    this.repo.updateCheck(check.id, { verdict, credit_id: result.credit?.id ?? result.nearest?.id ?? null });
    check = this.repo.getCheck(check.id)!;

    const out: Outgoing[] = [];
    const tz = this.options.timezone;
    const flagLines = flags.length ? `\n\n${m.flagsHeader}\n${flags.map((f) => `• ${esc(flagText(f, m))}`).join('\n')}` : '';
    const staffNote = this.isOwner(c) ? '' : `\n${m.staffPaidNote}`;

    let verdictLine = '';
    if (verdict === 'matched' && result.credit) {
      const cr = result.credit;
      verdictLine = m.matched(cr.amount_kobo, cr.sender_name, localTime(new Date(cr.received_at), tz));
      const customer = this.repo.ensureCustomer(shop.id, titleCase(cr.sender_name));
      const sale = this.repo.insertSale({
        shopId: shop.id,
        customerId: customer.id,
        items: null,
        amountKobo: cr.amount_kobo,
        status: 'paid',
        verified: true,
        dueDate: null,
        checkId: check.id,
        createdBy: c.u.id,
      });
      this.repo.updateCheck(check.id, { sale_id: sale.id });
      this.setState(c.u.id, { name: 'link_items', checkId: check.id, saleId: sale.id });
      out.push(text(verdictLine + flagLines + staffNote));
      out.push(text(m.savedAsSale(cr.amount_kobo, customer.name)));
      out.push({ type: 'text', text: m.askLinkItems, buttons: [[{ text: m.buttons.skip, data: `lnk:skip:${check.id}` }]] });
    } else {
      if (verdict === 'not_found') verdictLine = m.notFound;
      else if (verdict === 'amount_mismatch' && result.nearest) verdictLine = m.amountMismatch(ev.amountKobo ?? 0, result.nearest.amount_kobo, result.nearest.sender_name);
      else if (verdict === 'name_mismatch' && result.nearest) verdictLine = m.nameMismatch(result.nearest.amount_kobo, ev.senderName ?? '?', result.nearest.sender_name);
      else if (verdict === 'duplicate_receipt') verdictLine = m.duplicateReceipt(result.firstUsedAt ? `${prettyDate(localDate(new Date(result.firstUsedAt), tz))} ${localTime(new Date(result.firstUsedAt), tz)}` : '');
      else if (verdict === 'already_claimed') {
        const cr = result.nearest ?? result.credit;
        verdictLine = m.alreadyClaimed(cr?.amount_kobo ?? ev.amountKobo ?? 0, cr?.sender_name ?? ev.senderName ?? '');
      } else verdictLine = m.notFound;
      const extra = verdict === 'not_found' ? `\n${m.notFoundHint}` : '';
      out.push({
        type: 'text',
        text: verdictLine + extra + flagLines + staffNote,
        buttons: verdict === 'not_found' || verdict === 'amount_mismatch' ? [[{ text: m.buttons.recheck, data: `chk:re:${check.id}` }]] : undefined,
      });
    }

    // Staff checks are copied to the owner so they can see what their staff released goods against.
    if (!this.isOwner(c)) {
      const owner = this.repo.getUser(shop.owner_user_id);
      const om = messages(owner?.language_pref === 'pcm' ? 'pcm' : (owner?.last_language ?? 'en'));
      out.push({ type: 'text', chatId: shop.owner_user_id, text: om.staffChecked(c.u.first_name ?? 'Staff', verdictLine) });
    }
    return out;
  }

  private overpayment(c: Ctx & { shop: ShopRow }, sender: string | undefined, claimed: number | undefined): Outgoing[] {
    if (!sender) return [text(c.m.overpaymentNoName)];
    const credits = recentCreditsFrom(this.repo, c.shop.id, sender, this.now());
    const tz = this.options.timezone;
    const lines = credits.map((cr) => `• ${formatShort(cr.amount_kobo)} · ${esc(cr.sender_name)} · ${prettyDate(localDate(new Date(cr.received_at), tz))} ${localTime(new Date(cr.received_at), tz)}`);
    const total = credits.reduce((s, cr) => s + cr.amount_kobo, 0);
    return [text(c.m.overpayment(claimed, sender, lines, total))];
  }

  // ------------------------------------------------------------------ sales and debts

  private advanceSale(c: Ctx & { shop: ShopRow }, d: SaleDraft): Outgoing[] {
    const { m } = c;
    if (!d.amountKobo) {
      this.setState(c.u.id, { name: 'sale_draft', draft: d, asking: 'amount' });
      return [text(m.askSaleAmount)];
    }
    if (d.paid === undefined) {
      this.setState(c.u.id, { name: 'sale_draft', draft: d, asking: 'paid' });
      return [
        {
          type: 'text',
          text: m.askPaidOrCredit,
          buttons: [[{ text: m.buttons.paid, data: `sale:paid:${d.nonce}` }, { text: m.buttons.credit, data: `sale:credit:${d.nonce}` }]],
        },
      ];
    }
    if (!d.customer && !d.paid) {
      this.setState(c.u.id, { name: 'sale_draft', draft: d, asking: 'customer' });
      return [text(m.askSaleCustomer)];
    }
    this.setState(c.u.id, { name: 'sale_draft', draft: d });
    return [
      {
        type: 'text',
        text: m.saleCard({ customer: d.customer, items: d.items, amount: d.amountKobo, paid: d.paid, due: d.due }),
        buttons: [
          [
            { text: m.buttons.save, data: `sale:save:${d.nonce}` },
            { text: m.buttons.edit, data: `sale:edit:${d.nonce}` },
            { text: m.buttons.cancel, data: `sale:cancel:${d.nonce}` },
          ],
        ],
      },
    ];
  }

  private saveSale(c: Ctx & { shop: ShopRow }, d: SaleDraft): Outgoing[] {
    const { m, shop } = c;
    const customer = d.customer ? this.repo.ensureCustomer(shop.id, titleCase(d.customer)) : undefined;
    const sale = this.repo.insertSale({
      shopId: shop.id,
      customerId: customer?.id ?? null,
      items: d.items ?? null,
      amountKobo: d.amountKobo!,
      status: d.paid ? 'paid' : 'credit',
      verified: false,
      dueDate: d.paid ? null : (d.due ?? null),
      checkId: null,
      createdBy: c.u.id,
    });
    this.setState(c.u.id, { name: 'idle' });
    const del = [[{ text: m.buttons.delete, data: `sdel:${sale.id}` }]];
    if (d.paid) return [{ type: 'text', text: m.salePaidSaved(customer?.name ?? 'Walk-in customer', sale.amount_kobo, sale.items), buttons: del }];
    const debt = this.repo.debtFor(customer!.id);
    return [{ type: 'text', text: m.saleCreditSaved(customer!.name, debt.owedKobo, debt.nextDue), buttons: del }];
  }

  private recordDebtPayment(c: Ctx & { shop: ShopRow }, name: string, amountKobo: number, landed?: CreditRow): Outgoing[] {
    const { m, shop } = c;
    const cust = this.repo.findCustomer(shop.id, name) ?? this.repo.listCustomers(shop.id).find((x) => namesMatch(x.name, name));
    if (!cust || this.repo.debtFor(cust.id).owedKobo <= 0) return [text(m.noSuchDebtor(name))];

    // Link the credit that just landed, or else an unclaimed credit for this amount from this customer in the last 7 days.
    const credit =
      landed && !landed.claimed_check_id
        ? landed
        : recentCreditsFrom(this.repo, shop.id, cust.name, this.now()).find((cr) => !cr.claimed_check_id && cr.amount_kobo === amountKobo);
    let creditId: number | null = null;
    if (credit) {
      const check = this.repo.insertCheck({
        shop_id: shop.id,
        checked_by: c.u.id,
        input_type: 'debt_payment',
        amount_kobo: amountKobo,
        sender_name: cust.name,
        bank: credit.bank,
        reference: null,
        receipt_time: null,
        verdict: 'matched',
        credit_id: credit.id,
        flags_json: '[]',
      });
      if (this.repo.claimCredit(credit.id, check.id)) creditId = credit.id;
      else this.repo.updateCheck(check.id, { verdict: 'already_claimed' });
    }
    this.repo.insertDebtPayment({ shopId: shop.id, customerId: cust.id, amountKobo, creditId, createdBy: c.u.id });
    return [text(m.debtPaid(cust.name, amountKobo, this.repo.debtFor(cust.id).owedKobo, !!creditId))];
  }

  private whoOwes(c: Ctx & { shop: ShopRow }): Outgoing[] {
    const today = localDate(this.now(), this.options.timezone);
    const debtors = this.repo.debtors(c.shop.id);
    const total = debtors.reduce((s, d) => s + d.owed_kobo, 0);
    const out: Outgoing[] = [
      {
        type: 'text',
        text: c.m.whoOwes(
          debtors.map((d) => ({ name: d.name, owedKobo: d.owed_kobo, due: d.next_due, today })),
          total,
        ),
        buttons: debtors.slice(0, 5).map((d) => [{ text: c.m.remindButton(d.name), data: `rem:${d.customer_id}` }]),
      },
    ];
    // Show a ready reminder for anyone due today or overdue, so the owner can forward it straight away.
    const due = debtors.filter((d) => d.next_due && d.next_due <= today).slice(0, 3);
    for (const d of due) out.push(...this.remind(c, d.customer_id));
    return out;
  }

  private remind(c: Ctx & { shop: ShopRow }, customerId: number): Outgoing[] {
    const cust = this.repo.getCustomer(customerId);
    if (!cust || cust.shop_id !== c.shop.id) return [text(c.m.saleNotFound)];
    const debt = this.repo.debtFor(cust.id);
    if (debt.owedKobo <= 0) return [text(c.m.noSuchDebtor(cust.name))];
    const items = debt.openSales.map((s) => s.items).filter(Boolean).join(', ') || null;
    return [text(c.m.reminderIntro(cust.name)), { type: 'text', text: esc(c.m.reminderDraft(c.shop.name, cust.name, debt.owedKobo, debt.nextDue, items)) }];
  }

  // ------------------------------------------------------------------ reports

  private report(c: Ctx & { shop: ShopRow }, period: 'today' | 'week' | 'month'): Outgoing[] {
    const { m, shop } = c;
    const tz = this.options.timezone;
    const range = periodRange(period, this.now(), tz);
    const from = range.from.toISOString();
    const to = range.to.toISOString();
    const sales = this.repo.salesBetween(shop.id, from, to);
    const paid = sales.filter((s) => s.status === 'paid');
    const credit = sales.filter((s) => s.status === 'credit');
    const debtIn = this.repo.debtPaymentsBetween(shop.id, from, to).reduce((s, p) => s + p.amount_kobo, 0);
    const owedNow = this.repo.debtors(shop.id).reduce((s, d) => s + d.owed_kobo, 0);
    const checks = this.repo.checksBetween(shop.id, from, to).filter((x) => x.input_type !== 'debt_payment');
    const blocked = checks.filter((x) => x.verdict !== 'matched').length;
    const sum = (xs: { amount_kobo: number }[]) => xs.reduce((s, x) => s + x.amount_kobo, 0);

    const label = prettyDate(range.fromDate);
    const title = m.reportTitle(period, label);
    const summary = m.report({
      title,
      paid: sum(paid),
      paidCount: paid.length,
      verifiedCount: paid.filter((s) => s.verified).length,
      credit: sum(credit),
      creditCount: credit.length,
      debtIn,
      owedNow,
      checks: checks.length,
      blocked,
    });
    const pcm = c.lang === 'pcm';
    const chartTitle = `${shop.name}`.slice(0, 40);
    let png: Buffer;
    if (period === 'today') {
      png = renderSummaryChart({
        title: chartTitle,
        subtitle: title,
        paidKobo: sum(paid),
        creditKobo: sum(credit),
        owedKobo: owedNow,
        labels: { paid: pcm ? 'Paid' : 'Paid', credit: pcm ? 'Credit' : 'On credit', owed: pcm ? 'Still owed' : 'Still owed' },
      });
    } else {
      png = renderDailyChart({
        title: chartTitle,
        subtitle: title,
        days: range.days.map((day) => {
          const ofDay = sales.filter((s) => localDate(new Date(s.created_at), tz) === day);
          return {
            label: period === 'week' ? prettyDate(day).split(' ')[0] : String(Number(day.slice(8))),
            paidKobo: sum(ofDay.filter((s) => s.status === 'paid')),
            creditKobo: sum(ofDay.filter((s) => s.status === 'credit')),
          };
        }),
        labels: { paid: 'Paid', credit: pcm ? 'Credit' : 'On credit' },
      });
    }
    return [text(summary), { type: 'photo', png }];
  }

  // ------------------------------------------------------------------ buttons

  private async onCallback(c: Ctx, data: string): Promise<Outgoing[]> {
    if (!this.ready(c)) return [text(c.m.notRegistered)];
    const [kind, a, b] = data.split(':');
    const st = this.state(c.u.id);

    if (kind === 'chk' && a === 're') {
      const check = this.repo.getCheck(Number(b));
      if (!check || check.shop_id !== c.shop.id) return [text(c.m.saleNotFound)];
      if (check.verdict === 'matched') return [];
      return this.runCheck(c, fromCheck(check), check.input_type as 'photo' | 'text' | 'voice', check.id);
    }
    if (kind === 'lnk' && a === 'skip') {
      if (st.name === 'link_items' && st.checkId === Number(b)) this.setState(c.u.id, { name: 'idle' });
      return [text(c.m.linkSkipped)];
    }

    if (!this.isOwner(c)) return [text(c.m.ownerOnly)];

    if (kind === 'cr') {
      const credit = this.repo.getCredit(Number(b));
      if (!credit || credit.shop_id !== c.shop.id) return [text(c.m.saleNotFound)];
      if (credit.claimed_check_id) return [text(c.m.creditRecorded)];
      if (a === 'sale') return this.creditAsSale(c, credit);
      if (a === 'debt') {
        // If the sender is someone who owes, book it straight away; otherwise ask who paid.
        const debtor = this.repo.debtors(c.shop.id).find((d) => namesMatch(d.name, credit.sender_name));
        if (debtor) return this.recordDebtPayment(c, debtor.name, credit.amount_kobo, credit);
        this.setState(c.u.id, { name: 'debt_credit', creditId: credit.id });
        return [text(c.m.askDebtPayer(credit.amount_kobo))];
      }
      return [];
    }

    if (kind === 'sale') {
      if (st.name !== 'sale_draft' || st.draft.nonce !== b) return [text(c.m.saleExpired)];
      const d = { ...st.draft };
      switch (a) {
        case 'save':
          return this.saveSale(c, d);
        case 'cancel':
          this.setState(c.u.id, { name: 'idle' });
          return [text(c.m.cancelled)];
        case 'edit':
          this.setState(c.u.id, { name: 'sale_draft', draft: d, asking: 'edit' });
          return [text(c.m.askEdit)];
        case 'paid':
        case 'credit':
          d.paid = a === 'paid';
          return this.advanceSale(c, d);
      }
    }
    if (kind === 'sdel') return this.gate(c, { kind: 'delete_sale', saleId: Number(a) });
    if (kind === 'rem') return this.gate(c, { kind: 'remind', customerId: Number(a) });
    if (kind === 'srm') return this.gate(c, { kind: 'remove_staff', userId: Number(a) });
    return [];
  }

  // ------------------------------------------------------------------ scheduled reminders

  /**
   * Finds credit sales due today and builds reminder messages for each shop owner, once per sale per day.
   * Call it on a timer; it does nothing before the reminder hour.
   */
  dueReminders(): { chatId: number; messages: Outgoing[] }[] {
    const now = this.now();
    const tz = this.options.timezone;
    if (localHour(now, tz) < this.options.reminderHourLocal) return [];
    const today = localDate(now, tz);
    const out: { chatId: number; messages: Outgoing[] }[] = [];
    for (const shop of this.repo.allShops()) {
      const owner = this.repo.getUser(shop.owner_user_id);
      if (!owner) continue;
      const m = messages(owner.language_pref === 'pcm' ? 'pcm' : owner.last_language);
      const lines: string[] = [];
      const drafts: Outgoing[] = [];
      for (const d of this.repo.debtors(shop.id)) {
        const debt = this.repo.debtFor(d.customer_id);
        const dueToday = debt.openSales.filter((s) => s.due_date === today);
        if (!dueToday.length) continue;
        const fresh = dueToday.filter((s) => this.repo.markReminded(s.id, today));
        if (!fresh.length) continue;
        lines.push(`• ${esc(d.name)} · ${formatShort(d.owed_kobo)}`);
        const items = debt.openSales.map((s) => s.items).filter(Boolean).join(', ') || null;
        drafts.push(text(m.reminderIntro(d.name)));
        drafts.push({ type: 'text', text: esc(m.reminderDraft(shop.name, d.name, d.owed_kobo, today, items)) });
      }
      if (lines.length) {
        out.push({
          chatId: shop.owner_user_id,
          messages: [text(`${m.dueTodayHeader(lines.length)}\n${lines.join('\n')}\n\n${m.dueTodayFooter}`), ...drafts],
        });
      }
    }
    return out;
  }
}

// -------------------------------------------------------------------- helpers

function text(t: string): Outgoing {
  return { type: 'text', text: t };
}

function newNonce(): string {
  return randomBytes(4).toString('hex');
}

function parseTime(s: string | undefined | null): Date | undefined {
  if (!s) return undefined;
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : new Date(t);
}

function toJson(ev: Evidence): EvidenceJson {
  return { ...ev, receiptTime: ev.receiptTime?.toISOString() };
}

function fromJson(ev: EvidenceJson): Evidence {
  return { ...ev, receiptTime: parseTime(ev.receiptTime) };
}

function fromCheck(check: { amount_kobo: number | null; sender_name: string | null; bank: string | null; reference: string | null; receipt_time: string | null }): Evidence {
  return {
    amountKobo: check.amount_kobo ?? undefined,
    senderName: check.sender_name ?? undefined,
    bank: check.bank ?? undefined,
    reference: check.reference ?? undefined,
    receiptTime: parseTime(check.receipt_time),
  };
}

function flagText(f: Flag, m: Messages): string {
  if (f.code === 'future_time') return m.flagFuture;
  if (f.code === 'odd_reference') return m.flagOddRef;
  return f.detail ?? '';
}

/** Nigerian mobile numbers: 0803..., 234803..., +234803... become +234803.... */
export function normalizePhone(input: string): string | undefined {
  const digits = input.replace(/[\s()-]/g, '');
  const m = /^(?:\+?234|0)([789][01]\d{8})$/.exec(digits);
  return m ? `+234${m[1]}` : undefined;
}

function formatShort(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}
