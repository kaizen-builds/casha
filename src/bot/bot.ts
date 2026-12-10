import { Bot, InlineKeyboard, InputFile, type Context } from 'grammy';
import type { Engine } from '../engine/engine.js';
import { COMMANDS, type CommandName, type Incoming, type Outgoing } from '../engine/types.js';
import { messages } from '../i18n/messages.js';
import { laneRunner } from './lanes.js';

/** Bot API limit for files a bot can download. */
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;

async function download(ctx: Context, token: string): Promise<Buffer> {
  const file = await ctx.getFile();
  if (!file.file_path) throw new Error('Telegram gave no file path');
  if (file.file_size && file.file_size > MAX_DOWNLOAD_BYTES) throw new Error('File too large');
  const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`);
  if (!res.ok) throw new Error(`File download failed: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Sends engine output through the Bot API. */
export async function deliver(bot: Bot, chatId: number, outs: Outgoing[]): Promise<void> {
  for (const out of outs) {
    try {
      if (out.type === 'delete') {
        await bot.api.deleteMessage(chatId, out.messageId).catch(() => undefined);
        continue;
      }
      const target = out.chatId ?? chatId;
      if (out.type === 'text') {
        const reply_markup = out.buttons?.length ? InlineKeyboard.from(out.buttons.map((row) => row.map((b) => InlineKeyboard.text(b.text, b.data)))) : undefined;
        await bot.api.sendMessage(target, out.text, { parse_mode: 'HTML', reply_markup, link_preview_options: { is_disabled: true } });
      } else if (out.type === 'photo') {
        await bot.api.sendPhoto(target, new InputFile(out.png, 'casha-report.png'), { caption: out.caption, parse_mode: 'HTML' });
      } else if (out.type === 'document') {
        await bot.api.sendDocument(target, new InputFile(out.content, out.filename), { caption: out.caption, parse_mode: 'HTML' });
      }
    } catch (err) {
      console.error(`[bot] failed to send ${out.type} to ${out.type === 'delete' ? chatId : (out.chatId ?? chatId)}:`, (err as Error).message);
    }
  }
}

export function createBot(token: string, engine: Engine): Bot {
  const bot = new Bot(token);
  const lane = laneRunner();

  // Money and records stay out of group chats.
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== 'private') {
      if (ctx.message) await ctx.reply(messages('en').privateOnly).catch(() => undefined);
      return;
    }
    await next();
  });

  const typing = (ctx: Context) => ctx.replyWithChatAction('typing').catch(() => undefined);
  const run = async (ctx: Context, incoming: Incoming) => {
    if (!ctx.from || !ctx.chat) return;
    void typing(ctx);
    const t0 = Date.now();
    const outs = await engine.handle({ id: ctx.from.id, firstName: ctx.from.first_name }, incoming);
    const t1 = Date.now();
    await deliver(bot, ctx.chat.id, outs);
    // Where the time went, per message: thinking (AI, database, chart) vs sending to Telegram.
    console.log(`[perf] ${incoming.type} handled in ${t1 - t0}ms, sent in ${Date.now() - t1}ms`);
  };

  for (const command of COMMANDS) {
    bot.command(command, (ctx) =>
      lane(ctx, () =>
        run(ctx, { type: 'command', command: command as CommandName, args: typeof ctx.match === 'string' ? ctx.match : '', messageId: ctx.msg.message_id }),
      ),
    );
  }

  bot.on('message:text', (ctx) => lane(ctx, () => run(ctx, { type: 'text', text: ctx.msg.text, messageId: ctx.msg.message_id })));

  bot.on(['message:voice', 'message:audio'], (ctx) => lane(ctx, async () => {
    const media = ctx.msg.voice ?? ctx.msg.audio;
    if (!media) return;
    void typing(ctx); // show it while the file downloads, not after
    const audio = await download(ctx, token);
    await run(ctx, { type: 'voice', audio, durationSec: media.duration ?? 0, messageId: ctx.msg.message_id });
  }));

  bot.on('message:photo', (ctx) => lane(ctx, async () => {
    void typing(ctx);
    const image = await download(ctx, token); // ctx.getFile picks the largest size
    await run(ctx, { type: 'photo', image, mimeType: 'image/jpeg', caption: ctx.msg.caption, messageId: ctx.msg.message_id });
  }));

  // Screenshots sent "as file" arrive as documents.
  bot.on('message:document', (ctx) => lane(ctx, async () => {
    const mime = ctx.msg.document.mime_type ?? '';
    if (!mime.startsWith('image/')) return;
    void typing(ctx);
    const image = await download(ctx, token);
    await run(ctx, { type: 'photo', image, mimeType: mime, caption: ctx.msg.caption, messageId: ctx.msg.message_id });
  }));

  bot.on('callback_query:data', (ctx) => {
    void ctx.answerCallbackQuery().catch(() => undefined); // stop the button spinner at once, even if the chat is busy
    lane(ctx, async () => {
    // Remove the buttons so the same card can't be pressed twice.
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => undefined);
    await run(ctx, { type: 'callback', data: ctx.callbackQuery.data });
    });
  });

  bot.catch((err) => console.error('[bot] update failed:', err.error));
  return bot;
}

/** The command menu users see. /sim_credit stays hidden on purpose. */
export const MENU_COMMANDS = [
  { command: 'start', description: 'Set up your shop' },
  { command: 'account', description: 'Your Casha account number' },
  { command: 'report', description: 'Today’s sales and chart' },
  { command: 'owing', description: 'Who owes you' },
  { command: 'export', description: 'Download your records (CSV)' },
  { command: 'addstaff', description: 'Invite a staff member' },
  { command: 'staff', description: 'See or remove staff' },
  { command: 'pidgin', description: 'Reply in Pidgin' },
  { command: 'english', description: 'Reply in the language I write' },
  { command: 'help', description: 'What Casha can do' },
  { command: 'cancel', description: 'Cancel what we were doing' },
];
