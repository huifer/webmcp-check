/**
 * Annotation triage.
 *
 * Annotations are *claims*. The spec says so explicitly, and Chrome's own
 * guidance tells agent builders to assume a tool mutates state unless it is
 * clearly marked read-only. That asymmetry drives the ordering below: the most
 * dangerous reading wins, and ambiguity is escalated rather than resolved.
 *
 * Risk levels, most to least cautious:
 *
 * - `consequential`  — `consequentialHint: true`. Real-world, irreversible
 *                      effects. Blocked unconditionally: no config can opt a
 *                      tool into this class, because the point of the hint is
 *                      that a *human* decides.
 * - `mislabeled`     — `readOnlyHint: true` while the name says otherwise. A
 *                      lying page and an honest bug look identical from
 *                      outside, so this is blocked for human review.
 * - `mutating`       — `readOnlyHint` absent or false. The spec default, and
 *                      the common case. Blocked unless the config opts the
 *                      tool in by name.
 * - `read-only`      — `readOnlyHint: true`, name agrees. Safe to run.
 * - `untrusted-output` — `untrustedContentHint: true`. Runs, but the result is
 *                      treated as untrusted text going straight into an agent
 *                      context; surfaced as its own risk because it is a
 *                      prompt-injection channel rather than a data risk.
 * - `debug-only`     — `debugging: true`. Not an end-user tool; running it in
 *                      CI is almost always a mistake.
 */

import type { Finding, Severity, ToolAnnotations } from './types'

export type RiskLevel =
  | 'consequential'
  | 'mislabeled'
  | 'mutating'
  | 'read-only'
  | 'untrusted-output'
  | 'debug-only'

export interface RiskAssessment {
  level: RiskLevel
  /** Shown to the operator. */
  reason: string
  /** Blocked unless the tool is explicitly listed in config. */
  blockedByDefault: boolean
  /** Never runnable by config; requires a human decision. */
  requiresHumanReview: boolean
}

/** Normalize `annotations` (which may be `null` on Chrome 160+) to an object. */
export function effectiveAnnotations(
  annotations: ToolAnnotations | null | undefined,
): Required<ToolAnnotations> {
  const a = annotations ?? {}
  return {
    readOnlyHint: a.readOnlyHint === true,
    untrustedContentHint: a.untrustedContentHint === true,
    consequentialHint: a.consequentialHint === true,
    debugging: a.debugging === true,
  }
}

/** Aggregate risk for one tool, independent of any run configuration. */
export function assessRisk(input: {
  name: string
  annotations?: ToolAnnotations | null
  /** Injected so this module stays free of the name heuristic's vocabulary. */
  writeLikeName?: (name: string) => boolean
}): RiskAssessment {
  const a = effectiveAnnotations(input.annotations)
  const writeLike = input.writeLikeName ?? (() => false)

  if (a.consequentialHint) {
    return {
      level: 'consequential',
      reason:
        'Tool declares consequentialHint: true — high-stakes, irreversible or real-world effects. ' +
        'This class is never executed by us; a human must decide.',
      blockedByDefault: true,
      requiresHumanReview: true,
    }
  }

  if (a.readOnlyHint && writeLike(input.name)) {
    return {
      level: 'mislabeled',
      reason:
        `Tool declares readOnlyHint: true, but its name ("${input.name}") reads as a mutation. ` +
        'Annotations are claims made by the page; we do not resolve the contradiction for you.',
      blockedByDefault: true,
      requiresHumanReview: true,
    }
  }

  if (!a.readOnlyHint) {
    return {
      level: 'mutating',
      reason:
        'Tool does not declare readOnlyHint. The spec default is false, so it must be assumed to change state.',
      blockedByDefault: true,
      requiresHumanReview: false,
    }
  }

  const base: RiskAssessment = {
    level: 'read-only',
    reason: 'Tool declares readOnlyHint: true and its name agrees.',
    blockedByDefault: false,
    requiresHumanReview: false,
  }

  if (a.debugging) {
    return {
      level: 'debug-only',
      reason:
        'Tool declares debugging: true — intended for developer tooling, not end users. ' +
        'Executing it as part of a suite is usually a mistake.',
      blockedByDefault: false,
      requiresHumanReview: false,
    }
  }

  if (a.untrustedContentHint) {
    return {
      level: 'untrusted-output',
      reason:
        'Tool declares untrustedContentHint: true — results may contain content the site does not control ' +
        'and will be placed directly into an agent context. Treat output as untrusted text.',
      blockedByDefault: false,
      requiresHumanReview: false,
    }
  }

  return base
}

const RISK_SEVERITY: Record<RiskLevel, Severity> = {
  consequential: 'error',
  mislabeled: 'error',
  mutating: 'warning',
  'read-only': 'info',
  'untrusted-output': 'warning',
  'debug-only': 'warning',
}

/** Page-level finding about a tool's annotation posture. */
export function annotationFindings(input: {
  name: string
  annotations?: ToolAnnotations | null
  writeLikeName?: (name: string) => boolean
}): Finding[] {
  const risk = assessRisk(input)
  const finding: Finding = {
    code: 'TOOL_RISK_' + risk.level.toUpperCase().replace(/-/g, '_'),
    severity: RISK_SEVERITY[risk.level],
    tool: input.name,
    message: risk.reason,
  }

  if (risk.blockedByDefault && risk.level === 'mutating') {
    finding.suggestion =
      'Declare readOnlyHint: true if the tool really only reads, or list it under ' +
      '`allowedTools` in webmcp-check.yaml to run it deliberately.'
  } else if (risk.blockedByDefault) {
    finding.suggestion =
      'We do not execute this class of tool. Fix the annotation, or test it by hand.'
  }

  return [finding]
}