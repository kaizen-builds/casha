/**
 * Scripted end-to-end demo with the real AI chain (keys from env/.env), no Telegram needed.
 *   npm run sim
 * Uses a throwaway in-memory database and the stub-free Engine, exactly as the bot does.
 */
import 'dotenv/config';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { aiBackendsFromEnv } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { Repo } from '../src/db/repo.js';
import { OpenAICompatibleBackend } from '../src/ai/backend.js';
import { AiService } from '../src/ai/service.js';
import { ffmpegOggToMp3 } from '../src/media/audio.js';
import { Engine } from '../src/engine/engine.js';
import type { Incoming, Outgoing } from '../src/engine/types.js';

const backends = aiBackendsFromEnv(process.env).map((b) => new OpenAICompatibleBackend(b, 45000));
const repo = new Repo(openDatabase(':memory:'));
const engine = new Engine({ repo, ai: new AiService(backends, (m) => console.log('   ' + m)), convertAudio: ffmpegOggToMp3('ffmpeg'), options: { botUsername: 'Cashapay_bot' } });
const OWNER = { id: 1, firstName: 'Emmy' };
const STAFF = { id: 2, firstName: 'Bayo' };
mkdirSync('./sim-output', { recursive: true });
let mid = 1, last: Outgoing[] = [];

const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function show(outs: Outgoing[], who: { id: number }) {
  last = outs;
  for (const o of outs) {
    const to = o.type !== 'delete' && o.chatId && o.chatId !== who.id ? ` [→ ${o.chatId === STAFF.id ? 'staff' : 'owner'}]` : '';
    if (o.type === 'text') {
      console.log(`🤖${to} ${strip(o.text).replace(/\n/g, '\n   ')}`);
      if (o.buttons) console.log('   ' + o.buttons.flat().map((b) => `[${b.text}]`).join(' '));
    } else if (o.type === 'photo') { const f = `./sim-output/chart-${mid}.png`; writeFileSync(f, o.png); console.log(`🤖${to} 🖼️ chart → ${f}${o.caption ? ' · ' + strip(o.caption).replace(/\n/g, ' | ') : ''}`); }
    else if (o.type === 'delete') console.log('   (Casha deleted the message)');
  }
}
async function send(who: typeof OWNER, label: string, msg: Incoming) {
  console.log(`\n👤 ${who === STAFF ? 'staff' : 'owner'}: ${label}`);
  const t = Date.now();
  show(await engine.handle(who, msg), who);
  console.log(`   ⏱ ${Date.now() - t}ms`);
}
const text = (s: string, who = OWNER) => send(who, s, { type: 'text', text: s, messageId: mid++ });
const cmd = (c: string, args = '', who = OWNER) => send(who, `/${c} ${args}`.trim(), { type: 'command', command: c as never, args, messageId: mid++ });
const tap = (prefix: string, who = OWNER) => {
  const b = last.flatMap((o) => (o.type === 'text' && o.buttons ? o.buttons.flat() : [])).find((x) => x.data.startsWith(prefix));
  if (!b) throw new Error(`no button ${prefix}`);
  return send(who, `[tap ${b.text}]`, { type: 'callback', data: b.data });
};
const photo = (f: string, caption?: string) => send(OWNER, `📸 ${f}${caption ? ` "${caption}"` : ''}`, { type: 'photo', image: readFileSync(f), mimeType: 'image/jpeg', caption, messageId: mid++ });
const voice = (f: string) => send(OWNER, `🎙️ ${f}`, { type: 'voice', audio: readFileSync(f), durationSec: 6, messageId: mid++ });

console.log(`AI chain: ${backends.map((b) => b.name).join(' → ') || 'rule parser only'}`);
console.log('\n=== 1. Onboarding ===');
await cmd('start'); await text('Emmy Paints & Hardware'); await text('1234'); await text('4826'); await text('4826');
console.log('\n=== Staff invite ===');
await cmd('addstaff');
const code = (last.find((o) => o.type === 'text') as { text: string }).text.match(/start=(join_[a-f0-9]+)/)![1];
await cmd('start', code, STAFF);

console.log('\n=== 2. Payment alert (/sim_credit → same path as the Paystack webhook) ===');
await cmd('sim_credit', '85000 CHINEDU OKAFOR GTBank');
await tap('cr:sale:');
await text('2 bags of cement and 1 drum of paint');

console.log('\n=== 3. Receipt checks ===');
await photo('samples/receipt-fake.jpg');
await cmd('sim_credit', '40000 IBRAHIM MUSA Zenith');
await photo('samples/receipt-wrong-amount.jpg');
await cmd('sim_credit', '85000 CHINEDU OKAFOR GTBank ref=FT-DEMO-2');
await photo('samples/receipt-real.jpg');
console.log('\n--- same receipt forwarded again (duplicate claim) ---');
await photo('samples/receipt-real.jpg');

console.log('\n=== 4. Books by Pidgin voice note + text ===');
await voice('samples/voice-debt-pidgin.ogg');
await tap('sale:save:');
await text('Baba Tunde buy 5 tins of emulsion, 25k, him don pay');
await tap('sale:save:');

console.log('\n=== 5. Questions ===');
await text('who dey owe me?');
await text('4826');
await text('wetin I sell today?');
console.log('\n--- staff cannot see totals ---');
await text('wetin I sell today?', STAFF);
