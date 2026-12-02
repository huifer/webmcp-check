import {
  FindingCode,
  compareFindings,
  evaluateAssertion,
  finding,
  resolvePointer,
  type BrowserInfo,
  type DiscoveryResult,
  type Finding,
  type Journey,
  type JourneyResult,
  type JourneyStep,
  type RunReport,
  type RuntimeMode,
  type StepResult,
  type ToolCallRecord,
  type ToolDescriptor,
} from '@webmcp-check/core';
import { ADAPTER_VERSION, REPORT_SCHEMA_VERSION, RUNNER_VERSION } from '@webmcp-check/core';
import { decideExecution, redactValue } from '@webmcp-check/security-policy';
import type { RedactionOptions } from '@webmcp-check/security-policy';
import { discover, executeTool } from '@webmcp-check/browser-adapter';
import type { AdapterOptions } from '@webmcp-check/browser-adapter';

export interface RunnerOptions extends AdapterOptions {
  /** RFC 8.3 FR-EXEC-007: production origins never allow an execution override. */
  allowConsequential?: boolean;
  allowUnknownMutationRisk?: boolean;
  captureScreenshots?: boolean;
  redactKeys?: string[];
}

export interface ScanOutcome {
  report: RunReport;
  discovery: DiscoveryResult;
}

function summarizeResult(result: unknown, limit = 800): string {
  if (result === undefined) return 'undefined';
  let text: string;
  try {
    text = typeof result === 'string' ? result : JSON.stringify(result);
  } catch {
    text = String(result);
  }
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function countFindings(findings: Finding[]): RunReport['summary']['findingsBySeverity'] {
  return {
    info: findings.filter((item) => item.severity === 'info').length,
    warning: findings.filter((item) => item.severity === 'warning').length,
    error: findings.filter((item) => item.severity === 'error').length,
  };
}

/** RFC 8.2 FR-VAL-001 to FR-VAL-007: contract validation produces stable findings. */
export function validateToolContract(tool: ToolDescriptor): Finding[] {
  const findings: Finding[] = [];

  if (!tool.name) {
    findings.push(finding(FindingCode.TOOL_NAME_MISSING, 'error', 'A tool was discovered without a name.', tool.location));
    return findings;
  }
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(tool.name)) {
    findings.push(finding(
      FindingCode.TOOL_NAME_INVALID,
      'error',
      `Tool name "${tool.name}" contains characters outside the recommended A-Z a-z 0-9 . _ : - set.`,
      `${tool.location}/name`,
      tool.name,
      'Use a stable, descriptive identifier without spaces or punctuation that agents cannot quote reliably.',
    ));
  }
  if (/^(todo|tbd|test|tool|placeholder|xxx|changeme|your[-_]?tool)/i.test(tool.name)) {
    findings.push(finding(
      FindingCode.TOOL_NAME_PLACEHOLDER,
      'warning',
      `Tool name "${tool.name}" looks like a placeholder rather than a shipped identifier.`,
      `${tool.location}/name`,
      tool.name,
      'Rename the tool so an agent can rely on the name as a stable contract.',
    ));
  }

  const description = tool.description?.trim() ?? '';
  if (!description) {
    findings.push(finding(
      FindingCode.TOOL_DESCRIPTION_MISSING,
      'warning',
      `Tool "${tool.name}" has no description. Agents cannot select a tool they cannot understand.`,
      `${tool.location}/description`,
      tool.name,
      'Describe what the tool does and when an agent should call it.',
    ));
  } else if (description.length < 15) {
    findings.push(finding(
      FindingCode.TOOL_DESCRIPTION_WEAK,
      'warning',
      `Tool "${tool.name}" has a very short description. This is a review suggestion, not a protocol error.`,
      `${tool.location}/description`,
      description,
      'Describe the behavior, the inputs, and the result shape so an agent can choose the tool reliably.',
    ));
  }

  if (tool.source === 'model-context' && !tool.origin) {
    findings.push(finding(
      FindingCode.TOOL_ORIGIN_MISSING,
      'info',
      `Tool "${tool.name}" does not report the origin that owns it, so cross-frame ownership cannot be verified.`,
      `${tool.location}/origin`,
      tool.name,
    ));
  }

  return findings;
}

