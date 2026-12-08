/**
 * Report generation and redaction.
 *
 * Produces the five run artifacts from ADR-005:
 * - report.json (machine-readable, schema-versioned)
 * - report.html (standalone, no JS, human-readable)
 * - junit.xml (CI-friendly)
 * - tool-snapshot.json (raw surface for diffing)
 * - findings.json (just findings for PR annotations)
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  NormalizedTool,
  Finding,
  Capabilities,
  RuntimeMode,
  VersionChange,
} from '@webmcp-check/spec';
import type { DeclarativeTool } from '@webmcp-check/adapter';
import type { ExecutionDecision } from '@webmcp-check/policy';

// --- Schema version ---------------------------------------------------------

export const REPORT_SCHEMA_VERSION = 1;

// --- Types ------------------------------------------------------------------

export interface RunMetadata {
  id: string;
  startedAt: string;
  finishedAt: string;
  mode: RuntimeMode;
  modeExplanation: string;
  url: string;
  finalUrl: string;
  chromiumVersion: string | null;
  applicableChanges: VersionChange[];
  capabilities: Capabilities;
  permissionsPolicy: { toolsAllowed: boolean };
}

export interface JourneyResult {
  name: string;
  startedAt: string;
  finishedAt: string;
  steps: Array<{
    tool: string;
    input: Record<string, unknown>;
    allowed: boolean;
    risk: string;
    success: boolean;
    error?: string;
    durationMs: number;
  }>;
  passed: boolean;
}

export interface Report {
  reportSchemaVersion: typeof REPORT_SCHEMA_VERSION;
  run: RunMetadata;
  tools: NormalizedTool[];
  declarativeTools: DeclarativeTool[];
  droppedToolCount: number;
  findings: Finding[];
  decisions: ExecutionDecision[];
  journeys?: JourneyResult[];
}

// --- Redaction --------------------------------------------------------------

/** Built-in secret patterns (compiled once). */
const SECRET_PATTERNS: RegExp[] = [
  // API keys (common prefixes)
  /[aA][pP][iI][-_]?[kK][eE][yY]\s*[:=]\s*["']?[a-zA-Z0-9_-]{20,}/g,
  /[sS][eE][cC][rR][eE][tT]\s*[:=]\s*["']?[a-zA-Z0-9_-]{20,}/g,
  /[tT][oO][kK][eE][nN]\s*[:=]\s*["']?[a-zA-Z0-9_-]{20,}/g,
  // AWS
  /AKIA[0-9A-Z]{16}/g,
  // JWT
  /eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g,
  // Private keys
  /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g,
  // Connection strings
  /(?:postgres|mysql|mongodb|redis):\/\/[^'"\s]+/g,
  // Authorization headers
  /[aA]uthorization\s*[:=]\s*["']?Bearer\s+[a-zA-Z0-9_\-.]+/g,
  // Generic key=value patterns with long values
  /(?:key|secret|password|pwd)\s*[:=]\s*["']?[a-zA-Z0-9_-]{32,}/g,
  // Brace-wrapped secrets like {{SECRET_xxx}}
  /\{\{(?:api[_-]?key|secret|token|password|pwd)(?:_\w+)?\}\}/gi,
];

/** Redact secrets in a string. */
export function redactString(input: string, customPatterns: RegExp[] = []): string {
  let out = input;
  for (const pattern of [...SECRET_PATTERNS, ...customPatterns]) {
    out = out.replace(pattern, match => {
      // Keep the key name if present, redact the value
      const eq = match.indexOf('=');
      const colon = match.indexOf(':');
      const sep = eq > -1 && (colon === -1 || eq < colon) ? '=' : ':';
      const idx = match.indexOf(sep);
      if (idx > -1) {
        return match.slice(0, idx + 1) + ' [REDACTED]';
      }
      return '[REDACTED]';
    });
  }
  return out;
}

/** Redact an entire JSON-serializable value. */
export function redactValue(value: unknown, customPatterns: RegExp[] = []): unknown {
  if (typeof value === 'string') return redactString(value, customPatterns);
  if (Array.isArray(value)) return value.map(v => redactValue(v, customPatterns));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(v, customPatterns);
    }
    return out;
  }
  return value;
}

/** Build custom patterns from user config. */
export function buildCustomPatterns(redactConfig: string[] = []): RegExp[] {
  return redactConfig.map(pattern => {
    try {
      return new RegExp(pattern, 'g');
    } catch {
      // Fallback: literal string match
      return new RegExp(pattern.replace(/[.*+?^${}()|[..]/g, '.$&'), 'g');
    }
  });
}

// --- Report builders --------------------------------------------------------

/** Generate a run ID: timestamp + random suffix. */
export function generateRunId(): string {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const rand = Math.random().toString(36).slice(2, 8);
  return `${ts}-${rand}`;
}

/** Build the full Report object. */
export function buildReport(input: {
  run: RunMetadata;
  tools: NormalizedTool[];
  declarativeTools: DeclarativeTool[];
  droppedToolCount: number;
  findings: Finding[];
  decisions: ExecutionDecision[];
  journeys?: JourneyResult[];
}): Report {
  return {
    reportSchemaVersion: REPORT_SCHEMA_VERSION,
    run: input.run,
    tools: input.tools,
    declarativeTools: input.declarativeTools,
    droppedToolCount: input.droppedToolCount,
    findings: input.findings,
    decisions: input.decisions,
    journeys: input.journeys,
  };
}

/** Write all run artifacts to a directory. */
export async function writeRunArtifacts(
  report: Report,
  runDir: string,
  redactConfig: string[] = []
): Promise<{
  reportPath: string;
  htmlPath: string;
  junitPath: string;
  snapshotPath: string;
  findingsPath: string;
}> {
  const customPatterns = buildCustomPatterns(redactConfig);
  const runId = report.run.id;
  const base = path.join(runDir, runId);
  await fs.promises.mkdir(base, { recursive: true });

  // 1. report.json (redacted)
  const redactedReport = redactValue(report, customPatterns) as Report;
  const reportPath = path.join(base, 'report.json');
  await fs.promises.writeFile(reportPath, JSON.stringify(redactedReport, null, 2), 'utf8');

  // 2. tool-snapshot.json (redacted, raw surface for diffing)
  const snapshotPath = path.join(base, 'tool-snapshot.json');
  await fs.promises.writeFile(
    snapshotPath,
    JSON.stringify(
      redactValue(
        { tools: report.tools, declarativeTools: report.declarativeTools },
        customPatterns
      ),
      null,
      2
    ),
    'utf8'
  );

  // 3. findings.json (redacted, just findings for PR annotations)
  const findingsPath = path.join(base, 'findings.json');
  await fs.promises.writeFile(
    findingsPath,
    JSON.stringify(redactValue(report.findings, customPatterns), null, 2),
    'utf8'
  );

  // 4. report.html (standalone, no JS)
  const htmlPath = path.join(base, 'report.html');
  await fs.promises.writeFile(htmlPath, renderHtmlReport(redactedReport), 'utf8');

  // 5. junit.xml (CI-friendly)
  const junitPath = path.join(base, 'junit.xml');
  await fs.promises.writeFile(junitPath, renderJunitXml(redactedReport), 'utf8');

  return { reportPath, htmlPath, junitPath, snapshotPath, findingsPath };
}

// --- HTML report ------------------------------------------------------------

export function renderHtmlReport(report: Report): string {
  const { run, tools, findings, decisions, journeys } = report;
  const errorCount = findings.filter(f => f.severity === 'error').length;
  const warningCount = findings.filter(f => f.severity === 'warning').length;
  const infoCount = findings.filter(f => f.severity === 'info').length;

  const modeBadge = {
    native: '<span class="badge native">Native ✅</span>',
    polyfill: '<span class="badge polyfill">Polyfill ⚠️</span>',
    'source-only': '<span class="badge source">Source-only 📄</span>',
    unsupported: '<span class="badge unsupported">Unsupported ❌</span>',
  }[run.mode];

  const riskBadge = (risk: string) => {
    const colors: Record<string, string> = {
      consequential: '#dc2626',
      mislabeled: '#dc2626',
      mutating: '#f59e0b',
      'read-only': '#16a34a',
      'untrusted-output': '#f59e0b',
      'debug-only': '#6b7280',
    };
    return `<span class="risk" style="background:${colors[risk] || '#6b7280'}">${risk}</span>`;
  };

  const severityBadge = (sev: string) => {
    const colors = { error: '#dc2626', warning: '#f59e0b', info: '#3b82f6' };
    return `<span class="sev" style="background:${colors[sev as keyof typeof colors] || '#6b7280'}">${sev}</span>`;
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>webmcp-check Report — ${run.id}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; line-height: 1.6; max-width: 1000px; margin: 0 auto; padding: 2rem; color: #1f2937; }
    h1, h2, h3 { color: #111827; }
    .badge { display: inline-block; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.875rem; font-weight: 600; color: white; }
    .native { background: #16a34a; } .polyfill { background: #f59e0b; } .source { background: #3b82f6; } .unsupported { background: #6b7280; }
    .risk, .sev { display: inline-block; padding: 0.125rem 0.5rem; border-radius: 4px; font-size: 0.75rem; font-weight: 600; color: white; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; margin: 1rem 0; font-size: 0.875rem; }
    th, td { padding: 0.5rem; border: 1px solid #e5e7eb; text-align: left; }
    th { background: #f9fafb; font-weight: 600; }
    tr:nth-child(even) { background: #f9fafb; }
    .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 0.8rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin: 1rem 0; }
    .card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 1rem; }
    .card h3 { margin-top: 0; font-size: 1rem; }
    .findings-table td { vertical-align: top; }
    .journey-step { padding: 0.5rem; margin: 0.25rem 0; border-radius: 4px; }
    .journey-step.pass { background: #dcfce7; border-left: 4px solid #16a34a; }
    .journey-step.fail { background: #fee2e2; border-left: 4px solid #dc2626; }
    .journey-step.blocked { background: #fef3c7; border-left: 4px solid #f59e0b; }
    pre { background: #1e1e1e; color: #d4d4d4; padding: 1rem; border-radius: 8px; overflow: auto; }
    code { background: #f3f4f6; padding: 0.125rem 0.375rem; border-radius: 4px; font-size: 0.875em; }
    .summary { display: flex; gap: 1rem; flex-wrap: wrap; margin: 1rem 0; }
    .summary-item { background: #f3f4f6; padding: 0.5rem 1rem; border-radius: 9999px; font-weight: 600; }
  </style>
</head>
<body>
  <h1>webmcp-check Report</h1>
  <p class="mono">Run: ${run.id} · Mode: ${modeBadge} · URL: <a href="${run.finalUrl}" target="_blank" rel="noopener">${run.url}</a></p>

  <div class="summary">
    <div class="summary-item">Tools: ${tools.length}</div>
    <div class="summary-item">Declarative: ${report.declarativeTools.length}</div>
    <div class="summary-item">Dropped: ${report.droppedToolCount}</div>
    <div class="summary-item">Errors: ${errorCount}</div>
    <div class="summary-item">Warnings: ${warningCount}</div>
    <div class="summary-item">Info: ${infoCount}</div>
  </div>

  <h2>Run Metadata</h2>
  <div class="grid">
    <div class="card"><h3>Started</h3><p class="mono">${run.startedAt}</p></div>
    <div class="card"><h3>Finished</h3><p class="mono">${run.finishedAt}</p></div>
    <div class="card"><h3>Chromium</h3><p class="mono">${run.chromiumVersion || 'unknown'}</p></div>
    <div class="card"><h3>Secure Context</h3><p>${run.capabilities.secureContext ? '✅ Yes' : '❌ No'}</p></div>
    <div class="card"><h3>Permissions-Policy</h3><p>${run.permissionsPolicy.toolsAllowed ? '✅ tools allowed' : '❌ tools blocked'}</p></div>
  </div>

  <h2>Mode Explanation</h2>
  <p>${run.modeExplanation}</p>

  ${
    run.applicableChanges.length > 0
      ? `
  <h2>Applicable Chrome Version Changes</h2>
  <table>
    <thead><tr><th>Version</th><th>Change</th></tr></thead>
    <tbody>
      ${run.applicableChanges.map(c => `<tr><td class="mono">${c.version}</td><td>${c.change}</td></tr>`).join('')}
    </tbody>
  </table>
  `
      : ''
  }

  <h2>Discovered Tools (${tools.length})</h2>
  ${
    tools.length === 0
      ? '<p><em>No tools discovered.</em></p>'
      : `
  <table>
    <thead><tr><th>Name</th><th>Title</th><th>Description</th><th>Input Schema</th><th>Output Schema</th><th>Annotations</th><th>Risk</th><th>Decision</th></tr></thead>
    <tbody>
      ${tools
        .map(t => {
          const d = decisions.find(x => x.tool === t.name);
          const ann = t.annotations;
          const annStr = ann
            ? Object.entries(ann)
                .filter(([, v]) => v)
                .map(([k]) => k)
                .join(', ') || 'none'
            : 'none (all false)';
          return `<tr>
          <td class="mono">${t.name}</td>
          <td>${t.title || '—'}</td>
          <td>${t.description.slice(0, 100)}${t.description.length > 100 ? '…' : ''}</td>
          <td>${t.inputSchema ? '✅' : '❌'}</td>
          <td>${t.outputSchema ? '✅' : '❌'}</td>
          <td class="mono">${annStr}</td>
          <td>${d ? riskBadge(d.risk) : '—'}</td>
          <td>${d ? (d.allowed ? '✅ Allowed' : d.requiresHumanReview ? '👤 Human review' : '🚫 Blocked') : '—'}</td>
        </tr>`;
        })
        .join('')}
    </tbody>
  </table>
  `
  }

  ${
    report.declarativeTools.length > 0
      ? `
  <h2>Declarative Tools (${report.declarativeTools.length})</h2>
  <table>
    <thead><tr><th>Name</th><th>Description</th><th>Auto-submit</th><th>Parameters</th></tr></thead>
    <tbody>
      ${report.declarativeTools
        .map(
          t => `<tr>
        <td class="mono">${t.name}</td>
        <td>${t.description}</td>
        <td>${t.autoSubmit ? '✅' : '❌'}</td>
        <td>${t.params.map((p: { name: string; type: string }) => `<code>${p.name}</code> (${p.type})`).join(', ') || 'none'}</td>
      </tr>`
        )
        .join('')}
    </tbody>
  </table>
  `
      : ''
  }

  <h2>Findings (${findings.length})</h2>
  ${
    findings.length === 0
      ? '<p><em>No findings.</em></p>'
      : `
  <table class="findings-table">
    <thead><tr><th>Code</th><th>Severity</th><th>Tool</th><th>Message</th><th>Suggestion</th></tr></thead>
    <tbody>
      ${findings
        .map(
          f => `<tr>
        <td class="mono">${f.code}</td>
        <td>${severityBadge(f.severity)}</td>
        <td>${f.tool ? `<code>${f.tool}</code>` : '—'}</td>
        <td>${f.message}</td>
        <td>${f.suggestion || '—'}</td>
      </tr>`
        )
        .join('')}
    </tbody>
  </table>
  `
  }

  ${
    journeys && journeys.length > 0
      ? `
  <h2>Journey Results</h2>
  ${journeys
    .map(
      j => `
    <h3>${j.name} ${j.passed ? '✅ Passed' : '❌ Failed'}</h3>
    <p class="mono">${j.startedAt} → ${j.finishedAt}</p>
    ${j.steps
      .map(
        s => `
      <div class="journey-step ${s.success ? 'pass' : s.allowed ? 'fail' : 'blocked'}">
        <strong>${s.tool}</strong> — ${s.allowed ? (s.success ? '✅ Success' : '❌ Failed') : '🚫 Blocked'}
        ${s.error ? `<br><span class="mono">${s.error}</span>` : ''}
        <br><small>Input: ${JSON.stringify(s.input)} · Risk: ${s.risk} · ${s.durationMs}ms</small>
      </div>
    `
      )
      .join('')}
  `
    )
    .join('')}
  `
      : ''
  }

  <hr style="margin: 3rem 0;">
  <p class="mono" style="color: #9ca3af; font-size: 0.875rem;">
    Generated by webmcp-check · Schema v${report.reportSchemaVersion} · ${new Date().toISOString()}
  </p>
</body>
</html>`;
}

// --- JUnit XML --------------------------------------------------------------

export function renderJunitXml(report: Report): string {
  const { run, findings, decisions, journeys } = report;
  const testCases: string[] = [];

  // Each error finding → failed test case
  for (const f of findings) {
    if (f.severity === 'error') {
      testCases.push(`    <testcase classname="webmcp-check.findings" name="${escapeXml(f.code)}" tool="${escapeXml(f.tool || '')}">
      <failure message="${escapeXml(f.message)}">${escapeXml(f.rationale || '')}.Suggestion: ${escapeXml(f.suggestion || '')}</failure>
    </testcase>`);
    } else if (f.severity === 'warning') {
      testCases.push(`    <testcase classname="webmcp-check.findings" name="${escapeXml(f.code)}" tool="${escapeXml(f.tool || '')}">
      <skipped>Warning: ${escapeXml(f.message)}</skipped>
    </testcase>`);
    } else {
      testCases.push(
        `    <testcase classname="webmcp-check.findings" name="${escapeXml(f.code)}" tool="${escapeXml(f.tool || '')}" />`
      );
    }
  }

  // Each journey step
  if (journeys) {
    for (const j of journeys) {
      for (const s of j.steps) {
        if (s.allowed) {
          if (s.success) {
            testCases.push(
              `    <testcase classname="webmcp-check.journey.${escapeXml(j.name)}" name="${escapeXml(s.tool)}" time="${(s.durationMs / 1000).toFixed(3)}" />`
            );
          } else {
            testCases.push(`    <testcase classname="webmcp-check.journey.${escapeXml(j.name)}" name="${escapeXml(s.tool)}" time="${(s.durationMs / 1000).toFixed(3)}">
      <failure message="${escapeXml(s.error || 'Step failed')}">${escapeXml(JSON.stringify(s.input))}</failure>
    </testcase>`);
          }
        } else {
          testCases.push(`    <testcase classname="webmcp-check.journey.${escapeXml(j.name)}" name="${escapeXml(s.tool)}">
      <skipped>Blocked by policy (risk: ${escapeXml(s.risk)})</skipped>
    </testcase>`);
        }
      }
    }
  }

  const total = testCases.length;
  const failures = findings.filter(f => f.severity === 'error').length;
  const skipped =
    findings.filter(f => f.severity === 'warning').length +
    (journeys?.flatMap(j => j.steps).filter(s => !s.allowed).length ?? 0);

  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="webmcp-check" tests="${total}" failures="${failures}" skipped="${skipped}" timestamp="${run.startedAt}" hostname="local">
${testCases.join('.')}
</testsuite>`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
