import { createServer, type Server } from 'node:http';
import type { Repo } from './db/repo.js';
import { storePaystackEvent, verifyPaystackSignature, type WebhookOutcome } from './feed/paystackWebhook.js';

export interface ServerOptions {
  port: number;
  repo: Repo;
  paystackSecretKey?: string;
  /** Called after a new credit is stored, to announce it in the shop's chat. */
  onCredit?: (outcome: Extract<WebhookOutcome, { kind: 'stored' }>) => Promise<void> | void;
  log?: (msg: string) => void;
}

/**
 * Small HTTP server: GET /health for Railway, and POST /webhooks/paystack, where Paystack reports
 * money landing in a shop's Casha account. The webhook is off unless PAYSTACK_SECRET_KEY is set.
 */
export function createCashaServer(opts: ServerOptions): Server {
  const log = opts.log ?? ((m) => console.log(m));
  return createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    if (req.method === 'POST' && req.url === '/webhooks/paystack' && opts.paystackSecretKey) {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > 1_000_000) req.destroy();
        else chunks.push(c);
      });
      req.on('end', () => {
        const raw = Buffer.concat(chunks);
        if (!verifyPaystackSignature(raw, req.headers['x-paystack-signature'] as string | undefined, opts.paystackSecretKey!)) {
          res.writeHead(401).end();
          return;
        }
        let outcome: WebhookOutcome;
        try {
          outcome = storePaystackEvent(opts.repo, JSON.parse(raw.toString('utf8')));
        } catch (err) {
          log(`[webhook] bad Paystack payload: ${(err as Error).message}`);
          res.writeHead(400).end();
          return;
        }
        // Answer Paystack straight away; the chat announcement happens after.
        res.writeHead(200).end();
        if (outcome.kind === 'ignored') log(`[webhook] ignored: ${outcome.reason}`);
        if (outcome.kind === 'stored') {
          Promise.resolve(opts.onCredit?.(outcome)).catch((err) => log(`[webhook] announcement failed: ${(err as Error).message}`));
        }
      });
      return;
    }
    res.writeHead(404).end();
  });
}

export function startServer(opts: ServerOptions): Server {
  const server = createCashaServer(opts);
  server.listen(opts.port, () => console.log(`[casha] HTTP server on :${opts.port}`));
  return server;
}
