import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { discover } from '../src/discovery'

// These integration tests require Playwright Chromium with the WebMCP flag.
// They are skipped by default. Run with `SKIP_INTEGRATION=0 pnpm test` to enable.

const SKIP = process.env.SKIP_INTEGRATION !== '0'

let browser: Browser | undefined

// Quick probe to check if this Chromium build supports WebMCP
async function checkWebMCPSupport(): Promise<boolean> {
  const probe = await chromium.launch({
    headless: true,
    args: ['--enable-features=WebMCPTesting'],
  })
  const page = await probe.newPage()
  await page.goto('about:blank')
  const hasSupport = await page.evaluate(() => 'modelContext' in document)
  await probe.close()
  return hasSupport
}

beforeAll(async () => {
  if (SKIP) return

  const hasWebMCP = await checkWebMCPSupport()
  if (!hasWebMCP) {
    console.log('[integration] WebMCP not available in this Chromium build — skipping integration tests')
    return
  }

  browser = await chromium.launch({
    headless: true,
    args: ['--enable-features=WebMCPTesting'],
  })
}, 120000)

afterAll(async () => {
  if (browser) await browser.close()
})

function hasBrowser(): boolean {
  return browser !== undefined
}

describe.skipIf(SKIP || !hasBrowser())('discovery integration (requires local fixture server + WebMCP support)', () => {
  it('native mode on fixture site', async () => {
    const { result } = await discover({
      url: `file://${import.meta.dirname}/../../../examples/fixture-site/index.html`,
      launchArgs: ['--enable-features=WebMCPTesting'],
    }, browser!)

    expect(result.mode).toBe('native')
    expect(result.tools.length).toBeGreaterThanOrEqual(4)
    const names = result.tools.map(t => t.name).sort()
    expect(names).toContain('search_products')
    expect(names).toContain('add_to_cart')
    expect(names).toContain('checkout')
    expect(names).toContain('fetch_reviews')

    const search = result.tools.find(t => t.name === 'search_products')
    expect(search?.annotations?.readOnlyHint).toBe(true)

    const addToCart = result.tools.find(t => t.name === 'add_to_cart')
    expect(addToCart?.annotations?.readOnlyHint).toBe(false)

    const checkout = result.tools.find(t => t.name === 'checkout')
    expect(checkout?.annotations?.consequentialHint).toBe(true)

    const fetchReviews = result.tools.find(t => t.name === 'fetch_reviews')
    expect(fetchReviews?.annotations?.readOnlyHint).toBe(true)
    expect(fetchReviews?.annotations?.untrustedContentHint).toBe(true)
  })

  it('polyfill mode on polyfill fixture', async () => {
    const { result } = await discover({
      url: `file://${import.meta.dirname}/../../../examples/fixture-site/polyfill.html`,
      launchArgs: ['--enable-features=WebMCPTesting'],
    }, browser!)

    expect(result.mode).toBe('polyfill')
    expect(result.tools).toHaveLength(1)
    expect(result.tools[0]?.name).toBe('polyfill_search')
  })

  it('source-only mode on declarative fixture', async () => {
    const { result } = await discover({
      url: `file://${import.meta.dirname}/../../../examples/fixture-site/declarative.html`,
      launchArgs: ['--enable-features=WebMCPTesting'],
    }, browser!)

    expect(result.mode).toBe('source-only')
    expect(result.declarativeTools.length).toBe(2)
    const names = result.declarativeTools.map(t => t.name).sort()
    expect(names).toEqual(['contact_us', 'search_products'])
  })

  it('unsupported mode on unsupported fixture', async () => {
    const { result } = await discover({
      url: `file://${import.meta.dirname}/../../../examples/fixture-site/unsupported.html`,
      launchArgs: ['--enable-features=WebMCPTesting'],
    }, browser!)

    expect(result.mode).toBe('unsupported')
    expect(result.tools.length).toBe(0)
    expect(result.declarativeTools.length).toBe(0)
  })

  it('reports Permissions-Policy blocking', async () => {
    const { result } = await discover({
      url: `file://${import.meta.dirname}/../../../examples/fixture-site/permissions-policy.html`,
      launchArgs: ['--enable-features=WebMCPTesting'],
    }, browser!)

    expect(result.permissionsPolicy.toolsAllowed).toBe(false)
    expect(result.findings.some(f => f.code === 'PERMISSIONS_POLICY_BLOCKS_TOOLS')).toBe(true)
  })
})