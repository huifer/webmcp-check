import { describe, expect, it } from 'vitest'
import { normalizeTool, normalizeTools } from '../src/normalize'

describe('normalizeTool — Chrome 160 platform object trap', () => {
  it('reads fields from a platform object with zero enumerable keys', () => {
    const raw = Object.create(null, {
      name: { value: 'search_products', enumerable: false, configurable: true },
      title: { value: 'Search Products', enumerable: false },
      description: { value: 'Find products by keyword.', enumerable: false },
      inputSchema: { value: { type: 'object', properties: {} }, enumerable: false },
      outputSchema: { value: null, enumerable: false },
      annotations: { value: { readOnlyHint: true }, enumerable: false },
      origin: { value: 'https://shop.example', enumerable: false },
    })

    const tool = normalizeTool(raw)
    expect(tool).not.toBeNull()
    expect(tool!.name).toBe('search_products')
    expect(tool!.title).toBe('Search Products')
    expect(tool!.description).toBe('Find products by keyword.')
    expect(tool!.inputSchema).toEqual({ type: 'object', properties: {} })
    expect(tool!.outputSchema).toBeNull()
    expect(tool!.annotations).toEqual({ readOnlyHint: true })
    expect(tool!.wasPlatformObject).toBe(true)
    expect(tool!.inputSchemaEncoding).toBe('object')
    expect(tool!.outputSchemaEncoding).toBe('absent')
  })

  it('normalizes null inputSchema/outputSchema/annotations (Chrome 160+)', () => {
    const raw = Object.create(null, {
      name: { value: 'login', enumerable: false },
      description: { value: 'Log the user in.', enumerable: false },
      inputSchema: { value: null, enumerable: false },
      outputSchema: { value: null, enumerable: false },
      annotations: { value: null, enumerable: false },
    })

    const tool = normalizeTool(raw)
    expect(tool).not.toBeNull()
    expect(tool!.inputSchema).toBeNull()
    expect(tool!.outputSchema).toBeNull()
    expect(tool!.annotations).toBeNull()
    expect(tool!.inputSchemaEncoding).toBe('absent')
    expect(tool!.outputSchemaEncoding).toBe('absent')
  })

  it('parses stringified pre-155 schema', () => {
    const raw = Object.create(null, {
      name: { value: 'checkout', enumerable: false },
      description: { value: 'Pay for the order.', enumerable: false },
      inputSchema: { value: '{"type":"object","properties":{}}', enumerable: false },
    })

    const tool = normalizeTool(raw)
    expect(tool).not.toBeNull()
    expect(tool!.inputSchema).toEqual({ type: 'object', properties: {} })
    expect(tool!.inputSchemaEncoding).toBe('stringified')
  })

  it('records a note when stringified schema is unparseable', () => {
    const raw = Object.create(null, {
      name: { value: 'broken', enumerable: false },
      description: { value: 'Broken schema.', enumerable: false },
      inputSchema: { value: '{not json', enumerable: false },
    })

    const tool = normalizeTool(raw)
    expect(tool).not.toBeNull()
    expect(tool!.inputSchemaEncoding).toBe('other')
    expect((tool as any).inputSchemaNote).toContain('could not parse')
  })

  it('flags pre-160 legacy `window` field', () => {
    const raw = Object.create(null, {
      name: { value: 'old', enumerable: false },
      description: { value: 'Pre-160.', enumerable: false },
      window: { value: 'https://example.com', enumerable: false },
    })

    const tool = normalizeTool(raw)
    expect(tool).not.toBeNull()
    expect(tool!.legacyWindowPresent).toBe(true)
  })

  it('returns null for non-objects and empty names', () => {
    expect(normalizeTool(null)).toBeNull()
    expect(normalizeTool('string')).toBeNull()
    expect(normalizeTool(Object.create(null, { name: { value: '', enumerable: false } }))).toBeNull()
  })
})

describe('normalizeTools array', () => {
  it('drops broken entries', () => {
    const raw = [
      Object.create(null, { name: { value: 'ok', enumerable: false }, description: { value: 'good', enumerable: false } }),
      'not a tool',
      null,
      Object.create(null, { name: { value: '', enumerable: false }, description: { value: 'bad', enumerable: false } }),
    ]
    const { tools, dropped } = normalizeTools(raw)
    expect(tools.length).toBe(1)
    expect(dropped).toBe(3)
  })
})