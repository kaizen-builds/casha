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
    // Text goes to the fast model first: Gemini 3 Flash thinks before it answers and often took 12s+ for a
    // short Pidgin line. Photos and voice notes skip this one (it reads text only) and go to Gemini.
    backends.push({
      name: 'openserv-fast-text',
      apiKey: openservKey,
      baseURL: openservUrl,
      model: env.OPENSERV_FALLBACK_MODEL?.trim() || 'gpt-5.4-mini',
      handles: ['text'],
    });
    backends.push({
      name: 'openserv-primary',
      apiKey: openservKey,
      baseURL: openservUrl,
      model: env.OPENSERV_MODEL?.trim() || 'gemini-3-flash-preview',
      handles: ['text', 'image', 'audio'],
    });
  }
  const geminiKey = env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    backends.push({
      name: 'gemini-direct',
      apiKey: geminiKey,
      // Google's OpenAI-compatible endpoint, so the same client code works.
      baseURL: env.GEMINI_BASE_URL?.trim() || 'https://generativelanguage.googleapis.com/v1beta/openai/',
      model: env.GEMINI_MODEL?.trim() || 'gemini-3-flash-preview',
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
    telegramToken: required(env, 'TELEGRAM_BOT_TOKEN'),
    ai,
    aiTimeoutMs: Number(env.AI_TIMEOUT_MS ?? 12000),
    databasePath: env.DATABASE_PATH?.trim() || './data/casha.db',
    ffmpegPath: env.FFMPEG_PATH?.trim() || 'ffmpeg',
    timezone: env.TIMEZONE?.trim() || 'Africa/Lagos',
    simCreditEnabled: (env.SIM_CREDIT_ENABLED ?? 'true').toLowerCase() === 'true',
    port: env.PORT ? Number(env.PORT) : undefined,
    paystackSecretKey: env.PAYSTACK_SECRET_KEY?.trim() || undefined,
    paystackPreferredBank: env.PAYSTACK_PREFERRED_BANK?.trim() || undefined,
    paystackEmailDomain: env.PAYSTACK_EMAIL_DOMAIN?.trim() || 'example.com',
    reminderHourLocal: Number(env.REMINDER_HOUR ?? 9),
    pinUnlockMinutes: Number(env.PIN_UNLOCK_MINUTES ?? 10),
    maxVoiceSeconds: Number(env.MAX_VOICE_SECONDS ?? 120),
  };
}
