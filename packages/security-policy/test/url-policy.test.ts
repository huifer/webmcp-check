import { describe, expect, it } from 'vitest'
import { checkNavigationUrl } from '../src/index.js'

describe('navigation URL policy', () => {
  it('accepts explicit public HTTP(S) URLs', () => {
    expect(checkNavigationUrl('https://example.com/products').allowed).toBe(true)
    expect(checkNavigationUrl('http://example.com').allowed).toBe(true)
  })

  it('rejects non-HTTP schemes and embedded credentials', () => {
    expect(checkNavigationUrl('file:///etc/passwd').allowed).toBe(false)
    expect(checkNavigationUrl('javascript:alert(1)').allowed).toBe(false)
    expect(checkNavigationUrl('https://user:pass@example.com').allowed).toBe(false)
  })

  it('blocks loopback, private, link-local, and local names by default', () => {
    for (const url of ['http://localhost:3000', 'http://127.0.0.1', 'http://10.0.0.1', 'http://192.168.1.2', 'http://169.254.169.254', 'http://router.local']) {
      expect(checkNavigationUrl(url).allowed, url).toBe(false)
    }
  })

  it('permits a private origin only when exactly allowlisted', () => {
    expect(checkNavigationUrl('http://localhost:3000/a', { allowedOrigins: ['http://localhost:3000'] }).allowed).toBe(true)
    expect(checkNavigationUrl('http://localhost:3001/a', { allowedOrigins: ['http://localhost:3000'] }).allowed).toBe(false)
    expect(checkNavigationUrl('http://localhost:3000', { allowedOrigins: ['http://localhost:3000.evil'] }).allowed).toBe(false)
  })
})
