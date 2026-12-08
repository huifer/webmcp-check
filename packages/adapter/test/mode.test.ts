import { describe, expect, it } from 'vitest'
import { detectMode, modeExplanation } from '../src/mode'
import type { Capabilities } from '@webmcp-check/spec'
import type { DeclarativeTool } from '../src/declarative'

function baseCapabilities(overrides: Partial<Capabilities> = {}): Capabilities {
  return {
    hasModelContext: true,
    hasGetTools: true,
    hasExecuteTool: true,
    hasRegisterTool: true,
    hasWaitForToolsUntil: true,
    hasToolChangeEvent: true,
    secureContext: true,
    looksLikePolyfill: false,
    chromiumVersion: '160.0.0',
    userAgent: 'Chrome/160.0.0',
    ...overrides,
  }
}

function baseDeclarative(overrides: Partial<DeclarativeTool>[] = []): DeclarativeTool[] {
  return overrides.map(o => ({
    name: 'test',
    description: 'Test tool',
    autoSubmit: false,
    params: [],
    source: 'declarative' as const,
    ...o,
  }))
}

describe('detectMode', () => {
  it('native when full API present and not polyfill', () => {
    expect(detectMode({
      capabilities: baseCapabilities(),
      declarativeTools: [],
    })).toBe('native')
  })

  it('polyfill when looksLikePolyfill is true', () => {
    expect(detectMode({
      capabilities: baseCapabilities({ looksLikePolyfill: true }),
      declarativeTools: [],
    })).toBe('polyfill')
  })

  it('source-only when no modelContext but declarative tools exist', () => {
    expect(detectMode({
      capabilities: baseCapabilities({ hasModelContext: false, hasGetTools: false, hasExecuteTool: false }),
      declarativeTools: baseDeclarative([{ name: 'search', description: 'Search' }]),
    })).toBe('source-only')
  })

  it('source-only when modelContext exists but no getTools/executeTool', () => {
    expect(detectMode({
      capabilities: baseCapabilities({ hasGetTools: false, hasExecuteTool: false }),
      declarativeTools: baseDeclarative([{ name: 'search', description: 'Search' }]),
    })).toBe('source-only')
  })

  it('unsupported when nothing at all', () => {
    expect(detectMode({
      capabilities: baseCapabilities({ hasModelContext: false, hasGetTools: false, hasExecuteTool: false }),
      declarativeTools: [],
    })).toBe('unsupported')
  })

  it('unsupported when modelContext but no getTools/executeTool and no declarative', () => {
    expect(detectMode({
      capabilities: baseCapabilities({ hasGetTools: false, hasExecuteTool: false }),
      declarativeTools: [],
    })).toBe('unsupported')
  })

  it('native takes precedence over declarative when both present', () => {
    expect(detectMode({
      capabilities: baseCapabilities(),
      declarativeTools: baseDeclarative([{ name: 'search', description: 'Search' }]),
    })).toBe('native')
  })
})

describe('modeExplanation', () => {
  it('native explanation mentions interoperability', () => {
    const exp = modeExplanation('native', {
      capabilities: baseCapabilities(),
      declarativeTools: [],
    })
    expect(exp).toContain('interoperability')
    expect(exp).toContain('Chromium')
  })

  it('polyfill explanation warns not cross-browser', () => {
    const exp = modeExplanation('polyfill', {
      capabilities: baseCapabilities({ looksLikePolyfill: true }),
      declarativeTools: [],
    })
    expect(exp).toContain('polyfill')
    expect(exp).toContain('NOT prove cross-browser')
  })

  it('source-only explanation mentions declarative', () => {
    const exp = modeExplanation('source-only', {
      capabilities: baseCapabilities({ hasModelContext: false }),
      declarativeTools: baseDeclarative([{ name: 'search', description: 'Search' }]),
    })
    expect(exp).toContain('declarative')
  })

  it('unsupported explanation is clear', () => {
    const exp = modeExplanation('unsupported', {
      capabilities: baseCapabilities({ hasModelContext: false, hasGetTools: false, hasExecuteTool: false }),
      declarativeTools: [],
    })
    expect(exp).toContain('No WebMCP surface')
  })
})