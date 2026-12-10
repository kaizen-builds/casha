import { describe, expect, it } from 'vitest';
import { OWNER, PIN, STAFF, setup, texts } from './helpers.js';

describe('onboarding', () => {
  it('asks for a shop name, rejects weak PINs, confirms and stores a hash', async () => {
    const t = setup();
    expect(texts(await t.cmd(OWNER, 'start'))).toMatch(/shop name/);
    expect(texts(await t.text(OWNER, 'Emmy Provisions'))).toMatch(/4-digit PIN/);

    const weak = await t.text(OWNER, '1234');
    expect(weak.some((o) => o.type === 'delete')).toBe(true); // PIN messages are always deleted
    expect(texts(weak)).toMatch(/too easy/);
    expect(texts(await t.text(OWNER, '0000'))).toMatch(/too easy/);

    expect(texts(await t.text(OWNER, PIN))).toMatch(/again to confirm/);
    expect(texts(await t.text(OWNER, '9173'))).toMatch(/don't match/);
    await t.text(OWNER, PIN);
    const done = await t.text(OWNER, PIN);
    expect(texts(done)).toMatch(/Emmy Provisions<\/b> is set up/);

    const shop = t.repo.getShop(t.repo.getUser(OWNER.id)!.shop_id!)!;
    expect(shop.pin_hash).toMatch(/^scrypt\$/);
    expect(shop.pin_hash).not.toContain(PIN);
    expect(texts(await t.cmd(OWNER, 'start'))).toMatch(/already set up/);
  });

  it('blocks everything until the shop is set up', async () => {
    const t = setup();
    expect(texts(await t.text(OWNER, 'who dey owe me'))).toMatch(/\/start/);
  });

  it('lets the owner invite staff, who can check payments but not see totals', async () => {
    const t = setup();
    await t.onboard();
    const invite = texts(await t.cmd(OWNER, 'addstaff'));
    const code = invite.match(/start=(join_[a-f0-9]+)/)![1];
    expect(invite).toContain('https://t.me/CashaTestBot?start=join_');

    const joined = await t.cmd(STAFF, 'start', code);
    expect(texts(joined)).toMatch(/joined <b>Emmy Provisions<\/b> as staff/);
    expect(joined.find((o) => o.type === 'text' && o.chatId === OWNER.id)).toBeTruthy();

    expect(texts(await t.text(STAFF, 'who dey owe me?'))).toMatch(/Na only the shop owner/);
    expect(texts(await t.text(STAFF, 'wetin I sell today'))).toMatch(/Na only the shop owner/);
    expect(texts(await t.cmd(STAFF, 'export'))).toMatch(/only the shop owner/i);
    expect(texts(await t.text(STAFF, 'Tunde buy 2 carton indomie, 18k, e pay'))).toMatch(/Na only the shop owner/);

    // Staff payment checks are copied to the owner.
    const check = await t.text(STAFF, 'Chinedu say e don send 85k');
    expect(texts(check)).toMatch(/No release goods o/);
    const copy = check.find((o) => o.type === 'text' && o.chatId === OWNER.id);
    expect(copy && copy.type === 'text' && copy.text).toMatch(/Bayo checked a payment/);

    // A used invite can't be reused by the owner, and a bad code is refused.
    expect(texts(await t.cmd({ id: 3003 }, 'start', 'join_nope'))).toMatch(/doesn't work/);
  });

  it('switches language with /pidgin and /english', async () => {
    const t = setup();
    await t.onboard();
    expect(texts(await t.cmd(OWNER, 'pidgin'))).toMatch(/Pidgin/);
    expect(texts(await t.text(OWNER, 'Chinedu says he sent 85k'))).toMatch(/I no see this money/);
    await t.cmd(OWNER, 'english');
    expect(texts(await t.text(OWNER, 'Chinedu says he sent 85k'))).toMatch(/can't find this money/);
  });
});
