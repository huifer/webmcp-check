import { FindingCode, finding } from '@webmcp-check/core';
import type { Finding, ToolDescriptor } from '@webmcp-check/core';

/**
 * RFC 8.3 FR-EXEC-009 / 14.6 redaction.
 *
 * Reports are written to disk and often end up in CI artifacts or a git repository,
 * so secrets must never survive into a report file.
 */

const DEFAULT_SECRET_KEY = /(?:^|[_.-])(password|passwd|secret|token|authorization|cookie|session|api[-_]?key|access[-_]?key|private[-_]?key|credential)s?($|[_.-])/i;

const SECRET_ASSIGNMENT = /\b(password|passwd|secret|token|access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|authorization|cookie|client[_-]?secret)\b(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&"']+)/gi;

const PATTERNS: Array<{ label: string; pattern: RegExp; replacement: string }> = [
  { label: 'bearer', pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, replacement: 'Bearer [REDACTED]' },
  { label: 'jwt', pattern: /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, replacement: '[REDACTED_JWT]' },
  { label: 'aws-key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, replacement: '[REDACTED_AWS_KEY]' },
  { label: 'github-token', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED_TOKEN]' },
  { label: 'openai-key', pattern: /\bsk-[A-Za-z0-9]{20,}\b/g, replacement: '[REDACTED_API_KEY]' },
  { label: 'slack-token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, replacement: '[REDACTED_TOKEN]' },
  { label: 'private-key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, replacement: '[REDACTED_PRIVATE_KEY]' },
];

export interface RedactionOptions {
  /** Extra key names to redact, in addition to the built-in patterns (RFC 14.6). */
  extraKeys?: string[];
  /** Also redact values that look like e-mail addresses or long phone numbers. */
  redactPii?: boolean;
}

function keyMatcher(extraKeys: string[]): (key: string) => boolean {
  const extras = extraKeys.map((key) => key.toLowerCase());
  return (key: string): boolean => {
    const lower = key.toLowerCase();
    if (extras.includes(lower)) return true;
    return DEFAULT_SECRET_KEY.test(lower);
  };
}

export function redactString(value: string, options: RedactionOptions = {}): string {
  let result = value.replace(SECRET_ASSIGNMENT, (_match, name: string, separator: string, secret: string) => {
    const quote = secret.startsWith('"') || secret.startsWith("'") ? secret[0] : '';
    return `${name}${separator}${quote}[REDACTED]${quote}`;
  });
  for (const { pattern, replacement } of PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  if (options.redactPii) {
    result = result.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]');
    result = result.replace(/(?<!\w)(?:\+?\d[\d ()-]{8,}\d)(?!\w)/g, '[REDACTED_PHONE]');
  }
  return result;
}

export function redactValue(value: unknown, options: RedactionOptions = {}, key = ''): unknown {
  const matchesKey = keyMatcher(options.extraKeys ?? []);
  if (key && matchesKey(key)) return '[REDACTED]';
  if (typeof value === 'string') return redactString(value, options);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, options));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, child]) => [childKey, redactValue(child, options, childKey)]),
    );
  }
  return value;
}

/** Redact a tool descriptor, keeping the contract intact while removing secrets. */
export function redactTool(tool: ToolDescriptor, options: RedactionOptions = {}): ToolDescriptor {
  return {
    ...tool,
    ...(tool.description === undefined ? {} : { description: redactString(tool.description, options) }),
    ...(tool.inputSchema === undefined ? {} : { inputSchema: redactValue(tool.inputSchema, options) }),
  };
}

export interface RedactionSummary {
  redactedValues: number;
}

export function redactReport(report: unknown, options: RedactionOptions = {}): { value: unknown; summary: RedactionSummary } {
  let redactedValues = 0;
  const visit = (value: unknown, key = ''): unknown => {
    const matchesKey = keyMatcher(options.extraKeys ?? []);
    if (key && matchesKey(key)) {
      redactedValues += 1;
      return '[REDACTED]';
    }
    if (typeof value === 'string') {
      const redacted = redactString(value, options);
      if (redacted !== value) redactedValues += 1;
      return redacted;
    }
    if (Array.isArray(value)) return value.map((item) => visit(item));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [childKey, visit(child, childKey)]));
    }
    return value;
  };
  return { value: visit(report), summary: { redactedValues } };
}

/** RFC 8.3 FR-EXEC-009 also requires request headers to be redacted before they are stored. */
export function redactHeaders(headers: Record<string, string>, options: RedactionOptions = {}): Record<string, string> {
  const matchesKey = keyMatcher(options.extraKeys ?? []);
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      matchesKey(key) ? '[REDACTED]' : redactString(value, options),
    ]),
  );
}

export function redactionFinding(location: string, count: number): Finding | undefined {
  if (count <= 0) return undefined;
  return finding(
    FindingCode.DOCTOR_WARNING,
    'info',
    `${count} value(s) matching common secret patterns were redacted before writing the report.`,
    location,
    String(count),
  );
}
