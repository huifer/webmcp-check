/**
 * Tool-description linting.
 *
 * The description is the entire contract an agent has for *when* to call a
 * tool. Chrome's guidance for authors is specific and testable, so these checks
 * are not taste judgments — each one maps to a documented recommendation:
 *
 * - non-empty;
 * - ≤ 500 characters;
 * - state what the tool does, positively, rather than what it does not do
 *   ("prefer describing behaviour over listing limitations");
 * - do not repeat information the agent already receives in the schema
 *   (parameter names, types, enum values, defaults, constraints);
 * - no leftover placeholder text from scaffolding.
 */

import type { Finding } from './types'
import { MAX_TOOL_DESCRIPTION } from './schema'

const LIMITATION_PATTERNS: Array<[RegExp, string]> = [
  [/\bdoes not\b/i, 'does not'],
  [/\bdon'?t\b/i, "don't"],
  [/\bcannot\b/i, 'cannot'],
  [/\bmust not\b/i, 'must not'],
  [/\bonly\b.*\bwhen\b/i, 'only ... when'],
  [/\bnever\b/i, 'never'],
]

const PLACEHOLDER = /^\s*(todo|tbd|fixme|xxx|lorem ipsum|placeholder|my tool|test tool)\b/i

export interface DescriptionLintOptions {
  toolName: string
  /** Property names declared in the input schema, for the repetition check. */
  propertyNames?: readonly string[]
}

export function lintDescription(
  description: unknown,
  options: DescriptionLintOptions,
): Finding[] {
  const findings: Finding[] = []
  const base = { tool: options.toolName }

  if (typeof description !== 'string' || description.trim() === '') {
    return [
      {
        code: 'TOOL_DESCRIPTION_EMPTY',
        severity: 'error',
        ...base,
        message: 'Tool has no description. registerTool() rejects an empty description.',
        rationale: 'The description is the only thing that tells an agent when to call the tool.',
        suggestion: 'Write one sentence: what it does, when to use it.',
      },
    ]
  }

  const trimmed = description.trim()

  if (trimmed.length > MAX_TOOL_DESCRIPTION) {
    findings.push({
      code: 'TOOL_DESCRIPTION_TOO_LONG',
      severity: 'warning',
      ...base,
      message: `Description is ${trimmed.length} characters; Chrome guidance is ${MAX_TOOL_DESCRIPTION}.`,
      suggestion: 'Move details into the schema, per property.',
    })
  }

  if (PLACEHOLDER.test(trimmed)) {
    findings.push({
      code: 'TOOL_DESCRIPTION_PLACEHOLDER',
      severity: 'error',
      ...base,
      message: `Description still looks like scaffolding: "${trimmed.slice(0, 48)}".`,
    })
  }

  for (const [pattern, label] of LIMITATION_PATTERNS) {
    if (pattern.test(trimmed)) {
      findings.push({
        code: 'TOOL_DESCRIPTION_NEGATIVE_FRAMING',
        severity: 'warning',
        ...base,
        message: `Description leads with a limitation ("${label}") instead of describing behaviour.`,
        rationale:
          'Chrome guidance prefers positive descriptions of what the tool does over lists of restrictions.',
        suggestion: 'Say what it does and when to use it first.',
      })
      break
    }
  }

  const names = options.propertyNames ?? []
  const repeated = names.filter((name) => {
    if (name.length < 4) return false
    const token = new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i')
    return token.test(trimmed)
  })
  if (repeated.length > 0) {
    findings.push({
      code: 'TOOL_DESCRIPTION_REPEATS_PARAMETERS',
      severity: 'warning',
      ...base,
      message: `Description repeats parameter name(s): ${repeated.join(', ')}.`,
      rationale:
        'The agent already receives names, types, enum values and constraints in the schema.',
      suggestion: 'Describe the behaviour; explain each non-obvious value in the property description.',
    })
  }

  return findings
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}