/** RFC 8.2 FR-VAL-003 / FR-VAL-004: schema validation and parameter descriptions. */
export function validateToolSchemas(tools: ToolDescriptor[]): Finding[] {
  const findings: Finding[] = [];
  for (const tool of tools) {
    const schema = tool.inputSchema;
    if (schema === undefined) {
      findings.push(finding(
        FindingCode.SCHEMA_INVALID,
        'warning',
        `Tool "${tool.name}" does not declare an input schema. Agents will have to guess the arguments.`,
        `${tool.location}/inputSchema`,
        tool.name,
        'Declare a JSON Schema for the tool input, even when the tool takes no arguments.',
      ));
      continue;
    }
    if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
      findings.push(finding(
        FindingCode.SCHEMA_INVALID,
        'error',
        `Tool "${tool.name}" declares an input schema that is not a JSON Schema object.`,
        `${tool.location}/inputSchema`,
      ));
      continue;
    }
    const properties = (schema as { properties?: Record<string, { description?: unknown }> }).properties;
    if (properties && typeof properties === 'object') {
      for (const [name, property] of Object.entries(properties)) {
        if (!property || typeof property !== 'object') continue;
        const description = (property as { description?: unknown }).description;
        if (typeof description !== 'string' || description.trim() === '') {
          findings.push(finding(
            FindingCode.SCHEMA_PARAM_DESCRIPTION_MISSING,
            'warning',
            `Parameter "${name}" of tool "${tool.name}" has no description.`,
            `${tool.location}/inputSchema/properties/${name}`,
            name,
            'Document the parameter so an agent can provide a valid value.',
          ));
        }
      }
    }
  }
  return findings;
}

/** RFC 8.1 FR-DISC-002 / 8.5 FR-REP-001: run a discovery-only scan. */
export async function scan(url: string, options: RunnerOptions = {}): Promise<ScanOutcome> {
  const startedAt = new Date().toISOString();
  const discovery = await discover(url, options);
  const findings = [...discovery.findings];

  for (const tool of discovery.tools) findings.push(...validateToolContract(tool));
  findings.push(...validateToolSchemas(discovery.tools));

  if (options.requiredMode === 'native-required' && discovery.mode !== 'native') {
    findings.push(finding(
      FindingCode.MODE_UNSUPPORTED,
      'error',
      `The run requires the native WebMCP implementation, but the page was observed in "${discovery.mode}" mode.`,
      'runtime.mode',
      discovery.mode,
      'Retest in a browser that ships the native API, or relax runtime.mode for a polyfill run.',
    ));
  }

  const status = findings.some((item) => item.severity === 'error')
    ? 'failed'
    : findings.some((item) => item.severity === 'warning')
      ? 'warning'
      : 'passed';

  const report: RunReport = {
    reportSchemaVersion: REPORT_SCHEMA_VERSION,
    runnerVersion: RUNNER_VERSION,
    adapterVersion: ADAPTER_VERSION,
    browserName: discovery.browser.name,
    browserVersion: discovery.browser.version,
    runtimeMode: discovery.mode,
    startedAt,
    completedAt: new Date().toISOString(),
    targetOrigin: discovery.target.origin,
    command: 'scan',
    target: discovery.target,
    browser: discovery.browser,
    status,
    tools: discovery.tools,
    declarativeForms: discovery.declarativeForms,
    findings: findings.sort(compareFindings),
    journeyResults: [],
    toolCalls: [],
    summary: {
      tools: discovery.tools.length,
      findingsBySeverity: countFindings(findings),
      journeysPassed: 0,
      journeysFailed: 0,
      journeysBlocked: 0,
      checks: discovery.tools.length,
      checksPassed: discovery.tools.filter((tool) => !validateToolContract(tool).some((item) => item.severity === 'error')).length,
      checksFailed: discovery.tools.filter((tool) => validateToolContract(tool).some((item) => item.severity === 'error')).length,
    },
    rawMetadata: { capabilities: discovery.capabilities },
  };

  return { report, discovery };
}

interface StepContext {
  page: import('playwright').Page;
  tools: ToolDescriptor[];
  variables: Map<string, unknown>;
  toolCalls: ToolCallRecord[];
  findings: Finding[];
  redaction: RedactionOptions;
  captureScreenshots: boolean;
  artifactsDir?: string;
}

