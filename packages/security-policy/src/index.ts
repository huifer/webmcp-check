import { FindingCode, finding } from '@webmcp-check/core';
import type { Finding } from '@webmcp-check/core';

export * from './execution.js';
export * from './redaction.js';

export interface OriginPolicy {
  /** Private and loopback origins are permitted only when listed exactly here. */
  allowedOrigins?: string[];
}

export interface UrlCheck {
  allowed: boolean;
  url?: URL;
  finding?: Finding;
}

function parseIpv4(host: string): number[] | undefined {
  const parts = host.split('.');
  if (parts.length !== 4) return undefined;
  const bytes = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : -1));
  if (bytes.some((value) => value < 0 || value > 255)) return undefined;
  return bytes;
}

function isBlockedIpv4(bytes: number[]): boolean {
  const [a = 0, b = 0] = bytes;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51)
    || (a === 203 && b === 0);
}

function parseIpv6(hostname: string): number[] | undefined {
  let host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host.includes('%')) return undefined;
  if (host.includes('.')) {
    const lastColon = host.lastIndexOf(':');
    const ipv4 = parseIpv4(host.slice(lastColon + 1));
    if (!ipv4) return undefined;
    host = `${host.slice(0, lastColon)}:${((ipv4[0] ?? 0) * 256 + (ipv4[1] ?? 0)).toString(16)}:${((ipv4[2] ?? 0) * 256 + (ipv4[3] ?? 0)).toString(16)}`;
  }
  if (!host.includes(':')) return undefined;
  const halves = host.split('::');
  if (halves.length > 2) return undefined;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if ([...left, ...right].some((part) => !/^[\da-f]{1,4}$/i.test(part))) return undefined;
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return undefined;
  const values = [...left, ...Array.from({ length: missing }, () => '0'), ...right].map((part) => Number.parseInt(part, 16));
  return values.length === 8 ? values : undefined;
}

function isBlockedIpv6(hostname: string): boolean {
  const groups = parseIpv6(hostname);
  if (!groups) return true;
  const allZero = groups.every((group) => group === 0);
  if (allZero || (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1)) return true;
  if ((groups[0] ?? 0) === 0xffff && groups.slice(1, 5).every((group) => group === 0)) {
    const v4 = [groups[6] ?? 0, groups[7] ?? 0].flatMap((group) => [group >> 8, group & 255]);
    return isBlockedIpv4(v4);
  }
  const first = groups[0] ?? 0;
  // Only global-unicast 2000::/3 is treated as public for this local-only runner.
  return (first & 0xe000) !== 0x2000
    || (first === 0x2001 && (groups[1] ?? 0) === 0x0db8);
}

function isPrivateOrLocal(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host.includes(':')) return isBlockedIpv6(host);
  const ipv4 = parseIpv4(host);
  return ipv4 ? isBlockedIpv4(ipv4) : false;
}

function configuredOriginSet(policy: OriginPolicy): Set<string> {
  const origins = new Set<string>();
  for (const candidate of policy.allowedOrigins ?? []) {
    try {
      const url = new URL(candidate);
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin === candidate.replace(/\/$/, '')) {
        origins.add(url.origin);
      }
    } catch {
      // Invalid allowlist entries never grant access.
    }
  }
  return origins;
}

/** Validate an explicit navigation URL. Names are never resolved and no host is probed. */
export function checkNavigationUrl(rawUrl: string, policy: OriginPolicy = {}): UrlCheck {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return {
      allowed: false,
      finding: finding(FindingCode.INVALID_URL, 'error', 'URL must be an absolute HTTP(S) URL', 'url'),
    };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      allowed: false,
      finding: finding(FindingCode.INVALID_URL, 'error', 'Only explicit HTTP(S) URLs are allowed', 'url', url.protocol),
    };
  }
  if (url.username || url.password) {
    return {
      allowed: false,
      finding: finding(FindingCode.INVALID_URL, 'error', 'URLs containing embedded credentials are not allowed', 'url'),
    };
  }

  if (isPrivateOrLocal(url.hostname) && !configuredOriginSet(policy).has(url.origin)) {
    return {
      allowed: false,
      finding: finding(
        FindingCode.BLOCKED_ORIGIN,
        'error',
        'Private, loopback, and local origins require an exact entry in policy.allowedOrigins.',
        'url.origin',
        url.origin,
        'Add the exact origin to policy.allowedOrigins when you intend to test a local or private deployment.',
      ),
    };
  }

  return { allowed: true, url };
}

export function isNavigationAllowed(rawUrl: string, policy: OriginPolicy = {}): boolean {
  return checkNavigationUrl(rawUrl, policy).allowed;
}

/**
 * RFC 14.3: a redirected target must stay inside the allowlist and the permitted scheme.
 */
export function checkRedirectTarget(rawUrl: string, policy: OriginPolicy, initialOrigin: string): UrlCheck {
  const check = checkNavigationUrl(rawUrl, policy);
  if (!check.allowed) return check;
  if (check.url?.origin !== initialOrigin) {
    return {
      allowed: false,
      finding: finding(
        FindingCode.BLOCKED_ORIGIN,
        'error',
        'The browser navigated to a different origin than the one explicitly requested.',
        'navigation.finalUrl',
        check.url?.origin,
        'Allow the target origin explicitly in policy.allowedOrigins if the redirect is intentional.',
      ),
    };
  }
  return check;
}
