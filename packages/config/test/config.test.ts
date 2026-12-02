import { describe, expect, it } from 'vitest'
import { parseConfigYaml, parseJourneyYaml, starterConfigYaml } from '../src/index.js'

const validConfig = `
version: 1
project:
  name: storefront
  baseUrl: https://staging.example.com
runtime:
  mode: polyfill-allowed
  browser: chromium
  timeoutMs: 15000
  navigationTimeoutMs: 20000
policy:
  execution: read-only
  allowedOrigins:
    - https://staging.example.com
  allowConsequential: false
  allowUnknownMutationRisk: false
  captureScreenshots: false
  redact:
    - password
journeys:
  - id: product-search
    name: Search products
    steps:
      - action: waitForTools
        timeoutMs: 10000
      - action: assertToolExists
        tool: search_products
`

describe('project config parsing', () => {
  it('parses the RFC 9 example shape', () => {
    const result = parseConfigYaml(validConfig)
    expect(result.findings).toEqual([])
    expect(result.value?.project.name).toBe('storefront')
    expect(result.value?.policy.execution).toBe('read-only')
    expect(result.value?.journeys[0]?.steps).toHaveLength(2)
  })

  it('rejects unknown keys instead of ignoring them', () => {
    const result = parseConfigYaml(`${validConfig}\nunexpected: true`)
    expect(result.value).toBeUndefined()
    expect(result.findings[0]?.code).toBe('WMCP-CONFIG-001')
  })

  it('requires exact origins without a path in the allowlist', () => {
    const result = parseConfigYaml(validConfig.replace('    - https://staging.example.com', '    - https://staging.example.com/path'))
    expect(result.value).toBeUndefined()
    expect(result.findings.some((item) => item.location.includes('allowedOrigins'))).toBe(true)
  })

  it('rejects a wildcard allowlist entry', () => {
    const result = parseConfigYaml(validConfig.replace('    - https://staging.example.com', '    - https://*.example.com'))
    expect(result.value).toBeUndefined()
  })

  it('rejects a non-HTTPS baseUrl', () => {
    const result = parseConfigYaml(validConfig.replace('https://staging.example.com', 'ftp://staging.example.com'))
    expect(result.value).toBeUndefined()
    expect(result.findings.some((item) => item.location.includes('baseUrl'))).toBe(true)
  })

  it('rejects duplicate journey ids', () => {
    const journeyBlock = [
      '  - id: product-search',
      '    name: Search products',
      '    steps:',
      '      - action: waitForTools',
      '        timeoutMs: 10000',
    ].join('\n')
    const duplicated = validConfig.replace(journeyBlock, `${journeyBlock}\n${journeyBlock}`)
    const result = parseConfigYaml(duplicated)
    expect(result.value).toBeUndefined()
    expect(result.findings.some((item) => item.message.includes('unique'))).toBe(true)
  })

  it('round-trips the generated starter config', () => {
    const parsed = parseConfigYaml(starterConfigYaml)
    expect(parsed.findings).toEqual([])
    expect(parsed.value?.journeys[0]?.id).toBe('smoke')
  })
})

describe('journey parsing', () => {
  it('accepts the documented step set', () => {
    const result = parseJourneyYaml([
      'id: smoke',
      'name: Smoke',
      'description: Check discovery',
      'steps:',
      '  - action: waitForTools',
      '    timeoutMs: 10000',
      '  - action: callTool',
      '    tool: search_products',
      '    input:',
      '      query: headphones',
      '    saveAs: result',
      '  - action: assertToolResult',
      '    from: result',
      '    path: /items/0/name',
      '    operator: exists',
      '  - action: end',
    ].join('\n'))
    expect(result.findings).toEqual([])
    expect(result.value?.steps).toHaveLength(4)
    expect(result.value?.description).toBe('Check discovery')
  })

  it('rejects an unknown action with JOURNEY_BLOCKED_ACTION', () => {
    const result = parseJourneyYaml([
      'id: bad',
      'name: Bad',
      'steps:',
      '  - action: evaluateArbitraryJavaScript',
      '    code: "process.exit()"',
    ].join('\n'))
    expect(result.value).toBeUndefined()
    expect(result.findings[0]?.code).toBe('WMCP-JOURNEY-002')
  })

  it('rejects an unknown field inside a step', () => {
    const result = parseJourneyYaml([
      'id: bad',
      'name: Bad',
      'steps:',
      '  - action: assertToolExists',
      '    tool: search_products',
      '    secret: hunter2',
    ].join('\n'))
    expect(result.value).toBeUndefined()
    expect(result.findings[0]?.code).toBe('WMCP-JOURNEY-001')
  })

  it('rejects an unknown assertion operator', () => {
    const result = parseJourneyYaml([
      'id: bad',
      'name: Bad',
      'steps:',
      '  - action: assertToolResult',
      '    from: result',
      '    operator: looselyLooksLike',
    ].join('\n'))
    expect(result.value).toBeUndefined()
  })
})
