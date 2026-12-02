import dns from 'node:dns/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { validatePublicHttpsWebhookUrl } from './ssrfGuard.js';

const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readBoundedBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error('BODY_TOO_LARGE');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf-8');
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }

  let rawBody: string;
  try {
    rawBody = await readBoundedBody(req);
  } catch (err) {
    const tooBig = err instanceof Error && err.message === 'BODY_TOO_LARGE';
    sendJson(res, tooBig ? 413 : 400, {
      ok: false,
      error: tooBig ? 'Webhook payload exceeds 64 KB limit.' : 'Could not read request body.',
    });
    return;
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    sendJson(res, 400, { ok: false, error: 'Invalid JSON request body.' });
    return;
  }

  if (typeof parsedBody !== 'object' || parsedBody === null || Array.isArray(parsedBody)) {
    sendJson(res, 400, { ok: false, error: 'Request body must be a JSON object.' });
    return;
  }

  const { webhookUrl, payload } = parsedBody as { webhookUrl?: unknown; payload?: unknown };
  if (typeof webhookUrl !== 'string' || typeof payload !== 'object' || payload === null) {
    sendJson(res, 400, { ok: false, error: 'Expected string "webhookUrl" and object "payload".' });
    return;
  }

  const urlCheck = await validatePublicHttpsWebhookUrl(webhookUrl, (hostname) =>
    dns.lookup(hostname, { all: true })
  );
  if (!urlCheck.ok) {
    sendJson(res, 400, { ok: false, error: urlCheck.error });
    return;
  }

  try {
    const upstreamRes = await fetch(urlCheck.url.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'PhilGEPS-Bid-Triage-Relay/1.0',
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });

    if (!upstreamRes.ok) {
      sendJson(res, 502, {
        ok: false,
        status: upstreamRes.status,
        error: `Destination webhook responded with HTTP ${upstreamRes.status}.`,
      });
      return;
    }

    sendJson(res, 200, { ok: true, status: upstreamRes.status });
  } catch {
    sendJson(res, 502, {
      ok: false,
      error: 'Failed to deliver payload to the target webhook URL.',
    });
  }
}