/**
 * Execute one Journey step. Only `callTool` can invoke a page tool, and only after
 * the execution policy approves it (RFC 8.3).
 */
async function runStep(step: JourneyStep, index: number, context: StepContext): Promise<StepResult> {
  const started = Date.now();
  const location = `journey/steps/${index}`;
  const finish = (status: StepResult['status'], message: string, evidence?: string): StepResult => ({
    index,
    action: step.action,
    status,
    message,
    location,
    durationMs: Date.now() - started,
    ...(evidence === undefined ? {} : { evidence }),
  });

  switch (step.action) {
    case 'goto': {
      try {
        await context.page.goto(step.url, { waitUntil: 'domcontentloaded', timeout: step.timeoutMs ?? 20_000 });
        return finish('passed', `Navigated to ${step.url}`, context.page.url());
      } catch (error) {
        return finish('errored', `Navigation failed: ${error instanceof Error ? error.message.slice(0, 500) : 'unknown error'}`);
      }
    }
    case 'waitForTools': {
      const deadline = Date.now() + (step.timeoutMs ?? 10_000);
      const minimum = step.minCount ?? 1;
      // RFC 8.1 FR-DISC-008: a bounded wait, never an infinite one.
      while (Date.now() < deadline) {
        const count = await context.page.evaluate(async () => {
          type NativeContext = { getTools?: () => Promise<unknown[]> };
          const modelContext = (document as Document & { modelContext?: NativeContext }).modelContext;
          if (!modelContext || typeof modelContext.getTools !== 'function') return 0;
          try {
            const tools = await modelContext.getTools();
            return Array.isArray(tools) ? tools.length : 0;
          } catch {
            return 0;
          }
        });
        if (count >= minimum) return finish('passed', `${count} tool(s) registered`, String(count));
        await context.page.waitForTimeout(200);
      }
      return finish('failed', `Fewer than ${minimum} tool(s) registered before the timeout elapsed.`);
    }
    case 'assertToolExists': {
      const match = context.tools.find((tool) => tool.name === step.tool);
      return match
        ? finish('passed', `Tool "${step.tool}" was discovered.`, match.location)
        : finish('failed', `Tool "${step.tool}" was not discovered.`);
    }
    case 'callTool': {
      const tool = context.tools.find((candidate) => candidate.name === step.tool);
      if (!tool) {
        return finish('failed', `Tool "${step.tool}" was not discovered, so it cannot be called.`);
      }
      const decision = decideExecution(tool, {
        allowConsequential: options_allowConsequential(context),
        allowUnknownMutationRisk: options_allowUnknownMutationRisk(context),
      });
      if (!decision.allowed) {
        // RFC 8.4 FR-JRN-007: a blocked step is reported as blocked_by_policy.
        context.findings.push(finding(decision.code, 'error', decision.message, `${location}/tool/${step.tool}`, undefined, decision.fix));
        context.toolCalls.push({ tool: tool.name, durationMs: 0, status: 'blocked_by_policy', error: decision.message });
        return finish('blocked_by_policy', decision.message);
      }

      const startedCall = Date.now();
      const outcome = await executeTool(context.page, tool.name, step.input, step.timeoutMs ?? 15_000);
      const durationMs = Date.now() - startedCall;
      if (!outcome.ok) {
        context.findings.push(finding(FindingCode.EXEC_FAILED, 'error', `Tool "${tool.name}" failed: ${outcome.error}`, `${location}/tool/${tool.name}`, outcome.error));
        context.toolCalls.push({ tool: tool.name, input: redactValue(step.input ?? {}, context.redaction), durationMs, status: 'failed', error: outcome.error });
        return finish('failed', `Tool "${tool.name}" failed: ${outcome.error}`);
      }
      const redactedInput = redactValue(step.input ?? {}, context.redaction);
      const summary = summarizeResult(outcome.result);
      context.toolCalls.push({ tool: tool.name, input: redactedInput, resultSummary: summary, durationMs, status: 'succeeded' });
      if (step.saveAs) context.variables.set(step.saveAs, outcome.result);
      return finish('passed', `Tool "${tool.name}" returned a result.`, summary);
    }
    case 'assertToolResult': {
      const source = context.variables.get(step.from);
      if (source === undefined) {
        return finish('failed', `No stored result named "${step.from}" is available for this assertion.`);
      }
      const resolved = step.path ? resolvePointer(source, step.path) : { found: true, value: source };
      const actual = resolved.found ? resolved.value : undefined;
      const outcome = evaluateAssertion(actual, step.operator, step.expected);
      return finish(outcome.passed ? 'passed' : 'failed', outcome.message, resolved.found ? summarizeResult(actual) : undefined);
    }
    case 'assertUrl': {
      const actual = context.page.url();
      const outcome = evaluateAssertion(actual, step.operator ?? 'contains', step.expected);
      return finish(outcome.passed ? 'passed' : 'failed', outcome.message, actual);
    }
    case 'assertText': {
      const text = await context.page.evaluate(() => document.body?.innerText?.slice(0, 200_000) ?? '');
      const present = text.includes(step.text);
      return finish(present ? 'passed' : 'failed', present ? 'Expected text is visible on the page.' : 'Expected text was not found on the page.', step.text);
    }
    case 'assertVisible': {
      const visible = await context.page.evaluate((needle) => {
        const elements = Array.from(document.querySelectorAll<HTMLElement>('body *'));
        return elements.some((element) => {
          const style = window.getComputedStyle(element);
          if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') return false;
          return (element.innerText ?? '').trim().includes(needle);
        });
      }, step.text);
      return finish(visible ? 'passed' : 'failed', visible ? 'Expected content is visible on the page.' : 'Expected content is not visible on the page.', step.text);
    }
    case 'screenshot': {
      if (!context.captureScreenshots) {
        return finish('skipped', 'Screenshots are disabled. Enable policy.captureScreenshots to capture them.');
      }
      const name = step.name ?? `step-${index + 1}`;
      const target = context.artifactsDir ? `${context.artifactsDir}/${name.replace(/[^A-Za-z0-9._-]/g, '-')}.png` : undefined;
      await context.page.screenshot({ ...(target === undefined ? {} : { path: target }), fullPage: false });
      return finish('passed', `Screenshot captured as ${name}.`, target);
    }
    case 'end':
      return finish('passed', 'Journey ended.');
  }
}

