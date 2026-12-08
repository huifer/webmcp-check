import { describe, expect, it } from 'vitest'
import { lintSchema, worstSeverity } from '../src/schema'

describe('lintSchema', () => {
  const tool = 'demo_tool'
  const inputOpts = { kind: 'input', toolName: tool } as const
  const outputOpts = { kind: 'output', toolName: tool } as const

  it('missing input schema → info', () => {
    const f = lintSchema(null, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_INPUT_SCHEMA_ABSENT')).toBe(true)
  })

  it('missing output schema → info (Chrome 159+ only)', () => {
    const f = lintSchema(null, outputOpts)
    expect(f.some((x) => x.code === 'TOOL_OUTPUT_SCHEMA_ABSENT')).toBe(true)
  })

  it('non-object schema → error', () => {
    const f = lintSchema('not an object' as any, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_INPUT_SCHEMA_NOT_OBJECT')).toBe(true)
  })

  it('inputSchema not object type → error', () => {
    const f = lintSchema({ type: 'array' }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_INPUT_SCHEMA_NOT_OBJECT_TYPE')).toBe(true)
  })

  it('properties absent on object type → warning', () => {
    const f = lintSchema({ type: 'object' }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_NO_PROPERTIES')).toBe(true)
  })

  it('required property not in properties → error (agent can never satisfy)', () => {
    const f = lintSchema({ type: 'object', properties: { foo: { type: 'string' } }, required: ['bar'] }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_REQUIRED_UNKNOWN_PROPERTY')).toBe(true)
  })

  it('required not an array → error', () => {
    const f = lintSchema({ type: 'object', required: 'foo' }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_REQUIRED_NOT_ARRAY')).toBe(true)
  })

  it('required entry not a string → error', () => {
    const f = lintSchema({ type: 'object', required: [123] }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_REQUIRED_ENTRY_NOT_STRING')).toBe(true)
  })

  it('property with no description → warning', () => {
    const f = lintSchema({ type: 'object', properties: { foo: { type: 'string' } } }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_PROPERTY_NO_DESCRIPTION')).toBe(true)
  })

  it('property description too long → warning', () => {
    const f = lintSchema({ type: 'object', properties: { foo: { type: 'string', description: 'x'.repeat(160) } } }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_PROPERTY_DESCRIPTION_TOO_LONG')).toBe(true)
  })

  it('property description placeholder → error', () => {
    const f = lintSchema({ type: 'object', properties: { foo: { type: 'string', description: 'TODO: fix this' } } }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_PROPERTY_DESCRIPTION_PLACEHOLDER')).toBe(true)
  })

  it('enum not an array → error', () => {
    const f = lintSchema({ type: 'object', properties: { size: { type: 'string', enum: 'S,M,L' } } }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_ENUM_NOT_ARRAY')).toBe(true)
  })

  it('default outside enum → warning', () => {
    const f = lintSchema({ type: 'object', properties: { size: { type: 'string', enum: ['S', 'M', 'L'], default: 'XL' } } }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_DEFAULT_OUTSIDE_ENUM')).toBe(true)
  })

  it('union type array → warning', () => {
    const f = lintSchema({ type: 'object', properties: { foo: { type: ['string', 'number'] } } }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_PROPERTY_TYPE_ARRAY')).toBe(true)
  })

  it('unknown JSON Schema type → warning', () => {
    const f = lintSchema({ type: 'object', properties: { foo: { type: 'datetime' } } }, inputOpts)
    expect(f.some((x) => x.code === 'TOOL_SCHEMA_PROPERTY_UNKNOWN_TYPE')).toBe(true)
  })
})

describe('worstSeverity', () => {
  it('orders error > warning > info', () => {
    expect(worstSeverity([{ code: 'a', severity: 'info', tool: null, message: '' }])).toBe('info')
    expect(worstSeverity([{ code: 'a', severity: 'warning', tool: null, message: '' }])).toBe('warning')
    expect(worstSeverity([{ code: 'a', severity: 'error', tool: null, message: '' }])).toBe('error')
    expect(worstSeverity([{ code: 'a', severity: 'info', tool: null, message: '' }, { code: 'b', severity: 'error', tool: null, message: '' }])).toBe('error')
  })

  it('empty array → null', () => {
    expect(worstSeverity([])).toBeNull()
  })
})