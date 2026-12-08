/**
 * Execution safety policy.
 *
 * This package implements the safety gate described in ADR-002:
 * - Annotations are claims, not guarantees
 * - Risk levels: consequential > mislabeled > mutating > read-only > untrusted-output > debug-only
 * - Only `read-only` tools run by default
 * - `mutating` tools require explicit `allowedTools` config opt-in
 * - `consequential` and `mislabeled` are never executed by us (human review required)
 */

import type {
  NormalizedTool,
  ToolAnnotations,
  Finding,
  RiskLevel,
  RiskAssessment,
} from '@webmcp-check/spec'
import { effectiveAnnotations, assessRisk, annotationFindings } from '@webmcp-check/spec'

export interface PolicyConfig {
  /** Tool names explicitly allowed to execute even if mutating. Exact match. */
  allowedTools: string[]
  /** Custom verb list for write-like name heuristic (advanced). */
  customWriteVerbs?: string[]
}

/** Result of evaluating whether a tool may be executed. */
export interface ExecutionDecision {
  /** The tool name. */
  tool: string
  /** Whether execution is permitted. */
  allowed: boolean
  /** Risk level from the spec's triage. */
  risk: RiskLevel
  /** Human-readable reason for the decision. */
  reason: string
  /** If true, this tool requires a human to explicitly approve before execution. */
  requiresHumanReview: boolean
  /** If allowed=false and not human-review, the config key that would unblock it. */
  configHint?: string
}

/** Evaluate execution permission for a single tool. */
export function decideExecution(
  tool: NormalizedTool,
  config: PolicyConfig,
  writeLikeName: (name: string) => boolean,
): ExecutionDecision {
  const risk = assessRisk({
    name: tool.name,
    annotations: tool.annotations,
    writeLikeName,
  })

  // consequential: never run, human must decide
  if (risk.level === 'consequential') {
    return {
      tool: tool.name,
      allowed: false,
      risk: risk.level,
      reason: risk.reason,
      requiresHumanReview: true,
    }
  }

  // mislabeled: readOnlyHint + write-like name = contradiction we don't resolve
  if (risk.level === 'mislabeled') {
    return {
      tool: tool.name,
      allowed: false,
      risk: risk.level,
      reason: risk.reason,
      requiresHumanReview: true,
    }
  }

  // mutating: blocked unless explicitly allowed
  if (risk.level === 'mutating') {
    const explicitlyAllowed = config.allowedTools.includes(tool.name)
    return {
      tool: tool.name,
      allowed: explicitlyAllowed,
      risk: risk.level,
      reason: explicitlyAllowed
        ? `Tool explicitly listed in allowedTools; executing despite mutating risk.`
        : risk.reason,
      requiresHumanReview: false,
      configHint: explicitlyAllowed ? undefined : `Add "${tool.name}" to allowedTools in webmcp-check.yaml to run it.`,
    }
  }

  // read-only, untrusted-output, debug-only: allowed by default
  return {
    tool: tool.name,
    allowed: true,
    risk: risk.level,
    reason: risk.reason,
    requiresHumanReview: false,
  }
}

/** Evaluate a full tool surface, returning decisions + aggregated findings. */
export function evaluateSurface(
  tools: NormalizedTool[],
  config: PolicyConfig,
  writeLikeName: (name: string) => boolean,
): {
  decisions: ExecutionDecision[]
  findings: Finding[]
  /** True if any tool requires human review (consequential or mislabeled). */
  hasHumanReviewTools: boolean
  /** True if any mutating tool is not explicitly allowed. */
  hasBlockedMutatingTools: boolean
} {
  const decisions: ExecutionDecision[] = []
  const findings: Finding[] = []
  let hasHumanReviewTools = false
  let hasBlockedMutatingTools = false

  for (const tool of tools) {
    const decision = decideExecution(tool, config, writeLikeName)
    decisions.push(decision)

    if (decision.requiresHumanReview) hasHumanReviewTools = true
    if (decision.risk === 'mutating' && !decision.allowed) hasBlockedMutatingTools = true

    // Add the annotation findings from spec
    findings.push(...annotationFindings({
      name: tool.name,
      annotations: tool.annotations,
      writeLikeName,
    }))
  }

  return { decisions, findings, hasHumanReviewTools, hasBlockedMutatingTools }
}

/** Default policy config (empty allowlist). */
export const DEFAULT_POLICY: PolicyConfig = {
  allowedTools: [],
}

/** Parse policy config from YAML/JSON, applying defaults. */
export function parsePolicyConfig(raw: unknown): PolicyConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_POLICY
  const obj = raw as Record<string, unknown>
  return {
    allowedTools: Array.isArray(obj.allowedTools)
      ? obj.allowedTools.filter((v): v is string => typeof v === 'string')
      : [],
    customWriteVerbs: Array.isArray(obj.customWriteVerbs)
      ? obj.customWriteVerbs.filter((v): v is string => typeof v === 'string')
      : undefined,
  }
}