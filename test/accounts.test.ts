import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { createCashaServer } from '../src/server.js';
import { normalizePhone } from '../src/engine/engine.js';
import { OWNER, PIN, STAFF, StubPaystack, button, buttons, receipt, setup, texts } from './helpers.js';

const SECRET = 'sk_test_not_a_real_key';

async function liveShop() {
  const paystack = new StubPaystack();
  const t = setup('2026-12-10T13:14:00Z', { paystack }); // Thursday 10 Dec 2026, 2:14pm Lagos
  const out = await t.onboard();
  return { t, paystack, out };
}

/** A charge.success event shaped like Paystack's for a transfer into a dedicated account. */
function chargeEvent(o: { amount: number; account: string; sender: string; reference: string; bank?: string }) {
  return {
    event: 'charge.success',
    data: {
      amount: o.amount,
      currency: 'NGN',
      status: 'success',
      channel: 'dedicated_nuban',
      reference: o.reference,
      paid_at: '2026-12-10T13:14:30.000Z',
      customer: { customer_code: 'CUS_test1', first_name: 'Emmy', last_name: 'Emmy Provisions' },
      authorization: { sender_name: o.sender, sender_bank: o.bank ?? 'GTBank', receiver_bank_account_number: o.account, narration: 'goods' },
    },
  };
}

async function post(port: number, body: unknown, secret = SECRET) {
  const raw = JSON.stringify(body);
  const sig = createHmac('sha512', secret).update(raw).digest('hex');
  return fetch(`http://127.0.0.1:${port}/webhooks/paystack`, { method: 'POST', body: raw, headers: { 'x-paystack-signature': sig, 'content-type': 'application/json' } });
}

