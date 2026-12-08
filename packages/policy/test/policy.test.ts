import { describe, expect, it } from 'vitest'
import { decideExecution, evaluateSurface, parsePolicyConfig, DEFAULT_POLICY } from '../src/policy'
import type { NormalizedTool } from '@webmcp-check/spec'
import { writeLikeName } from '@webmcp-check/spec'

function makeTool(overrides: Partial<NormalizedTool> = {}): NormalizedTool {
  return {
    name: 'test_tool',
    description: 'A test tool',
    inputSchema: null,
    outputSchema: null,
    annotations: null,
    inputSchemaEncoding: 'absent',
    outputSchemaEncoding: 'absent',
    wasPlatformObject: false,
    legacyWindowPresent: false,
    ...overrides,
  }
}

describe('parsePolicyConfig', () => {
  it('returns defaults for null/undefined', () => {
    expect(parsePolicyConfig(null)).toEqual(DEFAULT_POLICY)
    expect(parsePolicyConfig(undefined)).toEqual(DEFAULT_POLICY)
    expect(parsePolicyConfig({})).toEqual(DEFAULT_POLICY)
  })

  it('parses allowedTools array', () => {
    const cfg = parsePolicyConfig({ allowedTools: ['search', 'fetch'] })
    expect(cfg.allowedTools).toEqual(['search', 'fetch'])
  })

  it('ignores non-string entries in allowedTools', () => {
    const cfg = parsePolicyConfig({ allowedTools: ['search', 123, null, 'fetch'] })
    expect(cfg.allowedTools).toEqual(['search', 'fetch'])
  })

  it('parses customWriteVerbs', () => {
    const cfg = parsePolicyConfig({ customWriteVerbs: ['mutate', 'transform'] })
    expect(cfg.customWriteVerbs).toEqual(['mutate', 'transform'])
  })
})

describe('decideExecution', () => {
  it('blocks consequential tools (never allowed)', () => {
    const tool = makeTool({
      name: 'checkout',
      annotations: { consequentialHint: true, readOnlyHint: true },
    })
    const decision = decideExecution(tool, DEFAULT_POLICY, writeLikeName)
    expect(decision.allowed).toBe(false)
    expect(decision.risk).toBe('consequential')
    expect(decision.requiresHumanReview).toBe(true)
  })

  it('blocks mislabeled tools (readOnlyHint + write-like name)', () => {
    const tool = makeTool({
      name: 'delete_account',
      annotations: { readOnlyHint: true },
    })
    const decision = decideExecution(tool, DEFAULT_POLICY, writeLikeName)
    expect(decision.allowed).toBe(false)
    expect(decision.risk).toBe('mislabeled')
    expect(decision.requiresHumanReview).toBe(true)
  })

  it('blocks mutating tools by default', () => {
    const tool = makeTool({ name: 'add_to_cart', annotations: null })
    const decision = decideExecution(tool, DEFAULT_POLICY, writeLikeName)
    expect(decision.allowed).toBe(false)
    expect(decision.risk).toBe('mutating')
    expect(decision.requiresHumanReview).toBe(false)
    expect(decision.configHint).toContain('allowedTools')
  })

  it('allows mutating tools when explicitly allowed', () => {
    const tool = makeTool({ name: 'add_to_cart', annotations: null })
    const cfg = { ...DEFAULT_POLICY, allowedTools: ['add_to_cart'] }
    const decision = decideExecution(tool, cfg, writeLikeName)
    expect(decision.allowed).toBe(true)
    expect(decision.risk).toBe('mutating')
    expect(decision.configHint).toBeUndefined()
  })

  it('allows read-only tools by default', () => {
    const tool = makeTool({
      name: 'search_products',
      annotations: { readOnlyHint: true },
    })
    const decision = decideExecution(tool, DEFAULT_POLICY, writeLikeName)
    expect(decision.allowed).toBe(true)
    expect(decision.risk).toBe('read-only')
  })

  it('allows untrusted-output tools (warning but not blocked)', () => {
    const tool = makeTool({
      name: 'fetch_reviews',
      annotations: { readOnlyHint: true, untrustedContentHint: true },
    })
    const decision = decideExecution(tool, DEFAULT_POLICY, writeLikeName)
    expect(decision.allowed).toBe(true)
    expect(decision.risk).toBe('untrusted-output')
  })

  it('allows debug-only tools (warning but not blocked)', () => {
    const tool = makeTool({
      name: 'dump_state',
      annotations: { readOnlyHint: true, debugging: true },
    })
    const decision = decideExecution(tool, DEFAULT_POLICY, writeLikeName)
    expect(decision.allowed).toBe(true)
    expect(decision.risk).toBe('debug-only')
  })

  it('consequential outranks readOnlyHint', () => {
    const tool = makeTool({
      name: 'checkout',
      annotations: { consequentialHint: true, readOnlyHint: true },
    })
    const decision = decideExecution(tool, DEFAULT_POLICY, writeLikeName)
    expect(decision.risk).toBe('consequential')
  })
})

describe('evaluateSurface', () => {
  it('aggregates decisions and findings', () => {
    const tools: NormalizedTool[] = [
      makeTool({ name: 'search_products', annotations: { readOnlyHint: true } }),
      makeTool({ name: 'add_to_cart', annotations: null }),
      makeTool({ name: 'checkout', annotations: { consequentialHint: true } }),
      makeTool({ name: 'delete_account', annotations: { readOnlyHint: true } }),
    ]
    const { decisions, findings, hasHumanReviewTools, hasBlockedMutatingTools } =
      evaluateSurface(tools, DEFAULT_POLICY, writeLikeName)

    expect(decisions).toHaveLength(4)
    expect(decisions[0]!.allowed).toBe(true)   // search_products
    expect(decisions[1]!.allowed).toBe(false)  // add_to_cart
    expect(decisions[2]!.allowed).toBe(false)  // checkout
    expect(decisions[3]!.allowed).toBe(false)  // delete_account

    expect(hasHumanReviewTools).toBe(true)     // checkout + delete_account
    expect(hasBlockedMutatingTools).toBe(true) // add_to_cart
    expect(findings.length).toBeGreaterThan(0)
  })

  it('allows mutating tools when explicitly allowed', () => {
    const tools: NormalizedTool[] = [
      makeTool({ name: 'search_products', annotations: { readOnlyHint: true } }),
      makeTool({ name: 'add_to_cart', annotations: null }),
    ]
    const cfg = { ...DEFAULT_POLICY, allowedTools: ['add_to_cart'] }
    const { decisions, hasBlockedMutatingTools } = evaluateSurface(tools, cfg, writeLikeName)

    expect(decisions[0]!.allowed).toBe(true)
    expect(decisions[1]!.allowed).toBe(true)
    expect(hasBlockedMutatingTools).toBe(false)
  })
})