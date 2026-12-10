import 'dotenv/config';

export interface AiBackendConfig {
  name: string;
  apiKey: string;
  baseURL: string;
  model: string;
  /** Which kinds of input this backend is used for. */
  handles: ('text' | 'image' | 'audio')[];
}

export interface Config {
  telegramToken: string;
  ai: AiBackendConfig[];
  aiTimeoutMs: number;
  databasePath: string;
  ffmpegPath: string;
  timezone: string;
  /** Enables the hidden /sim_credit command that adds test credits to the feed. */
  simCreditEnabled: boolean;
  port?: number;
  /** Paystack secret key (use sk_test_... for the demo). Turns on per-shop Casha accounts and the webhook. */
  paystackSecretKey?: string;
  /** Bank for new shop accounts. Defaults to test-bank with a test key. */
  paystackPreferredBank?: string;
  /** Paystack needs an email per customer; Casha makes one per shop at this domain. */
  paystackEmailDomain: string;
  reminderHourLocal: number;
  pinUnlockMinutes: number;
  maxVoiceSeconds: number;
}

/**
 * TELEGRAM_BOT_TOKEN sometimes holds the whole pasted BotFather message. Pull out just the token.
 * Never log the value.
 */
export function extractTelegramToken(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const m = raw.match(/\d{6,12}:[A-Za-z0-9_-]{30,}/);
  return m ? m[0] : undefined;
}

/** Where the SQLite file lives. DATA_DIR (e.g. a Railway volume at /data) wins over DATABASE_PATH. */
export function databasePathFromEnv(env: NodeJS.ProcessEnv): string {
  const dir = env.DATA_DIR?.trim();
  if (dir) return `${dir.replace(/\/+$/, '')}/casha.db`;
  return env.DATABASE_PATH?.trim() || './data/casha.db';
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const v = env[key]?.trim();
  if (!v) throw new Error(`Missing required environment variable ${key}. See .env.example.`);
  return v;
}

/** Builds the AI fallback chain from the environment. Order matters: first that works wins. */
export function aiBackendsFromEnv(env: NodeJS.ProcessEnv): AiBackendConfig[] {
  const backends: AiBackendConfig[] = [];
  const openservKey = env.OPENSERV_API_KEY?.trim();
  const openservUrl = env.OPENSERV_BASE_URL?.trim() || 'https://inference-api.openserv.ai/v1';
  if (openservKey) {
    backends.push({
      name: 'openserv-primary',
      apiKey: openservKey,
      baseURL: openservUrl,
      model: env.OPENSERV_MODEL?.trim() || 'gemini-3-flash-preview',
      handles: ['text', 'image', 'audio'],
    });
    backends.push({
      name: 'openserv-fast-text',
      apiKey: openservKey,
      baseURL: openservUrl,
      model: env.OPENSERV_FALLBACK_MODEL?.trim() || 'gpt-5.4-mini',
      handles: ['text'],
    });
  }
  const geminiKey = env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    backends.push({
      name: 'gemini-direct',
      apiKey: geminiKey,
      // Google's OpenAI-compatible endpoint, so the same client code works.
      baseURL: env.GEMINI_BASE_URL?.trim() || 'https://generativelanguage.googleapis.com/v1beta/openai/',
      model: env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash',
      handles: ['text', 'image', 'audio'],
    });
    // Same key, lighter model: used when the main Gemini model is missing (404) or rate-limited (429).
    backends.push({
      name: 'gemini-direct-lite',
      apiKey: geminiKey,
      baseURL: env.GEMINI_BASE_URL?.trim() || 'https://generativelanguage.googleapis.com/v1beta/openai/',
      model: env.GEMINI_FALLBACK_MODEL?.trim() || 'gemini-3.5-flash-lite',
      handles: ['text', 'image', 'audio'],
    });
  }
  return backends;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const ai = aiBackendsFromEnv(env);
  if (ai.length === 0) {
    console.warn('[casha] No AI keys set. Text falls back to the built-in rule parser; photos and voice notes will not work.');
  }
  return {
    telegramToken: (() => {
      const t = extractTelegramToken(required(env, 'TELEGRAM_BOT_TOKEN'));
      if (!t) throw new Error('TELEGRAM_BOT_TOKEN is set but no bot token (123456:ABC...) was found in it.');
      return t;
    })(),
    ai,
    aiTimeoutMs: Number(env.AI_TIMEOUT_MS ?? 30000),
    databasePath: databasePathFromEnv(env),
    ffmpegPath: env.FFMPEG_PATH?.trim() || 'ffmpeg',
    timezone: env.TIMEZONE?.trim() || 'Africa/Lagos',
    simCreditEnabled: (env.SIM_CREDIT_ENABLED ?? 'true').toLowerCase() === 'true',
    // The HTTP server (health + Paystack webhook) always runs; Railway sets PORT, locally it's 8080.
    port: Number(env.PORT || 8080),
    paystackSecretKey: env.PAYSTACK_SECRET_KEY?.trim() || undefined,
    paystackPreferredBank: env.PAYSTACK_PREFERRED_BANK?.trim() || undefined,
    paystackEmailDomain: env.PAYSTACK_EMAIL_DOMAIN?.trim() || 'example.com',
    reminderHourLocal: Number(env.REMINDER_HOUR ?? 9),
    pinUnlockMinutes: Number(env.PIN_UNLOCK_MINUTES ?? 10),
    maxVoiceSeconds: Number(env.MAX_VOICE_SECONDS ?? 120),
  };
}
