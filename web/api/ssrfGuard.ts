import crypto from 'node:crypto';
import net from 'node:net';

export type DnsRecord = { address: string; family: number };
export type DnsResolver = (hostname: string) => Promise<DnsRecord[]>;

export const DEFAULT_ALLOWED_WEBHOOK_PATTERNS: readonly string[] = [
  'hooks.slack.com',
  '*.slack.com',
  'hook.*.make.com',
  'hooks.zapier.com',
  '*.webhook.office.com',
  '*.logic.azure.com',
  'discord.com',
  'discordapp.com',
  '*.n8n.cloud',
  'script.google.com',
  'hooks.airtable.com',
];

export function matchHostPattern(hostname: string, pattern: string): boolean {
  const host = hostname.trim().toLowerCase();
  const pat = pattern.trim().toLowerCase();
  if (!host || !pat) return false;
  if (pat === '*') return true;
  if (!pat.includes('*')) return host === pat;
  const escaped = pat
    .split('*')
    .map((segment) => segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[a-z0-9-]+');
  return new RegExp(`^${escaped}$`, 'i').test(host);
}

export function isAllowedWebhookHost(
  hostname: string,
  extraPatternsCsv = ''
): boolean {
  const extras = extraPatternsCsv
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const allPatterns = [...DEFAULT_ALLOWED_WEBHOOK_PATTERNS, ...extras];
  return allPatterns.some((pat) => matchHostPattern(hostname, pat));
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  const mappedPrefix = '::ffff:';
  if (cleaned.startsWith(mappedPrefix)) {
    return isPrivateOrReservedIp(cleaned.slice(mappedPrefix.length));
  }

  if (net.isIPv4(cleaned)) {
    const parts = cleaned.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true; // "this", RFC1918 10/8, loopback
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 169 && b === 254) return true; // link-local & cloud IMDS 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918 172.16/12
    if (a === 192 && b === 168) return true; // RFC1918 192.168/16
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // ULA fc00::/7
    if (
      cleaned.startsWith('fe8') ||
      cleaned.startsWith('fe9') ||
      cleaned.startsWith('fea') ||
      cleaned.startsWith('feb')
    ) {
      return true; // link-local fe80::/10
    }
    if (cleaned.startsWith('ff')) return true; // multicast ff00::/8
    return false;
  }

  return true;
}

export interface WebhookValidationOptions {
  enforceHostAllowlist?: boolean;
  extraAllowedHostsCsv?: string;
}

export async function validatePublicHttpsWebhookUrl(
  rawUrl: string,
  resolver: DnsResolver,
  options: WebhookValidationOptions = {}
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.trim().length > 512) {
    return { ok: false, error: 'Provide a valid HTTPS webhook URL under 512 characters.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Webhook URL is malformed.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS webhook URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded URL credentials are not permitted.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'Custom webhook ports are blocked; standard HTTPS (443) only.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    return { ok: false, error: 'Local or internal hostnames are blocked.' };
  }

  if (
    options.enforceHostAllowlist !== false &&
    !isAllowedWebhookHost(hostname, options.extraAllowedHostsCsv ?? '')
  ) {
    return {
      ok: false,
      error:
        'Webhook host is not on the RevOps allowlist (Slack, Make, Zapier, Teams, Discord, n8n, Google Apps Script, Airtable). Set WEBHOOK_ALLOWED_HOSTS to authorize custom domains.',
    };
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      return { ok: false, error: 'Private or reserved IP webhook targets are blocked.' };
    }
    return { ok: true, url: parsed };
  }

  let records: DnsRecord[];
  try {
    records = await resolver(hostname);
  } catch {
    return { ok: false, error: 'Could not resolve webhook hostname.' };
  }

  if (!records || records.length === 0) {
    return { ok: false, error: 'Webhook hostname resolved to zero addresses.' };
  }

  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      return { ok: false, error: 'Webhook target resolves to a blocked private/reserved address.' };
    }
  }

  return { ok: true, url: parsed };
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function validateOriginOrSecret(
  headers: Record<string, string | string[] | undefined>,
  relaySecret?: string
): { ok: true } | { ok: false; error: string } {
  const readHeader = (name: string): string => {
    const val = headers[name] ?? headers[name.toLowerCase()];
    if (Array.isArray(val)) return (val[0] ?? '').trim();
    return typeof val === 'string' ? val.trim() : '';
  };

  const authHeader = readHeader('authorization');
  if (relaySecret && relaySecret.trim().length > 0 && authHeader.startsWith('Bearer ')) {
    const provided = authHeader.slice('Bearer '.length).trim();
    if (constantTimeEqual(provided, relaySecret.trim())) {
      return { ok: true };
    }
    return { ok: false, error: 'Invalid webhook relay bearer token.' };
  }

  const originRaw = readHeader('origin');
  const expectedHost = (readHeader('x-forwarded-host') || readHeader('host')).toLowerCase();
  if (!originRaw) {
    return {
      ok: false,
      error: 'Same-origin browser Origin header (or valid relay bearer token) is required.',
    };
  }

  let originUrl: URL;
  try {
    originUrl = new URL(originRaw);
  } catch {
    return { ok: false, error: 'Invalid Origin header.' };
  }

  const originHost = originUrl.host.toLowerCase();
  const isLocalDev =
    originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1';
  if (isLocalDev && (expectedHost.startsWith('localhost:') || expectedHost.startsWith('127.0.0.1:'))) {
    return { ok: true };
  }
  if (!expectedHost || originHost !== expectedHost) {
    return { ok: false, error: 'Cross-origin webhook relay requests are blocked.' };
  }
  return { ok: true };
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit = 10, windowMs = 60_000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  check(key: string, nowMs = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const cutoff = nowMs - this.windowMs;
    const prev = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= this.limit) {
      const oldest = prev[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      this.hits.set(key, prev);
      return { allowed: false, retryAfterSeconds };
    }
    prev.push(nowMs);
    this.hits.set(key, prev);
    // Bound map size to prevent memory growth under distributed scans
    if (this.hits.size > 1000) {
      for (const [k, timestamps] of this.hits.entries()) {
        const fresh = timestamps.filter((ts) => ts > cutoff);
        if (fresh.length === 0) this.hits.delete(k);
        else this.hits.set(k, fresh);
      }
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export function signWebhookPayload(rawPayloadJson: string, secret: string): string {
  const digest = crypto.createHmac('sha256', secret).update(rawPayloadJson, 'utf-8').digest('hex');
  return `sha256=${digest}`;
}
