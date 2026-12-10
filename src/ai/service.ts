import type { ChatBackend, ContentPart } from './backend.js';
import {
  ReceiptSchema,
  RECEIPT_JSON_SCHEMA,
  TextIntentSchema,
  TEXT_INTENT_JSON_SCHEMA,
  extractJson,
  type ReceiptReading,
  type TextIntent,
} from './schemas.js';
import { intentSystemPrompt, receiptSystemPrompt, TRANSCRIBE_PROMPT, type ReceiptContext } from './prompts.js';
import { ruleParse } from './ruleParser.js';

export interface IntentContext {
  today: string;
  timezone: string;
  customers: string[];
}

/** What the engine needs from AI. Tests replace this with a stub. */
export interface Ai {
  parseText(text: string, ctx: IntentContext): Promise<TextIntent>;
  readReceipt(image: Buffer, mimeType: string, caption?: string, ctx?: ReceiptContext): Promise<ReceiptReading | null>;
  transcribe(mp3: Buffer): Promise<string | null>;
}

type Logger = (msg: string) => void;

/**
 * Runs each request down the fallback chain: OpenServ Gemini, then OpenServ gpt-5.4-mini (text only),
 * then Gemini direct. Text has a last resort: the built-in rule parser.
 */
export class AiService implements Ai {
  constructor(
    private readonly backends: ChatBackend[],
    private readonly log: Logger = (m) => console.warn(m),
  ) {}

  private async firstThatWorks<T>(kind: 'text' | 'image' | 'audio', run: (b: ChatBackend) => Promise<T>): Promise<T | null> {
    for (const b of this.backends.filter((x) => x.handles.includes(kind))) {
      try {
        return await run(b);
      } catch (err) {
        this.log(`[ai] ${b.name} failed for ${kind}: ${(err as Error).message}`);
      }
    }
    return null;
  }

  async parseText(text: string, ctx: IntentContext): Promise<TextIntent> {
    const result = await this.firstThatWorks('text', async (b) => {
      const raw = await b.complete({
        system: intentSystemPrompt(ctx),
        parts: [{ type: 'text', text }],
        jsonSchema: { name: 'casha_intent', schema: TEXT_INTENT_JSON_SCHEMA as unknown as Record<string, unknown> },
      });
      return TextIntentSchema.parse(extractJson(raw));
    });
    return result ?? ruleParse(text);
  }

  async readReceipt(image: Buffer, mimeType: string, caption?: string, ctx?: ReceiptContext): Promise<ReceiptReading | null> {
    const parts: ContentPart[] = [{ type: 'image', mimeType, base64: image.toString('base64') }];
    if (caption) parts.push({ type: 'text', text: `Vendor's caption: ${caption}` });
    return this.firstThatWorks('image', async (b) => {
      const raw = await b.complete({
        system: receiptSystemPrompt(ctx),
        parts,
        jsonSchema: { name: 'casha_receipt', schema: RECEIPT_JSON_SCHEMA as unknown as Record<string, unknown> },
      });
      return ReceiptSchema.parse(extractJson(raw));
    });
  }

  async transcribe(mp3: Buffer): Promise<string | null> {
    return this.firstThatWorks('audio', async (b) => {
      const raw = await b.complete({
        system: TRANSCRIBE_PROMPT,
        parts: [
          { type: 'audio', format: 'mp3', base64: mp3.toString('base64') },
          { type: 'text', text: 'Transcribe this voice note.' },
        ],
      });
      const text = raw.trim();
      if (!text) throw new Error('Empty transcript');
      return text;
    });
  }
}
