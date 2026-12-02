import net from 'node:net';

export type DnsRecord = { address: string; family: number };
export type DnsResolver = (hostname: string) => Promise<DnsRecord[]>;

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

export async function validatePublicHttpsWebhookUrl(
  rawUrl: string,
  resolver: DnsResolver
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
