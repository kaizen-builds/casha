import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AiService } from '../src/ai/service.js';
import { OpenAICompatibleBackend, type ChatBackend, type CompletionRequest } from '../src/ai/backend.js';
import { aiBackendsFromEnv } from '../src/config.js';

class FakeBackend implements ChatBackend {
  calls: CompletionRequest[] = [];
  constructor(
    readonly name: string,
    readonly handles: ('text' | 'image' | 'audio')[],
    private readonly reply: string | Error,
  ) {}
  async complete(req: CompletionRequest): Promise<string> {
    this.calls.push(req);
    if (this.reply instanceof Error) throw this.reply;
    return this.reply;
  }
}

const ctx = { today: '2026-12-10', timezone: 'Africa/Lagos', customers: [] };
const intentJson = JSON.stringify({ intent: 'check_payment', language: 'pcm', customer_name: 'Chinedu', amount: 85000, bank: null, reference: null, time: null, items: null, paid: null, due: null, period: null, clarification: null });

describe('AI fallback chain', () => {
  it('builds the chain from env: OpenServ Gemini, OpenServ gpt-5.4-mini (text), then Gemini direct', () => {
    const chain = aiBackendsFromEnv({ OPENSERV_API_KEY: 'k1', GEMINI_API_KEY: 'k2' });
    expect(chain.map((b) => [b.name, b.model, b.handles.join('+')])).toEqual([
      ['openserv-primary', 'gemini-3-flash-preview', 'text+image+audio'],
      ['openserv-fast-text', 'gpt-5.4-mini', 'text'],
      ['gemini-direct', 'gemini-3.5-flash', 'text+image+audio'],
      ['gemini-direct-lite', 'gemini-3.5-flash-lite', 'text+image+audio'],
    ]);
    expect(chain[0].baseURL).toBe('https://inference-api.openserv.ai/v1');
  });

  it('falls through failing backends and validates the JSON', async () => {
    const a = new FakeBackend('a', ['text', 'image', 'audio'], new Error('503'));
    const b = new FakeBackend('b', ['text'], 'not json at all');
    const c = new FakeBackend('c', ['text', 'image', 'audio'], '```json\n' + intentJson + '\n```');
    const ai = new AiService([a, b, c], () => undefined);
    const r = await ai.parseText('Chinedu say e don send 85k', ctx);
    expect(r).toMatchObject({ intent: 'check_payment', customer_name: 'Chinedu', amount: 85000, language: 'pcm' });
    expect([a.calls.length, b.calls.length, c.calls.length]).toEqual([1, 1, 1]);
    expect(a.calls[0].jsonSchema?.name).toBe('casha_intent');
  });

  it('uses the rule parser when every backend is down', async () => {
    const ai = new AiService([new FakeBackend('a', ['text'], new Error('down'))], () => undefined);
    expect(await ai.parseText('who dey owe me', ctx)).toMatchObject({ intent: 'who_owes' });
  });

  it('skips the text-only fallback for photos and voice notes', async () => {
    const text = new FakeBackend('mini', ['text'], '{}');
    const vision = new FakeBackend('gemini', ['text', 'image', 'audio'], JSON.stringify({ is_payment_receipt: true, amount: '85,000', sender_name: 'CHINEDU OKAFOR', sender_bank: null, recipient_name: null, recipient_bank: null, reference: 'X1', timestamp: null, status_text: null, suspicious_signs: [] }));
    const ai = new AiService([text, vision], () => undefined);
    const r = await ai.readReceipt(Buffer.from('img'), 'image/png');
    expect(r).toMatchObject({ is_payment_receipt: true, amount: '85,000', sender_name: 'CHINEDU OKAFOR' });
    expect(text.calls).toHaveLength(0);
    expect(vision.calls[0].parts[0]).toMatchObject({ type: 'image', mimeType: 'image/png' });
  });

  it('returns null for media when nothing can read it', async () => {
    const ai = new AiService([new FakeBackend('a', ['audio'], new Error('x'))], () => undefined);
    expect(await ai.transcribe(Buffer.from('mp3'))).toBeNull();
  });
});

describe('OpenAI-compatible backend (against a local fake server)', () => {
  let server: Server;
  let url = '';
  const bodies: Record<string, unknown>[] = [];
  let rejectSchema = false;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw);
        bodies.push(body);
        if (rejectSchema && body.response_format) {
          res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'response_format not supported' } }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({ id: 'x', object: 'chat.completion', created: 0, model: body.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: intentJson } }] }),
        );
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  afterAll(() => server.close());

  it('sends structured-output requests, audio as input_audio and images as data URLs', async () => {
    const b = new OpenAICompatibleBackend({ name: 't', apiKey: 'k', baseURL: url, model: 'gemini-3-flash-preview', handles: ['text', 'image', 'audio'] }, 5000);
    await b.complete({ system: 's', parts: [{ type: 'text', text: 'hi' }], jsonSchema: { name: 'casha_intent', schema: { type: 'object' } } });
    await b.complete({ system: 's', parts: [{ type: 'audio', format: 'mp3', base64: 'QUJD' }, { type: 'image', mimeType: 'image/jpeg', base64: 'REVG' }] });
    const [first, second] = bodies.slice(-2) as { model: string; response_format?: { type: string }; messages: { content: unknown }[] }[];
    expect(first.model).toBe('gemini-3-flash-preview');
    expect(first.response_format?.type).toBe('json_schema');
    expect(second.messages[1].content).toEqual([
      { type: 'input_audio', input_audio: { data: 'QUJD', format: 'mp3' } },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,REVG' } },
    ]);
  });

  it('retries without response_format when a gateway rejects it', async () => {
    rejectSchema = true;
    const b = new OpenAICompatibleBackend({ name: 't', apiKey: 'k', baseURL: url, model: 'm', handles: ['text'] }, 5000);
    const out = await b.complete({ system: 's', parts: [{ type: 'text', text: 'hi' }], jsonSchema: { name: 'x', schema: { type: 'object' } } });
    expect(JSON.parse(out).intent).toBe('check_payment');
    expect((bodies.at(-1) as { response_format?: unknown }).response_format).toBeUndefined();
    rejectSchema = false;
  });
});
