import OpenAI from 'openai';
import type { AiBackendConfig } from '../config.js';

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; base64: string }
  | { type: 'audio'; format: 'mp3'; base64: string };

export interface CompletionRequest {
  system: string;
  parts: ContentPart[];
  /** When set, ask for structured JSON output that follows this JSON Schema. */
  jsonSchema?: { name: string; schema: Record<string, unknown> };
}

/** One model endpoint. Every backend here speaks the OpenAI chat format. */
export interface ChatBackend {
  readonly name: string;
  readonly handles: ReadonlyArray<'text' | 'image' | 'audio'>;
  complete(req: CompletionRequest): Promise<string>;
}

export class OpenAICompatibleBackend implements ChatBackend {
  readonly name: string;
  readonly handles: ReadonlyArray<'text' | 'image' | 'audio'>;
  private readonly client: OpenAI;
  private readonly model: string;
  private structuredSupported = true;

  constructor(cfg: AiBackendConfig, timeoutMs: number) {
    this.name = cfg.name;
    this.handles = cfg.handles;
    this.model = cfg.model;
    this.client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL, timeout: timeoutMs, maxRetries: 0 }); // the next model in the chain is the retry
  }

  async complete(req: CompletionRequest): Promise<string> {
    const content = req.parts.map((p) => {
      if (p.type === 'text') return { type: 'text' as const, text: p.text };
      if (p.type === 'image') return { type: 'image_url' as const, image_url: { url: `data:${p.mimeType};base64,${p.base64}` } };
      return { type: 'input_audio' as const, input_audio: { data: p.base64, format: p.format } };
    });
    const base = {
      model: this.model,
      temperature: 0,
      messages: [
        { role: 'system' as const, content: req.system },
        { role: 'user' as const, content },
      ],
    };
    if (req.jsonSchema && this.structuredSupported) {
      try {
        const res = await this.client.chat.completions.create({
          ...base,
          response_format: { type: 'json_schema', json_schema: { name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: true } },
        });
        return res.choices[0]?.message?.content ?? '';
      } catch (err) {
        // Some OpenAI-compatible gateways reject json_schema. Remember that and fall back to prompt-only JSON.
        if (err instanceof OpenAI.APIError && err.status === 400) {
          this.structuredSupported = false;
        } else {
          throw err;
        }
      }
    }
    const res = await this.client.chat.completions.create(base);
    return res.choices[0]?.message?.content ?? '';
  }
}
