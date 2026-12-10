import { createServer, type Server } from 'node:http';
import type { Repo } from './db/repo.js';
import { paystackEventToCredit, verifyPaystackSignature } from './feed/paystackWebhook.js';

/**
 * Small HTTP server: /health for Railway, and an optional Paystack webhook that writes
 * real credits into one shop's payments feed. The webhook is off unless PAYSTACK_SECRET_KEY
 * and PAYSTACK_SHOP_ID are both set.
 */
export function startServer(opts: { port: number; repo: Repo; paystackSecretKey?: string; paystackShopId?: number }): Server {
  const server = createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    if (req.method === 'POST' && req.url === '/webhooks/paystack' && opts.paystackSecretKey && opts.paystackShopId) {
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
        try {
          const credit = paystackEventToCredit(JSON.parse(raw.toString('utf8')));
          if (credit) {
            try {
              opts.repo.addCredit({ shopId: opts.paystackShopId!, ...credit, source: 'paystack' });
            } catch (err) {
              // A duplicate reference means Paystack retried an event we already stored.
              if (!/UNIQUE/.test((err as Error).message)) throw err;
            }
          }
          res.writeHead(200).end();
        } catch (err) {
          console.error('[webhook] bad Paystack payload:', (err as Error).message);
          res.writeHead(400).end();
        }
      });
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(opts.port, () => console.log(`[casha] HTTP server on :${opts.port}`));
  return server;
}
