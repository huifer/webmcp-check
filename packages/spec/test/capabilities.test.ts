import { describe, expect, it } from 'vitest'
import {
  looksLikePlatformObject,
  parseChromiumVersion,
  detectMode,
  changesSince,
  POLYFILL_MARKERS,
} from '../src/capabilities'

describe('looksLikePlatformObject', () => {
  it('detects a Chrome-160 platform object', () => {
    const tool = Object.create(null, {
      name: { value: 'test', enumerable: false, configurable: true },
      description: { value: 'desc', enumerable: false },
      inputSchema: { value: null, enumerable: false },
    })
    expect(looksLikePlatformObject(tool)).toBe(true)
  })

  it('rejects a plain object with enumerable keys', () => {
    const tool = { name: 'test', description: 'desc', inputSchema: null }
    expect(looksLikePlatformObject(tool)).toBe(false)
  })

  it('rejects non-objects', () => {
    expect(looksLikePlatformObject(null)).toBe(false)
    expect(looksLikePlatformObject('string')).toBe(false)
  })
})

describe('parseChromiumVersion', () => {
  it('extracts major.minor.patch from a realistic UA', () => {
    const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.7000.1 Safari/537.36'
    expect(parseChromiumVersion(ua)).toBe('160.0.7000')
  })

  it('handles Chromium-branded UA', () => {
    const ua = 'Chromium/154.0.8017.0'
    expect(parseChromiumVersion(ua)).toBe('154.0.8017')
  })

  it('returns undefined on missing or malformed UA', () => {
    expect(parseChromiumVersion('')).toBeUndefined()
    expect(parseChromiumVersion('Mozilla/5.0 (compatible; Googlebot)')).toBeUndefined()
  })
})

describe('detectMode', () => {
  it('unsupported when no modelContext', () => {
    expect(detectMode({ hasModelContext: false, hasGetTools: true, hasExecuteTool: true, hasRegisterTool: true, hasWaitForToolsUntil: false, hasToolChangeEvent: false, secureContext: true, looksLikePolyfill: false })).toBe('unsupported')
  })

  it('polyfill when context exists but looks like a polyfill', () => {
    expect(detectMode({ hasModelContext: true, hasGetTools: true, hasExecuteTool: true, hasRegisterTool: true, hasWaitForToolsUntil: false, hasToolChangeEvent: false, secureContext: true, looksLikePolyfill: true })).toBe('polyfill')
  })

  it('native when context exists with getTools and executeTool', () => {
    expect(detectMode({ hasModelContext: true, hasGetTools: true, hasExecuteTool: true, hasRegisterTool: true, hasWaitForToolsUntil: true, hasToolChangeEvent: true, secureContext: true, looksLikePolyfill: false })).toBe('native')
  })

  it('unsupported when context exists but cannot list/execute', () => {
    expect(detectMode({ hasModelContext: true, hasGetTools: false, hasExecuteTool: false, hasRegisterTool: true, hasWaitForToolsUntil: false, hasToolChangeEvent: false, secureContext: true, looksLikePolyfill: false })).toBe('unsupported')
  })
})

describe('changesSince', () => {
  it('returns changes with milestone > given version', () => {
    const list = changesSince('154.0.8017')
    // Should include 155 and above
    expect(list.some((c) => c.version === '155')).toBe(true)
    expect(list.some((c) => c.version === '160')).toBe(true)
    expect(list.some((c) => c.version === '154')).toBe(false)
  })

  it('empty on unknown or missing version', () => {
    expect(changesSince('')).toEqual([])
    expect(changesSince('not a version')).toEqual([])
    expect(changesSince(undefined)).toEqual([])
  })
})

describe('POLYFILL_MARKERS', () => {
  it('is a readonly tuple of known polyfill markers', () => {
    expect(POLYFILL_MARKERS).toContain('__webmcpPolyfill')
    expect(POLYFILL_MARKERS).toContain('__isWebMCPPolyfill')
    expect(POLYFILL_MARKERS).toContain('polyfilled')
  })
})