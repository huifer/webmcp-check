import { describe, expect, it } from 'vitest'
import {
  redactString,
  redactValue,
  buildCustomPatterns,
  generateRunId,
  buildReport,
  renderHtmlReport,
  renderJunitXml,
  REPORT_SCHEMA_VERSION,
} from '../src/report'
import type { NormalizedTool, Finding, Capabilities, VersionChange } from '@webmcp-check/spec'
import type { DeclarativeTool } from '@webmcp-check/adapter'
import type { ExecutionDecision } from '@webmcp-check/policy'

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

function makeFinding(overrides: Partial<Finding> = {}): Finding {
  return {
    code: 'TEST_CODE',
    severity: 'info',
    tool: 'test_tool',
    message: 'Test message',
    ...overrides,
  }
}

function makeDecision(overrides: Partial<ExecutionDecision> = {}): ExecutionDecision {
  return {
    tool: 'test_tool',
    allowed: true,
    risk: 'read-only',
    reason: 'Test reason',
    requiresHumanReview: false,
    ...overrides,
  }
}

describe('redaction', () => {
  it('redacts API key patterns', () => {
    const input = 'api_key = "{{API_KEY_abc123}}"'
    const out = redactString(input)
    expect(out).toContain('[REDACTED]')
    expect(out).not.toContain('sk_test_')
  })

  it('redacts JWT tokens', () => {
    const input = 'token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0"'
    const out = redactString(input)
    expect(out).toContain('[REDACTED]')
  })

  it('redacts AWS keys', () => {
    const input = 'AKIAIOSFODNN7EXAMPLE'
    const out = redactString(input)
    expect(out).toContain('[REDACTED]')
  })

  it('redacts private keys', () => {
    const input = `-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQD...\n-----END PRIVATE KEY-----`
    const out = redactString(input)
    expect(out).toContain('[REDACTED]')
  })

  it('redacts connection strings', () => {
    const input = 'postgres://user:pass@host:5432/db'
    const out = redactString(input)
    expect(out).toContain('[REDACTED]')
  })

  it('redacts Authorization headers', () => {
    const input = 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9...'
    const out = redactString(input)
    expect(out).toContain('[REDACTED]')
  })

  it('handles custom patterns', () => {
    const patterns = buildCustomPatterns(['MY_CUSTOM_SECRET_\\w+'])
    const out = redactString('MY_CUSTOM_SECRET_abc123', patterns)
    expect(out).toContain('[REDACTED]')
  })

  it('redacts nested objects and arrays', () => {
    const input = {
      config: { api_key: '{{API_KEY_abc123}}' },
      items: ['{{TOKEN_xyz}}', 'normal_value'],
    }
    const out = redactValue(input) as { config: { api_key: string }; items: string[] }
    expect(out.config.api_key).toContain('[REDACTED]')
    expect(out.items[0]).toContain('[REDACTED]')
    expect(out.items[1]).toBe('normal_value')
  })
})

describe('generateRunId', () => {
  it('produces a sortable timestamp + random suffix', () => {
    const id = generateRunId()
    expect(id).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-z0-9]{6}$/)
  })

  it('is unique across calls', () => {
    const ids = new Set()
    for (let i = 0; i < 100; i++) ids.add(generateRunId())
    expect(ids.size).toBe(100)
  })
})

describe('buildReport', () => {
  it('creates a valid report structure', () => {
    const run = {
      id: 'test-run',
      startedAt: '2026-12-08T12:00:00Z',
      finishedAt: '2026-12-08T12:00:05Z',
      mode: 'native' as const,
      modeExplanation: 'Native mode',
      url: 'https://example.com',
      finalUrl: 'https://example.com',
      chromiumVersion: '160.0.0',
      applicableChanges: [],
      capabilities: {
        hasModelContext: true,
        hasGetTools: true,
        hasExecuteTool: true,
        hasRegisterTool: true,
        hasWaitForToolsUntil: true,
        hasToolChangeEvent: true,
        secureContext: true,
        looksLikePolyfill: false,
      },
      permissionsPolicy: { toolsAllowed: true },
    }

    const report = buildReport({
      run,
      tools: [makeTool({ name: 'search' })],
      declarativeTools: [],
      droppedToolCount: 0,
      findings: [makeFinding({ severity: 'error' })],
      decisions: [makeDecision()],
    })

    expect(report.reportSchemaVersion).toBe(REPORT_SCHEMA_VERSION)
    expect(report.run.id).toBe('test-run')
    expect(report.tools).toHaveLength(1)
    expect(report.findings).toHaveLength(1)
    expect(report.decisions).toHaveLength(1)
  })
})

