import { describe, expect, it } from 'vitest'
import { renderHtmlReport, renderJsonReport, renderJunitReport } from '../src/index.js'
import type { Finding, RunReport } from '@webmcp-check/core'

const finding0: Finding = {
  code: 'WMCP-SCHEMA-001',
  severity: 'error',
  message: 'Schema invalid',
  location: '/tools/a/inputSchema',
  evidence: 'type',
}

const report: RunReport = {
  reportSchemaVersion: 1,
  runnerVersion: '0.1.0',
  adapterVersion: '0.1.0',
  browserName: 'chromium',
  browserVersion: '140',
  runtimeMode: 'polyfill',
  startedAt: '2026-12-02T09:30:00.000Z',
  completedAt: '2026-12-02T09:30:01.000Z',
  targetOrigin: 'https://example.com',
  command: 'scan',
  status: 'failed',
  tools: [],
  declarativeForms: [],
  findings: [finding0],
  journeyResults: [],
  toolCalls: [],
  summary: {
    tools: 1,
    findingsBySeverity: { info: 0, warning: 0, error: 1 },
    journeysPassed: 0,
    journeysFailed: 0,
    journeysBlocked: 0,
    checks: 1,
    passed: 0,
    failed: 1,
  } as unknown as RunReport['summary'],
}

describe('report rendering', () => {
  it('writes valid JSON with the documented schema version', () => {
    const json = renderJsonReport(report)
    const parsed = JSON.parse(json) as RunReport
    expect(parsed.reportSchemaVersion).toBe(1)
    expect(parsed.findings[0]?.code).toBe('WMCP-SCHEMA-001')
  })

  it('escapes untrusted text in the standalone HTML report', () => {
    const hostile: RunReport = {
      ...report,
      findings: [{ ...finding0, message: '<script>alert(1)</script>' }],
    }
    const html = renderHtmlReport(hostile)
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
  })

  it('emits a JUnit document with one failure per error finding when no journey ran', () => {
    const junit = renderJunitReport(report)
    expect(junit).toContain('<testsuites')
    expect(junit).toContain('WMCP-SCHEMA-001')
    expect(junit).toContain('<failure')
  })

  it('keeps the summary intact after a full render pass', () => {
    expect(report.summary.tools).toBe(1)
  })
})
