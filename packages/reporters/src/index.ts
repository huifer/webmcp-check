import { FindingCode, finding, resolvePointer, type RunReport, type ToolDescriptor } from '@webmcp-check/core';

export type ReportFormat = 'json' | 'html' | 'junit';

function xmlEscape(value: string): string {
  return value
    // Strip characters that are illegal in XML 1.0 before escaping.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function htmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** RFC 8.5 FR-REP-001: machine-readable local report. */
export function renderJsonReport(report: RunReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** RFC 8.5 FR-REP-002: a self-contained offline HTML report. */
export function renderHtmlReport(report: RunReport): string {
  const statusColor = report.status === 'passed' ? '#177245' : report.status === 'warning' ? '#8a6d1a' : '#a4262c';
  const findings = report.findings.map((item) => `
      <tr>
        <td><span class="badge badge-${htmlEscape(item.severity)}">${htmlEscape(item.severity)}</span></td>
        <td><code>${htmlEscape(item.code)}</code></td>
        <td>${htmlEscape(item.message)}</td>
        <td><code>${htmlEscape(item.location)}</code></td>
        ${item.evidence ? `<td><code>${htmlEscape(item.evidence)}</code></td>` : '<td></td>'}
        ${item.fix ? `<td>${htmlEscape(item.fix)}</td>` : '<td></td>'}
      </tr>`).join('');

  const toolRows = report.tools.map((tool) => `
      <tr>
        <td><code>${htmlEscape(tool.name)}</code></td>
        <td>${htmlEscape(tool.description ?? '')}</td>
        <td>${htmlEscape(tool.source)}</td>
        <td>${htmlEscape(tool.annotations?.readOnlyHint === true ? 'readOnly' : tool.annotations?.consequentialHint === true ? 'consequential' : tool.annotations ? 'declared' : 'none')}</td>
        <td><code>${htmlEscape(tool.location)}</code></td>
      </tr>`).join('');

  const journeyBlocks = report.journeyResults.map((journey) => `
    <section>
      <h2>Journey ${htmlEscape(journey.id)} — ${htmlEscape(journey.status)} (${journey.durationMs} ms)</h2>
      <table>
        <thead><tr><th>#</th><th>Action</th><th>Status</th><th>Message</th><th>Duration</th><th>Evidence</th></tr></thead>
        <tbody>
          ${journey.steps.map((step) => `
          <tr>
            <td>${step.index + 1}</td>
            <td><code>${htmlEscape(step.action)}</code></td>
            <td><span class="badge badge-${htmlEscape(step.status === 'passed' ? 'passed' : step.status)}">${htmlEscape(step.status)}</span></td>
            <td>${htmlEscape(step.message)}</td>
            <td>${step.durationMs} ms</td>
            <td><code>${htmlEscape(step.evidence ?? '')}</code></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </section>`).join('');

  const toolCalls = report.toolCalls.length
    ? `<section><h2>Tool calls</h2><table><thead><tr><th>Tool</th><th>Status</th><th>Duration</th><th>Redacted input</th><th>Result summary</th></tr></thead><tbody>
        ${report.toolCalls.map((call) => `
        <tr>
          <td><code>${htmlEscape(call.tool)}</code></td>
          <td>${htmlEscape(call.status)}</td>
          <td>${call.durationMs} ms</td>
          <td><code>${htmlEscape(typeof call.input === 'string' ? call.input : JSON.stringify(call.input ?? {}) )}</code></td>
          <td><code>${htmlEscape(call.resultSummary ?? call.error ?? '')}</code></td>
        </tr>`).join('')}
      </tbody></table></section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>WebMCP local report</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 14px/1.6 system-ui, sans-serif; margin: 2rem auto; max-width: 1100px; padding: 0 1.25rem; }
  h1 { font-size: 1.5rem; } h2 { font-size: 1.15rem; margin-top: 2rem; }
  table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
  th, td { text-align: left; padding: .5rem .6rem; border-bottom: 1px solid color-mix(in srgb, currentColor 15%, transparent); vertical-align: top; }
  th { font-size: .7rem; text-transform: uppercase; letter-spacing: .08em; opacity: .7; }
  code { font-family: ui-monospace, monospace; font-size: .8rem; overflow-wrap: anywhere; }
  .badge { display: inline-block; padding: .1rem .45rem; border-radius: .3rem; font-size: .7rem; font-weight: 600; }
  .badge-error, .badge-failed { background: #fde7e9; color: #a4262c; }
  .badge-warning, .badge-blocked_by_policy, .badge-skipped { background: #fff4ce; color: #8a6d1a; }
  .badge-info, .badge-errored { background: #e8f0fe; color: #1a5fb4; }
  .badge-passed { background: #e6f4ea; color: #177245; }
  .meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: .5rem 1.5rem; }
  footer { margin-top: 2.5rem; font-size: .75rem; opacity: .7; }
  @media (prefers-color-scheme: dark) {
    .badge-error, .badge-failed { background: #3b1216; color: #ff9a9d; }
    .badge-warning, .badge-blocked_by_policy, .badge-skipped { background: #3a2f0a; color: #ffd66e; }
    .badge-info, .badge-errored { background: #12294d; color: #9ec1ff; }
    .badge-passed { background: #0f2f1c; color: #7fd8a2; }
  }
</style>
</head>
<body>
<h1>WebMCP local report</h1>
<p>Status: <span class="badge badge-${htmlEscape(report.status)}">${htmlEscape(report.status)}</span></p>
<div class="meta">
  <div>Target: <code>${htmlEscape(report.targetOrigin || '—')}</code></div>
  <div>Command: <code>${htmlEscape(report.command)}</code></div>
  <div>Runtime mode: <code>${htmlEscape(report.runtimeMode)}</code></div>
  <div>Browser: <code>${htmlEscape(report.browserName)} ${htmlEscape(report.browserVersion)}</code></div>
  <div>Runner: <code>${htmlEscape(report.runnerVersion)}</code></div>
  <div>Adapter: <code>${htmlEscape(report.adapterVersion)}</code></div>
  <div>Started: <code>${htmlEscape(report.startedAt)}</code></div>
  <div>Completed: <code>${htmlEscape(report.completedAt)}</code></div>
</div>
<section><h2>Tools (${report.tools.length})</h2>
  <table><thead><tr><th>Name</th><th>Description</th><th>Source</th><th>Annotations</th><th>Location</th></tr></thead><tbody>${toolRows || '<tr><td colspan="5">No tools discovered.</td></tr>'}</tbody></table>
</section>
<section><h2>Findings (${report.findings.length})</h2>
  <table><thead><tr><th>Severity</th><th>Code</th><th>Message</th><th>Location</th><th>Evidence</th><th>Suggested fix</th></tr></thead><tbody>${findings || '<tr><td colspan="6">No findings.</td></tr>'}</tbody></table>
</section>
${journeyBlocks}
${toolCalls}
<footer>This report was generated locally by the WebMCP CLI and was not uploaded anywhere. Secrets matching common patterns were redacted before the file was written.</footer>
</body>
</html>
`;
}

/** RFC 8.5 FR-REP-003: JUnit XML for CI test reporting. */
export function renderJunitReport(report: RunReport): string {
  const cases: Array<{ name: string; failed: boolean; message?: string; evidence?: string }> = [];

  for (const journey of report.journeyResults) {
    for (const step of journey.steps) {
      cases.push({
        name: `${journey.id} · step ${step.index + 1} · ${step.action}`,
        failed: step.status === 'failed' || step.status === 'errored',
        ...(step.status === 'failed' || step.status === 'errored' ? { message: step.message } : {}),
        ...(step.evidence ? { evidence: step.evidence } : {}),
      });
      if (step.status === 'blocked_by_policy') {
        cases.push({ name: `${journey.id} · step ${step.index + 1} · policy`, failed: true, message: step.message });
      }
    }
  }

  if (cases.length === 0) {
    for (const item of report.findings) {
      if (item.severity !== 'error') continue;
      cases.push({ name: `${item.code} ${item.location}`, failed: true, message: item.message, ...(item.evidence === undefined ? {} : { evidence: item.evidence }) });
    }
    if (cases.length === 0) cases.push({ name: report.command, failed: report.status === 'failed' });
  }

  const failures = cases.filter((item) => item.failed).length;
  const testcases = cases.map((item) =>
    item.failed
      ? `    <testcase classname="webmcp-check" name="${xmlEscape(item.name)}"><failure message="${xmlEscape(item.message ?? 'failed')}">${xmlEscape(item.evidence ?? '')}</failure></testcase>`
      : `    <testcase classname="webmcp-check" name="${xmlEscape(item.name)}"/>`,
  ).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites tests="${cases.length}" failures="${failures}" errors="0" name="webmcp-check">
  <testsuite name="webmcp-check.${xmlEscape(report.command)}" tests="${cases.length}" failures="${failures}" errors="0">
${testcases}
  </testsuite>
</testsuites>
`;
}

export function renderReport(report: RunReport, format: ReportFormat): string {
  switch (format) {
    case 'json': return renderJsonReport(report);
    case 'html': return renderHtmlReport(report);
    case 'junit': return renderJunitReport(report);
  }
}

export interface ToolDiff {
  added: ToolDescriptor[];
  removed: ToolDescriptor[];
  changed: Array<{ name: string; before: string; after: string }>;
}

/** RFC 8.5 FR-REP-007: compare two local reports without re-running the site. */
export function diffReports(baseline: RunReport, current: RunReport): ToolDiff {
  const key = (tool: ToolDescriptor): string => `${tool.name}@${tool.origin ?? ''}`;
  const before = new Map(baseline.tools.map((tool) => [key(tool), tool]));
  const after = new Map(current.tools.map((tool) => [key(tool), tool]));

  const added = [...after.values()].filter((tool) => !before.has(key(tool)));
  const removed = [...before.values()].filter((tool) => !after.has(key(tool)));
  const changed = [...after.values()].flatMap((tool) => {
    const previous = before.get(key(tool));
    if (!previous) return [];
    const beforeJson = JSON.stringify(previous.inputSchema ?? null);
    const afterJson = JSON.stringify(tool.inputSchema ?? null);
    return beforeJson === afterJson
      ? []
      : [{ name: tool.name, before: beforeJson.slice(0, 400), after: afterJson.slice(0, 400) }];
  });

  return { added, removed, changed };
}

export interface BaselineDiffFindingInput {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
  location: string;
  evidence?: string;
}

export function baselineDiffFindings(diff: ToolDiff): BaselineDiffFindingInput[] {
  const findings: BaselineDiffFindingInput[] = [];
  for (const tool of diff.added) {
    findings.push(finding(FindingCode.BASELINE_DIFF, 'info', `Tool "${tool.name}" was added since the baseline.`, `/tools/${tool.name}`));
  }
  for (const tool of diff.removed) {
    findings.push(finding(FindingCode.BASELINE_DIFF, 'error', `Tool "${tool.name}" was removed since the baseline.`, `/tools/${tool.name}`));
  }
  for (const change of diff.changed) {
    findings.push(finding(FindingCode.BASELINE_DIFF, 'error', `Tool "${change.name}" changed its input schema since the baseline.`, `/tools/${change.name}/inputSchema`, change.after));
  }
  return findings;
}

export { resolvePointer };
