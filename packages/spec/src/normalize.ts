/**
 * Normalizing a raw `getTools()` result into something we can reason about.
 *
 * Three browser realities have to survive this function intact:
 *
 * 1. Chrome 160+ returns *platform objects*. `JSON.stringify(tool)` is `"{}"`,
 *    `{ ...tool }` copies nothing, `structuredClone(tool)` throws. Fields must be
 *    read individually, which is also why the adapter sends a plain snapshot
 *    across the Playwright boundary instead of the tool objects themselves.
 * 2. Before Chrome 155, `inputSchema` came back as a stringified JSON document.
 *    We accept both shapes and record which one we saw.
 * 3. Before Chrome 160, `annotations` came back as an object; from 160 on it is
 *    `null` when the page registered none. `null` means "all four hints are
 *    false" — a mutating tool, not an unknown one.
 */

import type { DiscoveredTool, JsonSchema, ToolAnnotations } from './types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** How the schema arrived, for provenance in the report. */
export type SchemaEncoding = 'object' | 'stringified' | 'absent' | 'other'

export interface NormalizedTool extends DiscoveredTool {
  /** Provenance of the input schema encoding as the browser returned it. */
  inputSchemaEncoding: SchemaEncoding
  outputSchemaEncoding: SchemaEncoding
  /** True when the raw value was a platform object (no enumerable keys). */
  wasPlatformObject: boolean
  /** Pre-160 field name `window` if present; `source` from 160 on. */
  legacyWindowPresent: boolean
  /** Set when the schema was returned as an unparseable string. */
  inputSchemaNote?: string
  outputSchemaNote?: string
}

function readField(tool: Record<string, unknown> | object, key: string): unknown {
  try {
    return (tool as Record<string, unknown>)[key]
  } catch {
    return undefined
  }
}

function decodeSchema(
  value: unknown,
  kind: 'input' | 'output',
  toolName: string,
): { schema: JsonSchema | null; encoding: SchemaEncoding; note?: string } {
  if (value === undefined) {
    return { schema: null, encoding: 'absent' }
  }
  if (value === null) {
    // Chrome 160: absent schema is null.
    return { schema: null, encoding: 'absent' }
  }
  if (isRecord(value)) {
    return { schema: value as JsonSchema, encoding: 'object' }
  }
  if (typeof value === 'string') {
    // Pre-155 builds stringify the schema in getTools().
    try {
      const parsed: unknown = JSON.parse(value)
      if (isRecord(parsed)) {
        return { schema: parsed as JsonSchema, encoding: 'stringified' }
      }
    } catch {
      // fall through
    }
    return {
      schema: null,
      encoding: 'other',
      note: `${kind}Schema is a string we could not parse as JSON on "${toolName}".`,
    }
  }
  return { schema: null, encoding: 'other' }
}

function decodeAnnotations(value: unknown): ToolAnnotations | null {
  if (isRecord(value)) return value as ToolAnnotations
  // null (Chrome 160+) and absent are both "all four hints false".
  return null
}

/**
 * Normalize one raw tool. Returns `null` when the value is too broken to
 * describe — the caller turns that into a page-level finding instead.
 */
export function normalizeTool(raw: unknown): NormalizedTool | null {
  if (raw === null || typeof raw !== 'object') return null

  const source = raw as Record<string, unknown>
  const name = source.name
  if (typeof name !== 'string' || name === '') return null

  let enumerableKeys = 0
  try {
    enumerableKeys = Object.keys(source).length
  } catch {
    enumerableKeys = -1
  }

  const wasPlatformObject = enumerableKeys === 0
  const legacyWindowPresent = readField(source, 'window') !== undefined

  const title = typeof source.title === 'string' ? source.title : undefined
  const description = typeof source.description === 'string' ? source.description : ''

  const input = decodeSchema(source.inputSchema, 'input', name)
  const output = decodeSchema(source.outputSchema, 'output', name)
  const annotations = decodeAnnotations(source.annotations)
  const origin = typeof source.origin === 'string' ? source.origin : undefined

  return {
    name,
    ...(title !== undefined ? { title } : {}),
    description,
    inputSchema: input.schema,
    outputSchema: output.schema,
    annotations,
    ...(origin !== undefined ? { origin } : {}),
    inputSchemaEncoding: input.encoding,
    outputSchemaEncoding: output.encoding,
    ...(input.note !== undefined ? { inputSchemaNote: input.note } : {}),
    ...(output.note !== undefined ? { outputSchemaNote: output.note } : {}),
    wasPlatformObject,
    legacyWindowPresent,
  }
}

/** Normalize a whole array, reporting which entries could not be normalized. */
export function normalizeTools(raw: unknown): {
  tools: NormalizedTool[]
  dropped: number
} {
  if (!Array.isArray(raw)) return { tools: [], dropped: 0 }
  const tools: NormalizedTool[] = []
  let dropped = 0
  for (const entry of raw as unknown[]) {
    const tool = normalizeTool(entry)
    if (tool) tools.push(tool)
    else dropped += 1
  }
  return { tools, dropped }
}