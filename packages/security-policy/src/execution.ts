import { FindingCode, finding } from '@webmcp-check/core';
import type { Finding, ToolAnnotations, ToolDescriptor } from '@webmcp-check/core';

/**
 * RFC 8.3 / 14.2 safe execution policy.
 *
 * Annotations are treated as untrusted claims (FR-EXEC-004). `readOnlyHint` alone
 * never authorizes an invocation.
 */

export type ExecutionDecision =
  | { allowed: true }
  | { allowed: false; code: string; message: string; fix?: string };

const KNOWN_ANNOTATIONS = ['readOnlyHint', 'untrustedContentHint', 'consequentialHint', 'debugging'] as const;

/** Verbs that usually indicate a state change, regardless of annotations. */
const WRITE_LIKE = [
  'create', 'update', 'delete', 'remove', 'insert', 'post', 'put', 'patch',
  'write', 'save', 'submit', 'send', 'post_message', 'purchase', 'checkout',
  'pay', 'transfer', 'withdraw', 'book', 'reserve', 'subscribe', 'cancel',
  'register', 'sign_up', 'signin', 'login', 'logout', 'invite', 'assign',
  'grant', 'revoke', 'confirm', 'approve', 'reorder', 'add_to_cart', 'place_order',
];

const WRITE_LIKE_WORDS = WRITE_LIKE.map((entry) => entry.split('_'));

export function isWriteLikeName(name: string): boolean {
  // Whole-token match: split camelCase and separator-delimited names into words.
  // A bare substring match would falsely flag e.g. `huge_output` via `put`.
  // Multi-word entries match as a consecutive subsequence of tokens.
  const tokens = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return WRITE_LIKE_WORDS.some((entryWords) =>
    tokens.some((_, start) =>
      entryWords.every((word, offset) => tokens[start + offset] === word),
    ),
  );
}

/** RFC 8.2 FR-VAL-005: known annotation keys, unknown keys preserved. */
export function readAnnotations(raw: unknown): { annotations?: ToolAnnotations; unknown: string[] } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { unknown: [] };
  const record = raw as Record<string, unknown>;
  const unknown = Object.keys(record).filter((key) => !(KNOWN_ANNOTATIONS as readonly string[]).includes(key));
  const annotations: ToolAnnotations = {};
  if (typeof record.readOnlyHint === 'boolean') annotations.readOnlyHint = record.readOnlyHint;
  if (typeof record.untrustedContentHint === 'boolean') annotations.untrustedContentHint = record.untrustedContentHint;
  if (typeof record.consequentialHint === 'boolean') annotations.consequentialHint = record.consequentialHint;
  if (typeof record.debugging === 'boolean') annotations.debugging = record.debugging;
  if (unknown.length) annotations.extra = Object.fromEntries(unknown.map((key) => [key, record[key]]));
  return { annotations, unknown };
}

/**
 * RFC 8.3 FR-EXEC-003 to FR-EXEC-006.
 *
 * - `consequentialHint: true` is always blocked in v1.
 * - Tools with unknown mutation risk are blocked unless explicitly allowed.
 * - A write-like name combined with `readOnlyHint: true` is blocked and flagged
 *   for human review, because the annotation contradicts the observable intent.
 */
export function decideExecution(
  tool: ToolDescriptor,
  options: { allowConsequential: boolean; allowUnknownMutationRisk: boolean },
): ExecutionDecision {
  const annotations = tool.annotations ?? {};

  if (annotations.consequentialHint === true) {
    if (!options.allowConsequential) {
      return {
        allowed: false,
        code: FindingCode.EXEC_BLOCKED_CONSEQUENTIAL,
        message: `Tool "${tool.name}" is annotated consequentialHint: true and is blocked in v1.`,
        fix: 'Remove the tool from the Journey, or redesign it so the operation is reversible and observable.',
      };
    }
  }

  if (annotations.readOnlyHint === true && isWriteLikeName(tool.name)) {
    return {
      allowed: false,
      code: FindingCode.EXEC_BLOCKED_WRITE_LIKE,
      message: `Tool "${tool.name}" looks like a state-changing operation but is annotated readOnlyHint: true. Annotations are untrusted claims, so the call is blocked for manual review.`,
      fix: 'Confirm the real side effect of the tool, then correct the annotation or remove it from the Journey.',
    };
  }

  if (annotations.readOnlyHint !== true) {
    if (!options.allowUnknownMutationRisk) {
      return {
        allowed: false,
        code: FindingCode.EXEC_BLOCKED_UNKNOWN_RISK,
        message: `Tool "${tool.name}" does not declare readOnlyHint: true, so its mutation risk is unknown and the call is blocked.`,
        fix: 'Declare readOnlyHint on genuinely read-only tools, or enable policy.allowUnknownMutationRisk for an isolated staging environment.',
      };
    }
  }

  if (isWriteLikeName(tool.name)) {
    return {
      allowed: false,
      code: FindingCode.EXEC_BLOCKED_WRITE_LIKE,
      message: `Tool "${tool.name}" has a state-changing name and is blocked by the default policy.`,
      fix: 'Keep irreversible or write-like tools out of automated journeys.',
    };
  }

  return { allowed: true };
}

/** RFC 8.2 FR-VAL-006: report annotation/name contradictions as review warnings. */
export function annotationFindings(tool: ToolDescriptor): Finding[] {
  const findings: Finding[] = [];
  const annotations = tool.annotations ?? {};

  if (annotations.readOnlyHint === true && isWriteLikeName(tool.name)) {
    findings.push(finding(
      FindingCode.TOOL_ANNOTATION_MISMATCH,
      'warning',
      `Tool "${tool.name}" is annotated readOnlyHint: true, but its name suggests a state-changing operation.`,
      `${tool.location}/annotations/readOnlyHint`,
      tool.name,
      'Review the tool implementation and correct either the annotation or the name.',
    ));
  }

  if (annotations.extra && Object.keys(annotations.extra).length > 0) {
    findings.push(finding(
      FindingCode.TOOL_ANNOTATION_UNKNOWN,
      'info',
      `Tool "${tool.name}" exposes annotation keys that this runner does not interpret: ${Object.keys(annotations.extra).join(', ')}.`,
      `${tool.location}/annotations`,
      Object.keys(annotations.extra).join(', '),
      'Unknown annotations are preserved in the report metadata and are not treated as trusted.',
    ));
  }

  return findings;
}
