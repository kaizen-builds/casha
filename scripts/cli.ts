/**
 * Talk to Casha in your terminal, without Telegram. Handy for trying flows before you create a bot.
 *
 *   npm run chat                 # uses AI keys from .env if set, else the built-in rule parser
 *
 * Type messages as you would in Telegram. Extras:
 *   /start, /sim_credit 85000 CHINEDU OKAFOR GTBank, /report, /owing, /export ...
 *   photo ./receipt.jpg [caption]   send a picture
 *   voice ./note.ogg                send a voice note (needs ffmpeg)
 *   #2                              tap button number 2
 *   as staff                        switch to a second user (as owner switches back)
 */
import 'dotenv/config';
import { createInterface } from 'node:readline';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { stdin, stdout } from 'node:process';
import { aiBackendsFromEnv } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { Repo } from '../src/db/repo.js';
import { OpenAICompatibleBackend } from '../src/ai/backend.js';
import { AiService } from '../src/ai/service.js';
import { ffmpegOggToMp3 } from '../src/media/audio.js';
import { Engine } from '../src/engine/engine.js';
import { COMMANDS, type CommandName, type Outgoing } from '../src/engine/types.js';

const db = openDatabase(process.env.CLI_DATABASE_PATH ?? './data/cli.db');
const repo = new Repo(db);
const backends = aiBackendsFromEnv(process.env).map((b) => new OpenAICompatibleBackend(b, 30000));
const engine = new Engine({ repo, ai: new AiService(backends), convertAudio: ffmpegOggToMp3(process.env.FFMPEG_PATH || 'ffmpeg'), options: { botUsername: 'YourCashaBot' } });

const users = { owner: { id: 1, firstName: 'Owner' }, staff: { id: 2, firstName: 'Staff' } };
let who = users.owner;
let lastButtons: { text: string; data: string }[] = [];
let msgId = 1;
mkdirSync('./out', { recursive: true });

function show(outs: Outgoing[]): void {
  lastButtons = [];
  for (const o of outs) {
    if (o.type === 'delete') {
      console.log('  (Casha deleted your message)');
      continue;
    }
    const to = o.chatId && o.chatId !== who.id ? ` [to user ${o.chatId}]` : '';
    if (o.type === 'text') {
      console.log(`\nCasha${to}: ${o.text.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')}`);
      for (const b of o.buttons?.flat() ?? []) {
        lastButtons.push(b);
        console.log(`  #${lastButtons.length} [${b.text}]`);
      }
    } else if (o.type === 'photo') {
      const f = `./out/chart-${Date.now()}.png`;
      writeFileSync(f, o.png);
      console.log(`\nCasha${to}: 🖼  chart saved to ${f}`);
    } else if (o.type === 'document') {
      const f = `./out/${o.filename}`;
      writeFileSync(f, o.content);
      console.log(`\nCasha${to}: 📎 ${f}`);
    }
  }
}

console.log(`Casha terminal chat. AI: ${backends.map((b) => b.name).join(' -> ') || 'rule parser only (set OPENSERV_API_KEY or GEMINI_API_KEY for photos and voice)'}`);
console.log('Start with /start. Type "exit" to quit.\n');
const rl = createInterface({ input: stdin, output: stdout, terminal: stdin.isTTY });
const prompt = () => stdout.write(`\n${who === users.owner ? 'owner' : 'staff'}> `);
prompt();
for await (const raw of rl) {
  const line = raw.trim();
  if (!stdin.isTTY) console.log(line);
  if (line === 'exit') break;
  if (!line) {
    prompt();
    continue;
  }
  if (line === 'as staff' || line === 'as owner') {
    who = line === 'as staff' ? users.staff : users.owner;
    prompt();
    continue;
  }
  try {
    if (/^#\d+$/.test(line)) {
      const b = lastButtons[Number(line.slice(1)) - 1];
      if (b) show(await engine.handle(who, { type: 'callback', data: b.data }));
    } else if (line.startsWith('photo ')) {
      const [, path, ...cap] = line.split(' ');
      const mime = path.endsWith('.png') ? 'image/png' : 'image/jpeg';
      show(await engine.handle(who, { type: 'photo', image: readFileSync(path), mimeType: mime, caption: cap.join(' ') || undefined, messageId: msgId++ }));
    } else if (line.startsWith('voice ')) {
      show(await engine.handle(who, { type: 'voice', audio: readFileSync(line.slice(6).trim()), durationSec: 10, messageId: msgId++ }));
    } else if (line.startsWith('/')) {
      const [cmd, ...rest] = line.slice(1).split(' ');
      if (!COMMANDS.includes(cmd as CommandName)) console.log('Unknown command');
      else show(await engine.handle(who, { type: 'command', command: cmd as CommandName, args: rest.join(' '), messageId: msgId++ }));
    } else {
      show(await engine.handle(who, { type: 'text', text: line, messageId: msgId++ }));
    }
  } catch (err) {
    console.error('Error:', (err as Error).message);
  }
  prompt();
}
rl.close();
db.close();
