import { describe, expect, it } from 'vitest';
import { OWNER, button, receipt, setup, texts } from './helpers.js';

async function ready() {
  const t = setup(); // Thursday 10 Dec 2026, 2:14pm Lagos
  await t.onboard();
  return t;
}

describe('payment check', () => {
  it('says no release goods when the money is not in the feed (fake alert)', async () => {
    const t = await ready();
    t.ai.receipts.set('fake.jpg', receipt({ amount: 85000, sender_name: 'CHINEDU OKAFOR', sender_bank: 'GTBank', reference: '000013261210131200012345678901', timestamp: '2026-12-10T14:12:00+01:00' }));
    const out = await t.photo(OWNER, 'fake.jpg', 'abeg check am');
    expect(texts(out)).toContain('❌ <b>This money no land for your Casha account. No release goods o.</b>');
    expect(button(out, 'chk:re:')).toBeTruthy();
    expect(t.repo.allChecks(1)[0].verdict).toBe('not_found');
    expect(t.repo.allSales(1)).toHaveLength(0);
  });

  it('matches a real credit, saves a verified sale and links it to an order', async () => {
    const t = await ready();
    const sim = await t.cmd(OWNER, 'sim_credit', '85000 CHINEDU OKAFOR GTBank');
    expect(sim[0]).toMatchObject({ type: 'delete' });
    expect(texts(sim)).toMatch(/🧪 💰 <b>₦85,000 from CHINEDU OKAFOR landed<\/b> in your Casha account \(GTBank\) · 2:14pm/);
    expect(button(sim, 'cr:sale:')).toBeTruthy();

    t.advance(60_000);
    t.ai.receipts.set('real.jpg', receipt({ amount: 85000, sender_name: 'Chinedu Okafor', sender_bank: 'GTBank', reference: 'NIP-20261210-778812', timestamp: '2026-12-10T14:13:30+01:00' }));
    const out = await t.photo(OWNER, 'real.jpg', 'Chinedu say e don pay');
    const s = texts(out);
    expect(s).toContain('✅ <b>₦85,000 from CHINEDU OKAFOR don enter 2:14pm.</b> Release goods.');
    expect(s).toMatch(/save am as sale/);
    const sales = t.repo.allSales(1);
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({ status: 'paid', verified: 1, amount_kobo: 8_500_000, customer_name: 'Chinedu Okafor' });

    expect(texts(await t.text(OWNER, '1 Samsung A15'))).toMatch(/Linked: 1 Samsung A15 · ₦85,000 · Chinedu Okafor/);
    expect(t.repo.getSale(sales[0].id)!.items).toBe('1 Samsung A15');

    // The same receipt shown again is caught.
    expect(texts(await t.photo(OWNER, 'real.jpg'))).toMatch(/This receipt don use before|This receipt was already used/);
  });

  it('lets one credit pay for one order only', async () => {
    const t = await ready();
    await t.cmd(OWNER, 'sim_credit', '20000 BOLA ADE Opay');
    expect(texts(await t.text(OWNER, 'Bola say e don send 20k'))).toMatch(/don enter/);
    await t.text(OWNER, 'skip this');
    expect(texts(await t.text(OWNER, 'Bola say e don send 20k'))).toMatch(/already cover another order/);
  });

  it('flags a short payment and a payment from someone else', async () => {
    const t = await ready();
    await t.cmd(OWNER, 'sim_credit', '58000 CHINEDU OKAFOR GTBank');
    expect(texts(await t.text(OWNER, 'Chinedu say e don send 85k'))).toContain('⚠️ <b>Amount no match.</b> Receipt say ₦85,000, only ₦58,000 enter');

    await t.cmd(OWNER, 'sim_credit', '40000 IBRAHIM MUSA Zenith');
    expect(texts(await t.text(OWNER, 'Kemi say e don send 40k'))).toMatch(/Name no match.*from IBRAHIM MUSA, no be Kemi/);
    expect(t.repo.allSales(1)).toHaveLength(0);
  });

  it('turns a not-found into a match when the money lands and the vendor taps Check again', async () => {
    const t = await ready();
    const first = await t.text(OWNER, 'Chinedu say e don send 85k');
    expect(texts(first)).toMatch(/No release goods/);
    t.advance(3 * 60_000);
    await t.cmd(OWNER, 'sim_credit', '85000 CHINEDU OKAFOR GTBank');
    expect(texts(await t.tap(OWNER, button(first, 'chk:re:')))).toMatch(/don enter 2:17pm/);
  });

  it('works from a Pidgin voice note', async () => {
    const t = await ready();
    await t.cmd(OWNER, 'sim_credit', '85k Chinedu Okafor gtb');
    t.ai.transcripts.set('vn1', 'Chinedu say e don send 85k');
    const out = await t.voice(OWNER, 'vn1');
    expect(texts(out)).toMatch(/🎙️ I hear: “Chinedu say e don send 85k”/);
    expect(texts(out)).toMatch(/don enter/);
  });

  it('asks for the amount instead of guessing', async () => {
    const t = await ready();
    await t.cmd(OWNER, 'sim_credit', '12500 FUNKE BELLO');
    t.ai.textOverrides.set('check if Funke paid', { intent: 'check_payment', customer_name: 'Funke', language: 'en' });
    expect(texts(await t.text(OWNER, 'check if Funke paid'))).toMatch(/How much did Funke say they sent/);
    expect(texts(await t.text(OWNER, '12,500'))).toMatch(/₦12,500 from FUNKE BELLO arrived/);
  });

  it('shows fake-receipt signs as hints but still decides by the feed', async () => {
    const t = await ready();
    t.ai.receipts.set('edited.png', receipt({ amount: 50000, sender_name: 'TOLU', reference: '12AB', timestamp: '2026-12-11T09:00:00+01:00', suspicious_signs: ['Amount font differs from the rest'] }));
    const s = texts(await t.photo(OWNER, 'edited.png'));
    expect(s).toMatch(/hasn't landed in your Casha account/);
    expect(s).toMatch(/Signs this receipt may be fake/);
    expect(s).toMatch(/time is in the future/);
    expect(s).toMatch(/reference doesn't look like/);
    expect(s).toMatch(/Amount font differs/);
  });

  it('warns about the "I sent too much, send back the extra" trick', async () => {
    const t = await ready();
    await t.cmd(OWNER, 'sim_credit', '10000 CHINEDU OKAFOR');
    const s = texts(await t.text(OWNER, 'Chinedu say e send 100k by mistake, make I send back the extra'));
    expect(s).toMatch(/No refund anything yet/);
    expect(s).toMatch(/Total wey enter: <b>₦10,000<\/b>/);
  });

  it('copes when photos cannot be read', async () => {
    const t = await ready();
    t.ai.down = true;
    expect(texts(await t.photo(OWNER, 'x.jpg'))).toMatch(/can't read pictures/);
    expect(texts(await t.voice(OWNER, 'vn'))).toMatch(/couldn't make out/);
    t.ai.down = false;
    expect(texts(await t.photo(OWNER, 'cat.jpg'))).toMatch(/couldn't find payment details/);
  });

  it('keeps /sim_credit to the owner and to test mode', async () => {
    const t = setup();
    await t.onboard();
    t.engine.options.simCreditEnabled = false;
    expect(texts(await t.cmd(OWNER, 'sim_credit', '1000 A B'))).toMatch(/turned off/);
  });
});
