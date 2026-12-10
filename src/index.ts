import { loadConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { Repo } from './db/repo.js';
import { OpenAICompatibleBackend } from './ai/backend.js';
import { AiService } from './ai/service.js';
import { ffmpegOggToMp3 } from './media/audio.js';
import { Engine } from './engine/engine.js';
import { createBot, deliver, MENU_COMMANDS } from './bot/bot.js';
import { startServer } from './server.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(config.databasePath);
  const repo = new Repo(db);
  const ai = new AiService(config.ai.map((b) => new OpenAICompatibleBackend(b, config.aiTimeoutMs)));
  const engine = new Engine({
    repo,
    ai,
    convertAudio: ffmpegOggToMp3(config.ffmpegPath),
    options: {
      timezone: config.timezone,
      simCreditEnabled: config.simCreditEnabled,
      pinUnlockMinutes: config.pinUnlockMinutes,
      reminderHourLocal: config.reminderHourLocal,
      maxVoiceSeconds: config.maxVoiceSeconds,
    },
  });

  const bot = createBot(config.telegramToken, engine);
  const me = await bot.api.getMe();
  engine.setBotUsername(me.username ?? "");
  await bot.api.setMyCommands(MENU_COMMANDS).catch((e) => console.warn('[casha] setMyCommands failed:', e.message));

  const server = config.port
    ? startServer({ port: config.port, repo, paystackSecretKey: config.paystackSecretKey, paystackShopId: config.paystackShopId })
    : undefined;

  // Due-date reminders: check every 15 minutes; each sale is reminded at most once per day.
  const reminderTimer = setInterval(async () => {
    try {
      for (const r of engine.dueReminders()) await deliver(bot, r.chatId, r.messages);
    } catch (err) {
      console.error('[casha] reminder run failed:', err);
    }
  }, 15 * 60_000);

  const stop = async () => {
    clearInterval(reminderTimer);
    await bot.stop();
    server?.close();
    db.close();
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  console.log(`[casha] @${me.username} running. AI chain: ${config.ai.map((b) => `${b.name}(${b.model})`).join(' -> ') || 'rule parser only'}`);
  console.log(`[casha] Test feed command /sim_credit is ${config.simCreditEnabled ? 'ON' : 'OFF'}.`);
  await bot.start({ drop_pending_updates: false });
}

main().catch((err) => {
  console.error('[casha] fatal:', err);
  process.exit(1);
});
