import { describe, expect, it } from 'vitest'
import { annotationFindings, assessRisk, effectiveAnnotations } from '../src/annotations'
import { writeLikeName } from '../src/names'

const risk = (name: string, annotations: Record<string, boolean> | null | undefined) =>
  assessRisk({ name, annotations, writeLikeName })

describe('effectiveAnnotations', () => {
  it('treats absent annotations as all-false', () => {
    expect(effectiveAnnotations(undefined)).toEqual({
      readOnlyHint: false,
      untrustedContentHint: false,
      consequentialHint: false,
      debugging: false,
    })
  })

  it('treats null annotations (Chrome 160+) as all-false', () => {
    expect(effectiveAnnotations(null).readOnlyHint).toBe(false)
  })

  it('coerces truthy non-booleans to false', () => {
    expect(effectiveAnnotations({ readOnlyHint: 'yes' as unknown as boolean }).readOnlyHint).toBe(false)
  })
})

describe('assessRisk ordering', () => {
  it('consequential outranks everything', () => {
    const r = risk('checkout', { consequentialHint: true, readOnlyHint: true })
    expect(r.level).toBe('consequential')
    expect(r.requiresHumanReview).toBe(true)
  })

  it('a read-only annotation on a write-like name is mislabeled', () => {
    const r = risk('delete_account', { readOnlyHint: true })
    expect(r.level).toBe('mislabeled')
    expect(r.blockedByDefault).toBe(true)
    expect(r.requiresHumanReview).toBe(true)
  })

  it('absent annotations means mutating', () => {
    const r = risk('search_products', undefined)
    expect(r.level).toBe('mutating')
    expect(r.blockedByDefault).toBe(true)
    expect(r.requiresHumanReview).toBe(false)
  })

  it('explicit false annotations means mutating', () => {
    const r = risk('search_products', { readOnlyHint: false })
    expect(r.level).toBe('mutating')
  })

  it('a plain read-only tool is safe', () => {
    const r = risk('search_products', { readOnlyHint: true })
    expect(r.level).toBe('read-only')
    expect(r.blockedByDefault).toBe(false)
  })

  it('debugging beats untrusted-output for precedence', () => {
    const r = risk('dump_state', { readOnlyHint: true, debugging: true, untrustedContentHint: true })
    expect(r.level).toBe('debug-only')
  })

  it('untrusted content is surfaced on an otherwise safe tool', () => {
    const r = risk('fetch_comments', { readOnlyHint: true, untrustedContentHint: true })
    expect(r.level).toBe('untrusted-output')
    expect(r.blockedByDefault).toBe(false)
  })
})

describe('annotationFindings', () => {
  it('emits an error-severity finding for a mislabeled tool', () => {
    const [finding] = annotationFindings({ name: 'delete_account', annotations: { readOnlyHint: true }, writeLikeName })
    expect(finding?.severity).toBe('error')
    expect(finding?.code).toBe('TOOL_RISK_MISLABELED')
    expect(finding?.tool).toBe('delete_account')
  })

  it('suggests a config escape hatch only for the mutating class', () => {
    const [finding] = annotationFindings({ name: 'search_products', writeLikeName })
    expect(finding?.suggestion).toContain('allowedTools')
  })
})