import { describe, expect, it } from 'vitest';
import { databasePathFromEnv, extractTelegramToken, loadConfig } from '../src/config.js';
import { OWNER, StubPaystack, setup, texts } from './helpers.js';

describe('config for Railway', () => {
  it('pulls the bot token out of a pasted BotFather message', () => {
    const pasted = 'Done! Congratulations on your new bot.\nUse this token to access the HTTP API:\n1234567890:AAH_fake-token-for-tests-only-XXXXXXXXXXX\nKeep your token secure';
    expect(extractTelegramToken(pasted)).toBe('1234567890:AAH_fake-token-for-tests-only-XXXXXXXXXXX');
    expect(extractTelegramToken('nothing here')).toBeUndefined();
    expect(() => loadConfig({ TELEGRAM_BOT_TOKEN: 'not a token' })).toThrow(/no bot token/);
  });
  it('puts SQLite on the DATA_DIR volume and always serves HTTP', () => {
    expect(databasePathFromEnv({ DATA_DIR: '/data/' })).toBe('/data/casha.db');
    expect(databasePathFromEnv({})).toBe('./data/casha.db');
    const c = loadConfig({ TELEGRAM_BOT_TOKEN: '1234567890:AAH_fake-token-for-tests-only-XXXXXXXXXXX' });
    expect(c.port).toBe(8080);
    expect(loadConfig({ TELEGRAM_BOT_TOKEN: '1234567890:AAH_fake-token-for-tests-only-XXXXXXXXXXX', PORT: '3000' }).port).toBe(3000);
  });
});

describe('/sim_credit uses the webhook code path', () => {
  it('routes by the shop account number, stores as source=sim, and never counts a reference twice', async () => {
    const t = setup('2026-12-10T13:14:00Z', { paystack: new StubPaystack() });
    await t.onboard();
    const out = await t.cmd(OWNER, 'sim_credit', '85000 CHINEDU OKAFOR GTBank ref=FT123');
    expect(texts(out)).toMatch(/85,000[\s\S]*CHINEDU OKAFOR/);
    const rows = t.db.prepare('SELECT * FROM credits').all() as { source: string; reference: string; shop_id: number }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'sim', reference: 'FT123', shop_id: 1 });
    expect(texts(await t.cmd(OWNER, 'sim_credit', '85000 CHINEDU OKAFOR GTBank ref=FT123'))).toMatch(/already recorded/);
    expect(t.db.prepare('SELECT COUNT(*) n FROM credits').get()).toEqual({ n: 1 });
  });
  it('still works for a shop with no Casha account number yet (no Paystack key)', async () => {
    const t = setup();
    await t.onboard();
    expect(texts(await t.cmd(OWNER, 'sim_credit', '5000 ADA OBI'))).toMatch(/5,000[\s\S]*ADA OBI/);
  });
});