describe('Casha account per shop', () => {
  it('opens a Paystack test account at onboarding and shows the account card', async () => {
    const paystack = new StubPaystack();
    const t = setup('2026-12-10T13:14:00Z', { paystack });
    await t.cmd(OWNER, 'start');
    await t.text(OWNER, 'Emmy Provisions');
    await t.text(OWNER, PIN);
    expect(texts(await t.text(OWNER, PIN))).toMatch(/send your phone number/);
    expect(texts(await t.text(OWNER, '12345'))).toMatch(/doesn't look right/);

    const out = await t.text(OWNER, '0803 123 4567');
    const s = texts(out);
    expect(s).toMatch(/Your Casha account[\s\S]*Test Bank[\s\S]*<code>9930000001<\/code>[\s\S]*CASHA\/EMMY PROVISIONS/);
    expect(s).toMatch(/Paystack test mode/);
    expect(s).toMatch(/Wait for Casha/);
    expect(paystack.customers[0]).toMatchObject({ phone: '+2348031234567', firstName: 'Emmy', lastName: 'Emmy Provisions' });
    expect(paystack.customers[0].email).toMatch(/^shop1-1001@example\.com$/);
    expect(t.repo.getShop(1)).toMatchObject({ account_number: '9930000001', account_bank: 'Test Bank', paystack_customer_code: 'CUS_test1' });

    // /account shows it again, to staff too, without calling Paystack.
    paystack.calls.length = 0;
    expect(texts(await t.cmd(OWNER, 'account'))).toMatch(/9930000001/);
    await t.addStaff();
    expect(texts(await t.cmd(STAFF, 'account'))).toMatch(/9930000001/);
    expect(paystack.calls).toEqual([]);
  });

  it('recovers when Paystack fails the first time', async () => {
    const paystack = new StubPaystack();
    paystack.failNext = 1;
    const t = setup('2026-12-10T13:14:00Z', { paystack });
    const out = await t.onboard();
    expect(texts(out)).toMatch(/couldn't open your Casha account[\s\S]*is ready/);
    expect(texts(out)).toMatch(/test feed/); // no account yet, so it says money comes from the test feed
    expect(texts(await t.cmd(OWNER, 'account'))).toMatch(/9930000001/);
  });

  it('says so when Paystack has not assigned the number yet', async () => {
    const paystack = new StubPaystack();
    paystack.pending = true;
    const t = setup('2026-12-10T13:14:00Z', { paystack });
    expect(texts(await t.onboard())).toMatch(/still opening your account/);
    paystack.pending = false;
    expect(texts(await t.cmd(OWNER, 'account'))).toMatch(/9930000001/);
    expect(paystack.calls.filter((c) => c === 'createCustomer')).toHaveLength(1);
  });

  it('without a Paystack key, /account explains the test feed', async () => {
    const t = setup();
    expect(texts(await t.onboard())).toMatch(/test feed/);
    expect(texts(await t.cmd(OWNER, 'account'))).toMatch(/aren't on for this server/);
  });

  it('normalises Nigerian phone numbers', () => {
    expect(normalizePhone('0803 123 4567')).toBe('+2348031234567');
    expect(normalizePhone('+234 803-123-4567')).toBe('+2348031234567');
    expect(normalizePhone('2349031234567')).toBe('+2349031234567');
    expect(normalizePhone('0603 123 4567')).toBeUndefined();
    expect(normalizePhone('4826')).toBeUndefined();
  });
});

describe('Paystack webhook', () => {
  it('stores the credit for the shop that owns the account and announces it once', async () => {
    const { t } = await liveShop();
    await t.addStaff();
    const announced: number[] = [];
    const server = createCashaServer({ port: 0, repo: t.repo, paystackSecretKey: SECRET, onCredit: ({ credit }) => void announced.push(credit.id), log: () => undefined });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    try {
      const ev = chargeEvent({ amount: 8_500_000, account: '9930000001', sender: 'Chinedu Okafor', reference: 'T1001' });
      expect((await post(port, ev)).status).toBe(200);
      expect((await post(port, ev)).status).toBe(200); // Paystack retry: stored once
      expect((await post(port, ev, 'sk_test_wrong')).status).toBe(401);
      expect((await post(port, chargeEvent({ amount: 100_00, account: '0000000000', sender: 'X', reference: 'T2' }))).status).toBe(200);
      expect((await post(port, { event: 'transfer.success', data: {} })).status).toBe(200);
      await new Promise((r) => setTimeout(r, 20));

      const credits = t.repo.creditsBetween(1, '2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z');
      expect(credits).toHaveLength(1);
      expect(credits[0]).toMatchObject({ amount_kobo: 8_500_000, sender_name: 'CHINEDU OKAFOR', bank: 'GTBank', source: 'paystack', reference: 'T1001' });
      expect(announced).toEqual([credits[0].id]);

      // Owner gets the ping with buttons; staff get the ping to release goods.
      const msgs = t.engine.announceCredit(credits[0].id);
      const owner = msgs.find((m) => m.chatId === OWNER.id)!;
      const staff = msgs.find((m) => m.chatId === STAFF.id)!;
      expect(texts(owner.messages)).toMatch(/💰 <b>₦85,000 received<\/b>\nFrom CHINEDU OKAFOR · GTBank · 2:14pm\n✅ <b>Release the goods\.<\/b>\n<i>\(test payment\)<\/i>/);
      expect(buttons(owner.messages).map((b) => b.data)).toEqual([`cr:sale:${credits[0].id}`, `cr:debt:${credits[0].id}`]);
      expect(texts(staff.messages)).toMatch(/₦85,000 received<\/b>\nFrom CHINEDU OKAFOR/);
      expect(buttons(staff.messages)).toEqual([]);
    } finally {
      server.close();
    }
  });
});

describe('money that landed', () => {
  async function landed(amount: string, sender: string) {
    const { t } = await liveShop();
    const out = await t.cmd(OWNER, 'sim_credit', `${amount} ${sender}`);
    return { t, out };
  }

  it('books a landed credit as a verified sale, once', async () => {
    const { t, out } = await landed('85000', 'CHINEDU OKAFOR GTBank');
    const sale = await t.tap(OWNER, button(out, 'cr:sale:'));
    expect(texts(sale)).toMatch(/Saved: ₦85,000 sale from Chinedu Okafor ✅/);
    expect(texts(await t.text(OWNER, '2 bag cement'))).toMatch(/Linked: 2 bag cement · ₦85,000 · Chinedu Okafor/);
    expect(t.repo.allSales(1)[0]).toMatchObject({ verified: 1, items: '2 bag cement' });

    expect(texts(await t.tap(OWNER, button(out, 'cr:sale:')))).toMatch(/already in your books/);
    expect(texts(await t.tap(OWNER, button(out, 'cr:debt:')))).toMatch(/already in your books/);

    // A second customer showing a receipt for the same money is caught.
    t.ai.receipts.set('copy.jpg', receipt({ amount: 85000, sender_name: 'CHINEDU OKAFOR', sender_bank: 'GTBank' }));
    expect(texts(await t.photo(OWNER, 'copy.jpg'))).toMatch(/already covered another order/);
    expect(t.repo.allSales(1)).toHaveLength(1);
  });

  it('a receipt check still confirms money that landed but was not booked yet', async () => {
    const { t } = await landed('85000', 'CHINEDU OKAFOR GTBank');
    t.ai.receipts.set('real.jpg', receipt({ amount: 85000, sender_name: 'Chinedu Okafor', sender_bank: 'GTBank' }));
    expect(texts(await t.photo(OWNER, 'real.jpg'))).toMatch(/₦85,000 from CHINEDU OKAFOR arrived at 2:14pm/);
  });

  it('books a landed credit as a debt payment from the matching debtor', async () => {
    const paystack = new StubPaystack();
    const t = setup('2026-12-10T13:14:00Z', { paystack });
    await t.onboard();
    const card = await t.text(OWNER, 'Mama Ngozi took 3 paint on credit, 15k, she will pay Friday');
    await t.tap(OWNER, button(card, 'sale:save:'));
    const out = await t.cmd(OWNER, 'sim_credit', '10000 NGOZI OKEKE Opay');
    const s = texts(await t.tap(OWNER, button(out, 'cr:debt:')));
    expect(s).toMatch(/Recorded ₦10,000 from Mama Ngozi\. Still owing <b>₦5,000<\/b>/);
    expect(s).toMatch(/can see this money in your feed/);
  });

  it('asks who paid when the sender does not match a debtor', async () => {
    const paystack = new StubPaystack();
    const t = setup('2026-12-10T13:14:00Z', { paystack });
    await t.onboard();
    const card = await t.text(OWNER, 'Tunde took 2 carton indomie on credit, 18k');
    await t.tap(OWNER, button(card, 'sale:save:'));
    const out = await t.cmd(OWNER, 'sim_credit', '18000 ADEBAYO STORES LTD Access');
    expect(texts(await t.tap(OWNER, button(out, 'cr:debt:')))).toMatch(/Who paid the ₦18,000\?/);
    const s = texts(await t.text(OWNER, 'Tunde'));
    expect(s).toMatch(/Recorded ₦18,000 from Tunde\. They're all clear/);
    expect(s).toMatch(/can see this money in your feed/);
  });

  it('staff cannot book money, only see it land', async () => {
    const { t, out } = await landed('5000', 'BOLA ADE');
    await t.addStaff();
    expect(texts(await t.tap(STAFF, button(out, 'cr:sale:')))).toMatch(/Only the shop owner/);
  });
});
