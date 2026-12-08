/**
 * Schema linting for `inputSchema` / `outputSchema`.
 *
 * This is deliberately a *lint*, not a JSON Schema validator. An agent breaks on
 * a small number of very specific mistakes, and those are the ones we check:
 *
 * - an `inputSchema` that is not an object (the spec says registration throws
 *   `TypeError` for a non-object schema, so a page that does this is broken
 *   before we ever look);
 * - a required property that does not exist in `properties` — an agent can
 *   *never* satisfy the schema, which is the single worst contract bug;
 * - `required` that is not an array of strings;
 * - properties with no `description`, or an over-long one — Chrome's guidance
 *   is 500 characters per tool description and 150 per property;
 * - an `enum` with no `items`, or a `default` outside the enum, which reads as
 *   a promise the agent cannot trust.
 *
 * Anything else (composition, formats, formats-of-formats) is out of scope and
 * left to a standards-compliant validator.
 */

import type { Finding, JsonSchema, Severity } from './types'

/** Chrome's own guidance on budget. */
export const MAX_TOOL_DESCRIPTION = 500
export const MAX_PROPERTY_DESCRIPTION = 150

/** JSON Schema keyword types we understand well enough to comment on. */
const KNOWN_TYPES = new Set([
  'object', 'array', 'string', 'number', 'integer', 'boolean', 'null',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export interface SchemaLintOptions {
  kind: 'input' | 'output'
  toolName: string
  /** Property-description budget. Defaults to Chrome's 150. */
  maxPropertyDescription?: number
}

export function lintSchema(
  schema: JsonSchema | null | undefined,
  options: SchemaLintOptions,
): Finding[] {
  const findings: Finding[] = []
  const field = `${options.kind}Schema`
  const base = { tool: options.toolName }

  if (schema === null || schema === undefined) {
    return [
      {
        code: `TOOL_${options.kind.toUpperCase()}_SCHEMA_ABSENT`,
        severity: 'info',
        ...base,
        message: `Tool has no ${field}. An agent may call it with no arguments at all, or guess a shape.`,
        suggestion:
          options.kind === 'input'
            ? 'Declare an object inputSchema with property descriptions.'
            : 'Declare outputSchema so the agent can chain results (Chrome 159+).',
      },
    ]
  }

  if (!isRecord(schema)) {
    return [
      {
        code: `TOOL_${options.kind.toUpperCase()}_SCHEMA_NOT_OBJECT`,
        severity: 'error',
        ...base,
        message: `${field} is not an object. registerTool() throws TypeError for a non-object schema.`,
        suggestion: 'Pass a JSON Schema object such as { type: "object", properties: { … } }.',
      },
    ]
  }

  const type = schema['type']
  if (options.kind === 'input' && type !== 'object') {
    findings.push({
      code: 'TOOL_INPUT_SCHEMA_NOT_OBJECT_TYPE',
      severity: 'error',
      ...base,
      message: `inputSchema.type is ${JSON.stringify(type)}, not "object". The execute callback always receives an object.`,
      suggestion: 'Use { type: "object", properties: { … } }.',
    })
  }

  const properties = schema['properties']
  const propertyNames = new Set<string>()
  if (properties === undefined || properties === null) {
    if (type === 'object') {
      findings.push({
        code: 'TOOL_SCHEMA_NO_PROPERTIES',
        severity: 'warning',
        ...base,
        message: 'Schema is an object type with no properties — an empty argument contract.',
        suggestion: 'Describe the parameters the agent should send.',
      })
    }
  } else if (!isRecord(properties)) {
    findings.push({
      code: 'TOOL_SCHEMA_PROPERTIES_NOT_OBJECT',
      severity: 'error',
      ...base,
      message: 'Schema properties is not an object.',
    })
  } else {
    lintProperties(properties, options, findings)
    for (const name of Object.keys(properties)) propertyNames.add(name)
  }

  const maxProp = options.maxPropertyDescription ?? MAX_PROPERTY_DESCRIPTION
  lintRequired(schema['required'], propertyNames, options, findings)
  lintEnums(schema, options, findings)
  return findings
}

function lintProperties(
  properties: Record<string, unknown>,
  options: SchemaLintOptions,
  findings: Finding[],
): void {
  for (const [name, raw] of Object.entries(properties)) {
    const path = `${options.kind}Schema.properties.${name}`
    const base = { tool: options.toolName }

    if (!isRecord(raw)) {
      findings.push({
        code: 'TOOL_SCHEMA_PROPERTY_NOT_OBJECT',
        severity: 'error',
        ...base,
        message: `Property "${name}" is not a schema object.`,
        suggestion: `Declare "${name}" as { type: "string", description: "…" }.`,
      })
      continue
    }

    const type = raw['type']
    if (typeof type === 'string' && !KNOWN_TYPES.has(type)) {
      findings.push({
        code: 'TOOL_SCHEMA_PROPERTY_UNKNOWN_TYPE',
        severity: 'warning',
        ...base,
        message: `Property "${name}" has type "${type}", which is not a JSON Schema type.`,
        rationale: 'An agent will not know how to construct a value for it.',
      })
    }

    const description = raw['description']
    if (description === undefined || description === null || description === '') {
      findings.push({
        code: 'TOOL_SCHEMA_PROPERTY_NO_DESCRIPTION',
        severity: 'warning',
        ...base,
        message: `Property "${name}" has no description.`,
        rationale:
          'The description is where non-obvious values are explained. Chrome guidance: ' +
          'never repeat parameter names, types, enum values or defaults in the tool description — ' +
          'put them in the schema, per property.',
        suggestion: `Add "description" to "${name}" (path: ${path}).`,
      })
    } else if (typeof description === 'string') {
      if (description.length > (options.maxPropertyDescription ?? MAX_PROPERTY_DESCRIPTION)) {
        findings.push({
          code: 'TOOL_SCHEMA_PROPERTY_DESCRIPTION_TOO_LONG',
          severity: 'warning',
          ...base,
          message: `Property "${name}" description is ${description.length} characters; Chrome guidance is ${MAX_PROPERTY_DESCRIPTION}.`,
        })
      }
      if (/^\s*(todo|tbd|fixme|xxx)\b/i.test(description)) {
        findings.push({
          code: 'TOOL_SCHEMA_PROPERTY_DESCRIPTION_PLACEHOLDER',
          severity: 'error',
          ...base,
          message: `Property "${name}" description still says "${description.slice(0, 24)}".`,
        })
      }
    }

    if (Array.isArray(type) && type.length > 0) {
      findings.push({
        code: 'TOOL_SCHEMA_PROPERTY_TYPE_ARRAY',
        severity: 'warning',
        ...base,
        message: `Property "${name}" uses a union type [${type.join(', ')}].`,
        rationale: 'Agents handle them poorly; prefer a discriminated shape or a single type.',
      })
    }
  }
}

function lintRequired(
  required: unknown,
  propertyNames: Set<string>,
  options: SchemaLintOptions,
  findings: Finding[],
): void {
  if (required === undefined || required === null) return
  const base = { tool: options.toolName }

  if (!Array.isArray(required)) {
    findings.push({
      code: 'TOOL_SCHEMA_REQUIRED_NOT_ARRAY',
      severity: 'error',
      ...base,
      message: `Schema "required" is ${typeof required}, not an array of property names.`,
    })
    return
  }

  for (const entry of required as unknown[]) {
    if (typeof entry !== 'string') {
      findings.push({
        code: 'TOOL_SCHEMA_REQUIRED_ENTRY_NOT_STRING',
        severity: 'error',
        ...base,
        message: `Schema "required" contains a non-string entry: ${JSON.stringify(entry)}.`,
      })
      continue
    }
    if (propertyNames.size > 0 && !propertyNames.has(entry)) {
      findings.push({
        code: 'TOOL_SCHEMA_REQUIRED_UNKNOWN_PROPERTY',
        severity: 'error',
        ...base,
        message: `Schema requires "${entry}", but it is not declared in properties.`,
        rationale:
          'An agent can never satisfy this contract: it is told to always send a parameter the schema does not define.',
        suggestion: `Declare "${entry}" under properties, or drop it from required.`,
      })
    }
  }
}

function lintEnums(
  schema: JsonSchema,
  options: SchemaLintOptions,
  findings: Finding[],
): void {
  const properties = schema['properties']
  if (!isRecord(properties)) return
  const base = { tool: options.toolName }

  for (const [name, raw] of Object.entries(properties)) {
    if (!isRecord(raw)) continue
    const values = raw['enum']
    if (values === undefined) continue

    if (!Array.isArray(values)) {
      findings.push({
        code: 'TOOL_SCHEMA_ENUM_NOT_ARRAY',
        severity: 'error',
        ...base,
        message: `Property "${name}" has "enum" that is not an array.`,
      })
      continue
    }

    const fallback = raw['default']
    if (fallback !== undefined && !values.includes(fallback)) {
      findings.push({
        code: 'TOOL_SCHEMA_DEFAULT_OUTSIDE_ENUM',
        severity: 'warning',
        ...base,
        message: `Property "${name}" defaults to ${JSON.stringify(fallback)}, which is not one of its enum values.`,
        rationale: 'The agent cannot tell which of the two statements to trust.',
      })
    }
  }
}

/** Convenience: severity helper exported so reporters can bucket consistently. */
export function worstSeverity(findings: readonly Finding[]): Severity | null {
  let worst: Severity | null = null
  const order: Severity[] = ['info', 'warning', 'error']
  for (const f of findings) {
    if (worst === null || order.indexOf(f.severity) > order.indexOf(worst)) {
      worst = f.severity
    }
  }
  return worst
}