import { describe, expect, it } from 'vitest';
import { OWNER, PIN, button, setup, texts } from './helpers.js';

async function ready() {
  const t = setup(); // Thursday 10 Dec 2026, 2:14pm Lagos
  await t.onboard();
  return t;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

describe('sales and credit', () => {
  it('logs a paid sale after the confirm card', async () => {
    const t = await ready();
    const card = await t.text(OWNER, 'Tunde buy 2 carton indomie, 18k, e pay');
    const s = texts(card);
    expect(s).toMatch(/New sale/);
    expect(s).toMatch(/Customer: Tunde/);
    expect(s).toMatch(/Items: 2 carton indomie/);
    expect(s).toMatch(/₦18,000/);
    expect(s).toMatch(/Paid \(na your word/);
    expect(t.repo.allSales(1)).toHaveLength(0); // nothing saved before Save
    expect(texts(await t.tap(OWNER, button(card, 'sale:save:')))).toMatch(/Saved: Tunde pay ₦18,000 for 2 carton indomie/);
    expect(t.repo.allSales(1)[0]).toMatchObject({ status: 'paid', verified: 0, amount_kobo: 1_800_000 });
  });

  it('logs credit from a Pidgin voice note with a due date', async () => {
    const t = await ready();
    t.ai.transcripts.set('vn', 'Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday');
    const card = await t.voice(OWNER, 'vn');
    expect(texts(card)).toMatch(/Status: Credit · due Fri, 11 Dec|Status: Credit · due Fri 11 Dec/);
    expect(texts(await t.tap(OWNER, button(card, 'sale:save:')))).toMatch(/Mama Ngozi dey owe you <b>₦15,000<\/b> now \(due Fri/);
  });

  it('edits and cancels drafts, and asks for what is missing', async () => {
    const t = await ready();
    const card = await t.text(OWNER, 'Tunde buy 2 carton indomie, 18k, e pay');
    expect(texts(await t.tap(OWNER, button(card, 'sale:edit:')))).toMatch(/Send the correct sale/);
    const card2 = await t.text(OWNER, 'Tunde buy 3 carton indomie, 27k, e pay');
    expect(texts(card2)).toMatch(/₦27,000/);
    expect(texts(await t.tap(OWNER, button(card2, 'sale:cancel:')))).toMatch(/cancel/i);
    expect(texts(await t.tap(OWNER, button(card2, 'sale:save:')))).toMatch(/expire/);

    t.ai.textOverrides.set('Sade bought rice', { intent: 'record_sale', customer_name: 'Sade', items: 'rice', amount: undefined, paid: undefined, language: 'en' });
    expect(texts(await t.text(OWNER, 'Sade bought rice'))).toMatch(/How much was the sale/);
    const ask = await t.text(OWNER, '7,500');
    expect(texts(ask)).toMatch(/pay, or is it on credit/);
    const c3 = await t.tap(OWNER, button(ask, 'sale:credit:'));
    expect(texts(c3)).toMatch(/Status: Credit · no due date/);
    await t.tap(OWNER, button(c3, 'sale:save:'));
    expect(t.repo.debtors(1)).toMatchObject([{ name: 'Sade', owed_kobo: 750_000 }]);
  });
});

describe('who owes, PIN and debt payments', () => {
  async function withDebt() {
    const t = await ready();
    const c1 = await t.text(OWNER, 'Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday');
    await t.tap(OWNER, button(c1, 'sale:save:'));
    const c2 = await t.text(OWNER, 'Chika carry 1 bag rice for credit, 60k, she go pay tomorrow');
    await t.tap(OWNER, button(c2, 'sale:save:'));
    return t;
  }

  it('asks for the PIN, deletes it, then lists debtors with reminder buttons', async () => {
    const t = await withDebt();
    expect(texts(await t.text(OWNER, 'Who dey owe me?'))).toMatch(/Send your PIN/);
    const out = await t.text(OWNER, PIN);
    expect(out[0]).toMatchObject({ type: 'delete' });
    const s = texts(out);
    expect(s).toMatch(/Who dey owe you<\/b> \(total ₦75,000\)/);
    expect(s).toMatch(/Mama Ngozi · <b>₦15,000<\/b> · due Fri/);
    expect(s).toMatch(/Chika · <b>₦60,000<\/b>/);
    const remind = await t.tap(OWNER, button(out, 'rem:'));
    expect(texts(remind)).toMatch(/Forward this message give/);
    expect(texts(remind)).toMatch(/Good day .*, na Emmy Provisions dey greet you/);
  });

  it('stays unlocked for a while, then asks again', async () => {
    const t = await withDebt();
    await t.text(OWNER, 'who dey owe me');
    await t.text(OWNER, PIN);
    expect(texts(await t.text(OWNER, 'who dey owe me'))).toMatch(/Who dey owe you/);
    t.advance(11 * 60_000);
    expect(texts(await t.text(OWNER, 'who dey owe me'))).toMatch(/Send your PIN/);
  });

  it('cancels after three wrong PINs and locks for a while', async () => {
    const t = await withDebt();
    await t.text(OWNER, 'who dey owe me');
    expect(texts(await t.text(OWNER, '1111'))).toMatch(/2 more try/);
    expect(texts(await t.text(OWNER, '2222'))).toMatch(/1 more try/);
    expect(texts(await t.text(OWNER, '3333'))).toMatch(/Too many wrong PIN/);
    expect(texts(await t.text(OWNER, 'who dey owe me'))).toMatch(/Too many wrong PIN/);
    t.advance(16 * 60_000);
    await t.text(OWNER, 'who dey owe me');
    expect(texts(await t.text(OWNER, PIN))).toMatch(/Who dey owe you/);
  });

  it('records a debt payment as cash unless the feed shows it', async () => {
    const t = await withDebt();
    expect(texts(await t.text(OWNER, 'Mama Ngozi don pay 10k'))).toMatch(/I record ₦10,000 from Mama Ngozi\. E still owe <b>₦5,000<\/b>[\s\S]*record am as cash/);
    await t.cmd(OWNER, 'sim_credit', '60000 CHIKA EZE Access');
    expect(texts(await t.text(OWNER, 'Chika don pay 60k'))).toMatch(/E don clear finish[\s\S]*I see this money for your feed/);
    expect(texts(await t.text(OWNER, 'Bisi don pay 5k'))).toMatch(/no dey owe you anything/);
    // That credit is now used, so it cannot also clear a receipt.
    expect(texts(await t.text(OWNER, 'Chika say e don send 60k'))).toMatch(/already cover another order/);
  });

  it('reminds the owner on the due date, once', async () => {
    const t = await withDebt();
    t.setNow('2026-12-11T07:00:00Z'); // 8am Friday in Lagos: before the reminder hour
    expect(t.engine.dueReminders()).toEqual([]);
    t.setNow('2026-12-11T08:30:00Z'); // 9:30am
    const r = t.engine.dueReminders();
    expect(r).toHaveLength(1);
    expect(r[0].chatId).toBe(OWNER.id);
    const s = texts(r[0].messages);
    expect(s).toMatch(/2 debts due today/);
    expect(s).toMatch(/Mama Ngozi/);
    expect(s).toMatch(/Chika/);
    expect(t.engine.dueReminders()).toEqual([]);
  });
});

describe('reports, export and delete', () => {
  it('shows today\'s totals with a chart, then a weekly chart', async () => {
    const t = await ready();
    await t.cmd(OWNER, 'sim_credit', '85000 CHINEDU OKAFOR GTBank');
    await t.text(OWNER, 'Chinedu say e don send 85k');
    await t.text(OWNER, 'skip');
    const c = await t.text(OWNER, 'Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday');
    await t.tap(OWNER, button(c, 'sale:save:'));
    await t.text(OWNER, 'Kemi say e don send 5k'); // blocked check

    await t.text(OWNER, 'Wetin I sell today?');
    const out = await t.text(OWNER, PIN);
    const s = texts(out);
    expect(s).toMatch(/Wetin you sell today/);
    expect(s).toMatch(/Paid: <b>₦85,000<\/b> \(1 sale, 1 verified for feed\)/);
    expect(s).toMatch(/Credit: <b>₦15,000<\/b>/);
    expect(s).toMatch(/Still owed \(all customers\): <b>₦15,000<\/b>/);
    expect(s).toMatch(/2 payment checks, 1 blocked/);
    const photo = out.find((o) => o.type === 'photo');
    expect(photo && photo.type === 'photo' && photo.png.subarray(0, 4).equals(PNG)).toBe(true);

    const week = await t.text(OWNER, 'wetin i sell this week');
    expect(texts(week)).toMatch(/this week \(from Mon/);
    expect(week.some((o) => o.type === 'photo')).toBe(true);
  });

  it('exports CSVs behind the PIN', async () => {
    const t = await ready();
    const c = await t.text(OWNER, 'Tunde buy 2 carton indomie, 18k, e pay');
    await t.tap(OWNER, button(c, 'sale:save:'));
    expect(texts(await t.cmd(OWNER, 'export'))).toMatch(/PIN/);
    const out = await t.text(OWNER, PIN);
    const docs = out.filter((o) => o.type === 'document');
    expect(docs.map((d) => d.type === 'document' && d.filename)).toEqual(['casha-sales.csv', 'casha-payment-checks.csv', 'casha-debts.csv']);
    const sales = docs[0].type === 'document' ? docs[0].content.toString() : '';
    expect(sales).toMatch(/Tunde,2 carton indomie,18000.00,paid,no/);
  });

  it('deletes a sale only after the PIN', async () => {
    const t = await ready();
    const c = await t.text(OWNER, 'Tunde buy 2 carton indomie, 18k, e pay');
    const saved = await t.tap(OWNER, button(c, 'sale:save:'));
    expect(texts(await t.tap(OWNER, button(saved, 'sdel:')))).toMatch(/PIN/);
    expect(t.repo.allSales(1)).toHaveLength(1);
    expect(texts(await t.text(OWNER, PIN))).toMatch(/Sale deleted|sale don delete/i);
    expect(t.repo.allSales(1)).toHaveLength(0);
  });
});