// The policy flags are carried on the context so the step executor stays a pure
// function of the journey plus the captured context.
interface PolicyFlags {
  allowConsequential: boolean;
  allowUnknownMutationRisk: boolean;
}
const policyFlags = new WeakMap<StepContext, PolicyFlags>();
function options_allowConsequential(context: StepContext): boolean {
  return policyFlags.get(context)?.allowConsequential ?? false;
}
function options_allowUnknownMutationRisk(context: StepContext): boolean {
  return policyFlags.get(context)?.allowUnknownMutationRisk ?? false;
}

export interface JourneyRunOptions extends RunnerOptions {
  /** URL of the target page. Defaults to the journey startUrl resolved against the project base URL. */
  url?: string;
  artifactsDir?: string;
}

/**
 * RFC 8.4 / 8.5: run the configured Journeys and produce a local report.
 */
export async function runJourneys(
  journeys: Journey[],
  options: JourneyRunOptions = {},
): Promise<{ report: RunReport; discovery: DiscoveryResult }> {
  const startedAt = new Date().toISOString();
  const url = options.url ?? journeys[0]?.startUrl ?? '';
  const discovery = await discover(url, options);

  const findings: Finding[] = [...discovery.findings];
  for (const tool of discovery.tools) findings.push(...validateToolContract(tool));
  findings.push(...validateToolSchemas(discovery.tools));

  const redaction: RedactionOptions = { extraKeys: options.redactKeys ?? [], redactPii: false };
  const journeyResults: JourneyResult[] = [];
  const toolCalls: ToolCallRecord[] = [];

  for (const journey of journeys) {
    const journeyStarted = Date.now();
    const context: StepContext = {
      page: (discovery as { page?: import('playwright').Page }).page!,
      tools: discovery.tools,
      variables: new Map<string, unknown>(),
      toolCalls,
      findings,
      redaction,
      captureScreenshots: options.captureScreenshots ?? false,
      ...(options.artifactsDir ? { artifactsDir: options.artifactsDir } : {}),
    };
    policyFlags.set(context, {
      allowConsequential: options.allowConsequential ?? false,
      allowUnknownMutationRisk: options.allowUnknownMutationRisk ?? false,
    });

    const steps: StepResult[] = [];
    for (const [index, step] of journey.steps.entries()) {
      const result = await runStep(step, index, context);
      steps.push(result);
      // RFC 8.4: a failed or blocked step ends the Journey.
      if (result.status === 'failed' || result.status === 'errored' || result.status === 'blocked_by_policy') break;
    }

    const blocked = steps.some((step) => step.status === 'blocked_by_policy');
    const failed = steps.some((step) => step.status === 'failed' || step.status === 'errored');
    const status = blocked ? 'blocked_by_policy' : failed ? 'failed' : 'passed';
    journeyResults.push({
      id: journey.id,
      name: journey.name,
      status,
      durationMs: Date.now() - journeyStarted,
      steps,
      toolCalls: steps.filter((step) => step.action === 'callTool' && step.status === 'passed').length,
    });
  }

  const status: RunReport['status'] = journeyResults.some((journey) => journey.status === 'failed')
    ? 'failed'
    : journeyResults.some((journey) => journey.status === 'blocked_by_policy')
      ? 'warning'
      : findings.some((item) => item.severity === 'error')
        ? 'failed'
        : findings.some((item) => item.severity === 'warning')
          ? 'warning'
          : 'passed';

  const checks = journeyResults.reduce((total, journey) => total + journey.steps.length, 0);
  const checksPassed = journeyResults.reduce((total, journey) => total + journey.steps.filter((step) => step.status === 'passed').length, 0);

  const report: RunReport = {
    reportSchemaVersion: REPORT_SCHEMA_VERSION,
    runnerVersion: RUNNER_VERSION,
    adapterVersion: ADAPTER_VERSION,
    browserName: discovery.browser.name,
    browserVersion: discovery.browser.version,
    runtimeMode: discovery.mode,
    startedAt,
    completedAt: new Date().toISOString(),
    targetOrigin: discovery.target.origin,
    command: 'test',
    target: discovery.target,
    browser: discovery.browser,
    status,
    tools: discovery.tools,
    declarativeForms: discovery.declarativeForms,
    findings: findings.sort(compareFindings),
    journeyResults,
    toolCalls,
    summary: {
      tools: discovery.tools.length,
      findingsBySeverity: countFindings(findings),
      journeysPassed: journeyResults.filter((journey) => journey.status === 'passed').length,
      journeysFailed: journeyResults.filter((journey) => journey.status === 'failed').length,
      journeysBlocked: journeyResults.filter((journey) => journey.status === 'blocked_by_policy').length,
      checks,
      checksPassed,
      checksFailed: checks - checksPassed,
    },
    rawMetadata: { capabilities: discovery.capabilities },
  };

  return { report, discovery };
}

export function buildReport(
  command: RunReport['command'],
  target: NonNullable<RunReport['target']>,
  browser: BrowserInfo,
  mode: RuntimeMode,
  startedAt: string,
  findings: Finding[],
  tools: ToolDescriptor[],
): RunReport {
  return {
    reportSchemaVersion: REPORT_SCHEMA_VERSION,
    runnerVersion: RUNNER_VERSION,
    adapterVersion: ADAPTER_VERSION,
    browserName: browser.name,
    browserVersion: browser.version,
    runtimeMode: mode,
    startedAt,
    completedAt: new Date().toISOString(),
    targetOrigin: target.origin,
    command,
    target,
    browser,
    status: findings.some((item) => item.severity === 'error') ? 'failed' : findings.some((item) => item.severity === 'warning') ? 'warning' : 'passed',
    tools,
    declarativeForms: [],
    findings: findings.sort(compareFindings),
    journeyResults: [],
    toolCalls: [],
    summary: {
      tools: tools.length,
      findingsBySeverity: countFindings(findings),
      journeysPassed: 0,
      journeysFailed: 0,
      journeysBlocked: 0,
      checks: tools.length,
      checksPassed: 0,
      checksFailed: 0,
    },
  };
}
