import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { ffmpegOggToMp3 } from '../src/media/audio.js';
import { paystackEventToCredit, verifyPaystackSignature } from '../src/feed/paystackWebhook.js';
import { renderDailyChart, renderSummaryChart } from '../src/charts/salesChart.js';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

describe.skipIf(!hasFfmpeg)('voice note conversion', () => {
  it('turns Telegram-style OGG/Opus into MP3', async () => {
    // Make a 1-second OGG/Opus clip like a Telegram voice note.
    const gen = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'libopus', '-f', 'ogg', 'pipe:1']);
    expect(gen.status).toBe(0);
    const mp3 = await ffmpegOggToMp3()(gen.stdout);
    expect(mp3.length).toBeGreaterThan(1000);
    // MP3 starts with an ID3 tag or a frame sync.
    expect(mp3.subarray(0, 3).toString() === 'ID3' || (mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0)).toBe(true);
  });

  it('fails clearly on garbage input', async () => {
    await expect(ffmpegOggToMp3()(Buffer.from('not audio'))).rejects.toThrow(/ffmpeg exited/);
  });
});

describe('Paystack webhook seam', () => {
  const secret = 'sk_test_abc';
  const event = {
    event: 'charge.success',
    data: {
      amount: 8_500_000,
      currency: 'NGN',
      status: 'success',
      reference: 'T123',
      paid_at: '2026-12-10T13:14:00Z',
      customer: { first_name: 'Chinedu', last_name: 'Okafor', email: 'c@example.com' },
      authorization: { sender_name: 'CHINEDU OKAFOR', sender_bank: 'GTBank' },
    },
  };
  it('verifies the HMAC-SHA512 signature', () => {
    const raw = Buffer.from(JSON.stringify(event));
    const sig = createHmac('sha512', secret).update(raw).digest('hex');
    expect(verifyPaystackSignature(raw, sig, secret)).toBe(true);
    expect(verifyPaystackSignature(raw, sig, 'sk_test_other')).toBe(false);
    expect(verifyPaystackSignature(raw, undefined, secret)).toBe(false);
  });
  it('maps a successful charge to a feed credit and ignores the rest', () => {
    expect(paystackEventToCredit(event)).toMatchObject({ amountKobo: 8_500_000, senderName: 'CHINEDU OKAFOR', bank: 'GTBank', reference: 'T123' });
    expect(paystackEventToCredit({ ...event, event: 'transfer.success' })).toBeNull();
    expect(paystackEventToCredit({ ...event, data: { ...event.data, status: 'failed' } })).toBeNull();
  });
});

describe('charts', () => {
  it('render PNGs', () => {
    const a = renderSummaryChart({ title: 'Emmy Provisions', subtitle: 'Today', paidKobo: 8_500_000, creditKobo: 1_500_000, owedKobo: 7_500_000, labels: { paid: 'Paid', credit: 'Credit', owed: 'Still owed' } });
    const b = renderDailyChart({ title: 'Emmy Provisions', subtitle: 'This week', days: [{ label: 'Mon', paidKobo: 0, creditKobo: 0 }, { label: 'Tue', paidKobo: 5_000_000, creditKobo: 1_000_000 }], labels: { paid: 'Paid', credit: 'Credit' } });
    for (const png of [a, b]) expect(png.subarray(1, 4).toString()).toBe('PNG');
  });
});
