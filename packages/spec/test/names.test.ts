import { describe, expect, it } from 'vitest'
import {
  TOOL_NAME_MAX,
  isValidToolName,
  splitNameTokens,
  writeLikeName,
} from '../src/names'

describe('isValidToolName', () => {
  it('accepts the spec grammar', () => {
    expect(isValidToolName('search_products')).toBe(true)
    expect(isValidToolName('add-to-cart')).toBe(true)
    expect(isValidToolName('a.b.c')).toBe(true)
    expect(isValidToolName('A1')).toBe(true)
  })

  it('rejects empty and over-long names', () => {
    expect(isValidToolName('')).toBe(false)
    expect(isValidToolName('a'.repeat(TOOL_NAME_MAX + 1))).toBe(false)
    expect(isValidToolName('a'.repeat(TOOL_NAME_MAX))).toBe(true)
  })

  it('rejects characters outside the grammar', () => {
    expect(isValidToolName('has space')).toBe(false)
    expect(isValidToolName('café')).toBe(false)
    expect(isValidToolName('tool!')).toBe(false)
    expect(isValidToolName('a/b')).toBe(false)
  })

  it('rejects non-strings', () => {
    expect(isValidToolName(undefined)).toBe(false)
    expect(isValidToolName(null)).toBe(false)
    expect(isValidToolName(42)).toBe(false)
  })
})

describe('splitNameTokens', () => {
  it('splits camelCase', () => {
    expect(splitNameTokens('addToCart')).toEqual(['add', 'to', 'cart'])
  })

  it('splits separators', () => {
    expect(splitNameTokens('add_to-cart.v2')).toEqual(['add', 'to', 'cart', 'v2'])
  })

  it('lowercases everything', () => {
    expect(splitNameTokens('DeleteItem')).toEqual(['delete', 'item'])
  })
})

describe('writeLikeName', () => {
  it('flags mutation verbs', () => {
    expect(writeLikeName('add_to_cart')).toBe(true)
    expect(writeLikeName('addToCart')).toBe(true)
    expect(writeLikeName('deleteItem')).toBe(true)
    expect(writeLikeName('create-event')).toBe(true)
    expect(writeLikeName('submitOrder')).toBe(true)
    expect(writeLikeName('login')).toBe(true)
  })

  it('does not flag read-only names', () => {
    expect(writeLikeName('search_products')).toBe(false)
    expect(writeLikeName('getOrders')).toBe(false)
    expect(writeLikeName('list_users')).toBe(false)
    expect(writeLikeName('fetch_invoice')).toBe(false)
  })

  it('regression: substring matching must not fire', () => {
    // `output` contains the substring `put`; token matching must not flag it.
    expect(writeLikeName('huge_output')).toBe(false)
    expect(writeLikeName('output')).toBe(false)
    expect(writeLikeName('compute_total')).toBe(false)
    // `describe` contains `scribe`-ish noise, `insight` contains `sight`.
    expect(writeLikeName('describe_page')).toBe(false)
    expect(writeLikeName('insight_summary')).toBe(false)
  })

  it('treats unknown verbs as read-only (fails open)', () => {
    expect(writeLikeName('teleport_user')).toBe(false)
    expect(writeLikeName('x')).toBe(false)
  })
})