describe('renderHtmlReport', () => {
  it('produces valid HTML with key sections', () => {
    const run = {
      id: 'test-run',
      startedAt: '2026-12-08T12:00:00Z',
      finishedAt: '2026-12-08T12:00:05Z',
      mode: 'native' as const,
      modeExplanation: 'Native mode',
      url: 'https://example.com',
      finalUrl: 'https://example.com',
      chromiumVersion: '160.0.0',
      applicableChanges: [{ version: '160', change: 'Platform objects', impact: '', source: '' }],
      capabilities: {
        hasModelContext: true,
        hasGetTools: true,
        hasExecuteTool: true,
        hasRegisterTool: true,
        hasWaitForToolsUntil: true,
        hasToolChangeEvent: true,
        secureContext: true,
        looksLikePolyfill: false,
      },
      permissionsPolicy: { toolsAllowed: true },
    }

    const report = buildReport({
      run,
      tools: [makeTool({ name: 'search', annotations: { readOnlyHint: true } })],
      declarativeTools: [{ name: 'decl', description: 'Decl tool', autoSubmit: false, params: [], source: 'declarative' }],
      droppedToolCount: 0,
      findings: [makeFinding({ severity: 'error', code: 'TEST_ERROR' })],
      decisions: [makeDecision({ tool: 'search', risk: 'read-only' })],
    })

    const html = renderHtmlReport(report)
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('webmcp-check Report')
    expect(html).toContain('test-run')
    expect(html).toContain('Native')
    expect(html).toContain('search')
    expect(html).toContain('decl')
    expect(html).toContain('TEST_ERROR')
    expect(html).toContain('read-only')
  })
})

describe('renderJunitXml', () => {
  it('produces valid JUnit XML', () => {
    const run = {
      id: 'test-run',
      startedAt: '2026-12-08T12:00:00Z',
      finishedAt: '2026-12-08T12:00:05Z',
      mode: 'native' as const,
      modeExplanation: 'Native mode',
      url: 'https://example.com',
      finalUrl: 'https://example.com',
      chromiumVersion: '160.0.0',
      applicableChanges: [],
      capabilities: {
        hasModelContext: true,
        hasGetTools: true,
        hasExecuteTool: true,
        hasRegisterTool: true,
        hasWaitForToolsUntil: true,
        hasToolChangeEvent: true,
        secureContext: true,
        looksLikePolyfill: false,
      },
      permissionsPolicy: { toolsAllowed: true },
    }

    const report = buildReport({
      run,
      tools: [makeTool()],
      declarativeTools: [],
      droppedToolCount: 0,
      findings: [
        makeFinding({ severity: 'error', code: 'ERROR_CODE', message: 'Something broke' }),
        makeFinding({ severity: 'warning', code: 'WARN_CODE', message: 'Be careful' }),
        makeFinding({ severity: 'info', code: 'INFO_CODE', message: 'FYI' }),
      ],
      decisions: [makeDecision()],
    })

    const xml = renderJunitXml(report)
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(xml).toContain('<testsuite name="webmcp-check"')
    expect(xml).toContain('tests="3"')
    expect(xml).toContain('failures="1"')
    expect(xml).toContain('<failure message="Something broke">')
    expect(xml).toContain('<skipped>Warning: Be careful</skipped>')
    expect(xml).toContain('<testcase classname="webmcp-check.findings" name="INFO_CODE"')
  })

  it('includes journey steps', () => {
    const run = {
      id: 'test-run',
      startedAt: '2026-12-08T12:00:00Z',
      finishedAt: '2026-12-08T12:00:05Z',
      mode: 'native' as const,
      modeExplanation: 'Native mode',
      url: 'https://example.com',
      finalUrl: 'https://example.com',
      chromiumVersion: '160.0.0',
      applicableChanges: [],
      capabilities: {
        hasModelContext: true,
        hasGetTools: true,
        hasExecuteTool: true,
        hasRegisterTool: true,
        hasWaitForToolsUntil: true,
        hasToolChangeEvent: true,
        secureContext: true,
        looksLikePolyfill: false,
      },
      permissionsPolicy: { toolsAllowed: true },
    }

    const report = buildReport({
      run,
      tools: [makeTool()],
      declarativeTools: [],
      droppedToolCount: 0,
      findings: [],
      decisions: [makeDecision()],
      journeys: [{
        name: 'smoke',
        startedAt: '2026-12-08T12:00:01Z',
        finishedAt: '2026-12-08T12:00:03Z',
        steps: [
          { tool: 'search', input: { q: 'test' }, allowed: true, risk: 'read-only', success: true, durationMs: 100 },
          { tool: 'checkout', input: { id: '1' }, allowed: false, risk: 'consequential', success: false, durationMs: 0 },
        ],
        passed: false,
      }],
    })

    const xml = renderJunitXml(report)
    expect(xml).toContain('classname="webmcp-check.journey.smoke"')
    expect(xml).toContain('name="search"')
    expect(xml).toContain('name="checkout"')
    expect(xml).toContain('<skipped>Blocked by policy')
  })
})