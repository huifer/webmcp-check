import { describe, expect, it } from 'vitest'
import { lintDescription } from '../src/descriptions'

const opts = { toolName: 'demo', propertyNames: ['query', 'category', 'limit'] } as const

describe('lintDescription', () => {
  it('empty → error', () => {
    const f = lintDescription('', opts)
    expect(f.some((x) => x.code === 'TOOL_DESCRIPTION_EMPTY')).toBe(true)
  })

  it('whitespace only → error', () => {
    const f = lintDescription('   ', opts)
    expect(f.some((x) => x.code === 'TOOL_DESCRIPTION_EMPTY')).toBe(true)
  })

  it('placeholder text → error', () => {
    const f = lintDescription('TODO: implement me', opts)
    expect(f.some((x) => x.code === 'TOOL_DESCRIPTION_PLACEHOLDER')).toBe(true)
    expect(lintDescription('FIXME', opts).some((x) => x.code === 'TOOL_DESCRIPTION_PLACEHOLDER')).toBe(true)
    expect(lintDescription('Lorem ipsum dolor', opts).some((x) => x.code === 'TOOL_DESCRIPTION_PLACEHOLDER')).toBe(true)
  })

  it('too long → warning', () => {
    const f = lintDescription('x'.repeat(501), opts)
    expect(f.some((x) => x.code === 'TOOL_DESCRIPTION_TOO_LONG')).toBe(true)
  })

  it('negative framing at start → warning', () => {
    const f = lintDescription('This tool does not modify anything.', opts)
    expect(f.some((x) => x.code === 'TOOL_DESCRIPTION_NEGATIVE_FRAMING')).toBe(true)
    expect(lintDescription('You cannot use this for payments.', opts).some((x) => x.code === 'TOOL_DESCRIPTION_NEGATIVE_FRAMING')).toBe(true)
    expect(lintDescription('Only use when the user is logged in.', opts).some((x) => x.code === 'TOOL_DESCRIPTION_NEGATIVE_FRAMING')).toBe(true)
  })

  it('positive description → no negative framing finding', () => {
    const f = lintDescription('Search the catalog and return matching products.', opts)
    expect(f.some((x) => x.code === 'TOOL_DESCRIPTION_NEGATIVE_FRAMING')).toBe(false)
  })

  it('repeats parameter name from schema → warning', () => {
    const f = lintDescription('Search for query in the given category.', opts)
    expect(f.some((x) => x.code === 'TOOL_DESCRIPTION_REPEATS_PARAMETERS')).toBe(true)
  })

  it('short parameter names are ignored in repetition check', () => {
    // 'id' is length 2 → ignored
    const f = lintDescription('Get the id.', { toolName: 'demo', propertyNames: ['id'] })
    expect(f.some((x) => x.code === 'TOOL_DESCRIPTION_REPEATS_PARAMETERS')).toBe(false)
  })

  it('clean description → no findings', () => {
    const f = lintDescription('Search the product catalog and return a list of matches.', opts)
    expect(f.length).toBe(0)
  })
})