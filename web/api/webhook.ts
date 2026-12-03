import dns from 'node:dns/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  SlidingWindowRateLimiter,
  signWebhookPayload,
  validateOriginOrSecret,
  validatePublicHttpsWebhookUrl,
} from './ssrfGuard.js';

const MAX_BODY_BYTES = 64 * 1024;
const RATE_LIMITER = new SlidingWindowRateLimiter(10, 60_000);

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function extractClientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  if (Array.isArray(fwd) && fwd[0]) {
    return fwd[0].split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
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

  const originCheck = validateOriginOrSecret(req.headers, process.env.WEBHOOK_RELAY_SECRET);
  if (!originCheck.ok) {
    sendJson(res, 403, { ok: false, error: originCheck.error });
    return;
  }

  const clientIp = extractClientIp(req);
  const rate = RATE_LIMITER.check(clientIp);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    sendJson(res, 429, {
      ok: false,
      error: `Rate limit exceeded. Try again in ${rate.retryAfterSeconds}s.`,
    });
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

  const urlCheck = await validatePublicHttpsWebhookUrl(
    webhookUrl,
    (hostname) => dns.lookup(hostname, { all: true }),
    {
      enforceHostAllowlist: true,
      extraAllowedHostsCsv: process.env.WEBHOOK_ALLOWED_HOSTS ?? '',
    }
  );
  if (!urlCheck.ok) {
    sendJson(res, 400, { ok: false, error: urlCheck.error });
    return;
  }

  const serializedPayload = JSON.stringify(payload);
  const outboundHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'PhilGEPS-Bid-Triage-Relay/1.0',
  };
  const signingSecret = process.env.WEBHOOK_SIGNING_SECRET?.trim();
  if (signingSecret) {
    outboundHeaders['X-PhilGEPS-Signature-256'] = signWebhookPayload(
      serializedPayload,
      signingSecret
    );
  }

  try {
    const upstreamRes = await fetch(urlCheck.url.toString(), {
      method: 'POST',
      headers: outboundHeaders,
      body: serializedPayload,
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
