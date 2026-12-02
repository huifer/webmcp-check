#!/usr/bin/env node
/**
 * WebMCP.so local CLI (RFC 10).
 *
 * Everything this program does happens on the developer's machine: it navigates to
 * the URL the user explicitly asked for, discovers tools, validates contracts, runs
 * read-only Journeys, and writes local report files. It never uploads anything and
 * never starts a server.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Command, Option } from 'commander';
import {
  ExitCode,
  FindingCode,
  compareFindings,
  finding,
  type Journey,
  type RunReport,
} from '@webmcp-check/core';
import {
  parseConfigYaml,
  parseJourneyYaml,
  starterConfigYaml,
  starterJourneyYaml,
  type ProjectConfig,
} from '@webmcp-check/config';
import { checkNavigationUrl } from '@webmcp-check/security-policy';
import { scan, runJourneys } from '@webmcp-check/runner';
import { baselineDiffFindings, diffReports, renderReport, type ReportFormat } from '@webmcp-check/reporters';

const MAX_INPUT_BYTES = 512 * 1024;
const RUN_DIR_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-[0-9a-f]{8}$/;

interface CommandOptions {
  config?: string;
  output?: string;
  format?: ReportFormat;
  timeout?: string;
  journey?: string;
  baseline?: string;
  failOn?: string;
  headed?: boolean;
}

function exitWith(code: number, message?: string): never {
  if (message) process.stderr.write(`${message}\n`);
  process.exit(code);
}

async function readTextFile(filePath: string): Promise<string> {
  try {
    const info = await fs.stat(filePath);
    if (!info.isFile() || info.size > MAX_INPUT_BYTES) {
      exitWith(ExitCode.INVALID_CONFIG, `Input must be a regular file of at most ${MAX_INPUT_BYTES} bytes: ${filePath}`);
    }
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    exitWith(ExitCode.INVALID_CONFIG, `Cannot read ${filePath}: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}

async function loadConfig(configPath: string): Promise<{ base: string; config: ProjectConfig }> {
  const absolute = path.resolve(configPath);
  const source = await readTextFile(absolute);
  const parsed = parseConfigYaml(source);
  if (!parsed.value) {
    const details = parsed.findings.map((item) => `${item.code} ${item.location}: ${item.message}`).join('\n');
    exitWith(ExitCode.INVALID_CONFIG, `Invalid configuration in ${configPath}:\n${details}`);
  }
  return { base: path.dirname(absolute), config: parsed.value };
}

const defaultConfig: ProjectConfig = {
  version: 1,
  project: { name: 'adhoc-scan', baseUrl: '' },
  runtime: { mode: 'polyfill-allowed', browser: 'chromium', timeoutMs: 15_000, navigationTimeoutMs: 20_000 },
  policy: {
    execution: 'read-only',
    allowedOrigins: [],
    allowConsequential: false,
    allowUnknownMutationRisk: false,
    captureScreenshots: false,
    redact: ['password', 'access_token', 'authorization'],
  },
  journeys: [],
};

/**
 * RFC 10.2: a discover-only scan against one explicit URL should work without a
 * committed config. `test` still requires a configuration because Journeys live there.
 */
async function loadOptionalConfig(configPath: string): Promise<{ base: string; config: ProjectConfig }> {
  try {
    await fs.access(path.resolve(configPath));
  } catch {
    if (configPath === 'webmcp-check.yaml') return { base: process.cwd(), config: defaultConfig };
  }
  return loadConfig(configPath);
}

function runnerOptions(config: ProjectConfig, override?: string) {
  const timeoutMs = override === undefined ? config.runtime.timeoutMs : Number(override);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120_000) {
    exitWith(ExitCode.INVALID_CONFIG, '--timeout must be an integer between 1000 and 120000 ms');
  }
  return {
    timeoutMs,
    navigationTimeoutMs: config.runtime.navigationTimeoutMs,
    allowedOrigins: config.policy.allowedOrigins,
    requiredMode: config.runtime.mode,
    allowConsequential: config.policy.allowConsequential,
    allowUnknownMutationRisk: config.policy.allowUnknownMutationRisk,
    captureScreenshots: config.policy.captureScreenshots,
    redactKeys: config.policy.redact,
  };
}

function isReportFormat(value: string | undefined): value is ReportFormat {
  return value === 'json' || value === 'html' || value === 'junit';
}

async function writeRun(
  base: string,
  outputDir: string,
  report: RunReport,
  formats: ReportFormat[],
): Promise<string> {
  // RFC 10.4: .webmcp-check/runs/<timestamp>-<runId>/
  const runId = randomUUID().slice(0, 8);
  const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d+Z$/, 'Z');
  const runDir = path.resolve(base, outputDir, 'runs', `${stamp}-${runId}`);
  if (!RUN_DIR_PATTERN.test(path.basename(runDir))) {
    exitWith(ExitCode.INTERNAL_ERROR, 'Refusing to write to an unexpected run directory name.');
  }
  const artifactsDir = path.join(runDir, 'artifacts');
  await fs.mkdir(artifactsDir, { recursive: true });

  const writes: Array<Promise<unknown>> = [];
  for (const format of formats) {
    const fileName = format === 'json' ? 'report.json' : format === 'html' ? 'report.html' : 'junit.xml';
    writes.push(fs.writeFile(path.join(runDir, fileName), renderReport(report, format), { mode: 0o600 }));
  }
  writes.push(
    fs.writeFile(path.join(runDir, 'tool-snapshot.json'), `${JSON.stringify({ tools: report.tools, declarativeForms: report.declarativeForms, runtimeMode: report.runtimeMode }, null, 2)}\n`, { mode: 0o600 }),
    fs.writeFile(path.join(runDir, 'findings.json'), `${JSON.stringify({ findings: report.findings }, null, 2)}\n`, { mode: 0o600 }),
  );
  await Promise.all(writes);
  return runDir;
}

async function emit(
  report: RunReport,
  options: CommandOptions,
  base: string,
  outputDir: string,
  requiredMode?: string,
): Promise<void> {
  const formats: ReportFormat[] = options.format
    ? [options.format]
    : ['json', 'html', 'junit'];

  // RFC 8.5: an explicit -o writes the selected format to that path instead of
  // a run directory. Path safety matches writeRun (project-relative, no escape).
  if (options.output && options.output !== '-') {
    const destination = path.resolve(base, options.output);
    const project = await fs.realpath(base);
    if (destination !== project && !destination.startsWith(`${project}${path.sep}`)) {
      exitWith(ExitCode.INVALID_CONFIG, 'Report output path escapes the project directory.');
    }
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, renderReport(report, formats[0]!), { mode: 0o600 });
    process.stdout.write(`report: ${path.relative(process.cwd(), destination)}\n`);
    if (report.status === 'failed') exitWith(ExitCode.ASSERTION_FAILED);
    if (report.summary.journeysBlocked > 0) exitWith(ExitCode.BLOCKED_BY_POLICY);
    process.exit(ExitCode.OK);
  }

  const runDir = await writeRun(base, outputDir, report, formats);
  const htmlPath = path.join(runDir, 'report.html');
  const summary = [
    `status: ${report.status}`,
    `runtime mode: ${report.runtimeMode}`,
    `tools: ${report.summary.tools}`,
    `findings: ${report.summary.findingsBySeverity.error} error(s), ${report.summary.findingsBySeverity.warning} warning(s), ${report.summary.findingsBySeverity.info} info`,
    `journeys: ${report.summary.journeysPassed} passed, ${report.summary.journeysFailed} failed, ${report.summary.journeysBlocked} blocked by policy`,
    `report: ${path.relative(process.cwd(), path.join(runDir, 'report.json'))}`,
    `open:   ${path.relative(process.cwd(), htmlPath)}`,
  ].join('\n');
  process.stdout.write(`${summary}\n`);

  // RFC 10.3 exit code 4: the run required the native WebMCP implementation,
  // but the page was observed in a different runtime mode.
  if (requiredMode === 'native-required' && report.runtimeMode !== 'native') {
    exitWith(ExitCode.MODE_UNAVAILABLE, `runtime.mode is native-required, but the page was observed in "${report.runtimeMode}" mode.`);
  }
  if (report.status === 'failed') exitWith(ExitCode.ASSERTION_FAILED);
  if (report.summary.journeysBlocked > 0) exitWith(ExitCode.BLOCKED_BY_POLICY);
  process.exit(ExitCode.OK);
}

function resolveTargetUrl(config: ProjectConfig, positional: string | undefined, startUrl?: string): string {
  const base = positional ?? config.project.baseUrl;
  if (!base) exitWith(ExitCode.INVALID_CONFIG, 'Provide a URL argument or set project.baseUrl in the configuration.');
  if (!startUrl) return base;
  try {
    return new URL(startUrl, base).toString();
  } catch {
    exitWith(ExitCode.INVALID_CONFIG, `Invalid journey startUrl: ${startUrl}`);
  }
}

async function doctorCommand(options: CommandOptions): Promise<void> {
  const startedAt = new Date().toISOString();
  const findings = [];

  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 22) {
    findings.push(finding(FindingCode.DOCTOR_WARNING, 'warning', `Node.js 22 or later is recommended. This process runs Node ${process.versions.node}.`, 'runtime.node', process.versions.node));
  }

  let chromiumVersion: string | undefined;
  try {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true });
    chromiumVersion = browser.version();
    await browser.close();
  } catch (error) {
    findings.push(finding(
      FindingCode.DOCTOR_WARNING,
      'warning',
      'Chromium could not be launched. Install the Playwright browser locally with `npx playwright install chromium`.',
      'browser.chromium',
      error instanceof Error ? error.message.slice(0, 300) : undefined,
    ));
  }

  const report: RunReport = {
    reportSchemaVersion: 1,
    runnerVersion: '0.1.0',
    adapterVersion: '0.1.0',
    browserName: 'chromium',
    browserVersion: chromiumVersion ?? 'not available',
    runtimeMode: chromiumVersion ? 'native' : 'unsupported',
    startedAt,
    completedAt: new Date().toISOString(),
    targetOrigin: '',
    command: 'doctor',
    status: findings.length ? 'warning' : 'passed',
    tools: [],
    declarativeForms: [],
    findings,
    journeyResults: [],
    toolCalls: [],
    summary: {
      tools: 0,
      findingsBySeverity: { info: 0, warning: findings.length, error: 0 },
      journeysPassed: 0, journeysFailed: 0, journeysBlocked: 0,
      checks: 1, checksPassed: findings.length ? 0 : 1, checksFailed: findings.length ? 1 : 0,
    },
  };

  process.stdout.write(`node: ${process.versions.node}\nchromium: ${chromiumVersion ?? 'not available'}\n`);
  if (options.output) {
    await fs.writeFile(path.resolve(options.output), renderReport(report, 'json'), { mode: 0o600 });
    process.stdout.write(`doctor report: ${path.resolve(options.output)}\n`);
  }
  process.exit(findings.length ? ExitCode.RUNTIME_FAILED : ExitCode.OK);
}

async function initCommand(): Promise<void> {
  const configPath = path.resolve('webmcp-check.yaml');
  const journeyPath = path.resolve('journeys/smoke.yaml');
  for (const [filePath, label] of [[configPath, 'webmcp-check.yaml'], [journeyPath, 'journeys/smoke.yaml']] as const) {
    try {
      await fs.access(filePath);
      exitWith(ExitCode.INVALID_CONFIG, `${label} already exists; refusing to overwrite it.`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  await fs.mkdir(path.dirname(journeyPath), { recursive: true });
  await fs.writeFile(configPath, starterConfigYaml, { mode: 0o600 });
  await fs.writeFile(journeyPath, starterJourneyYaml, { mode: 0o600 });

  const gitignorePath = path.resolve('.gitignore');
  try {
    const current = await fs.readFile(gitignorePath, 'utf8');
    if (!current.includes('.webmcp-check/runs/')) {
      await fs.appendFile(gitignorePath, '\n.webmcp-check/runs/\n');
    }
  } catch {
    await fs.writeFile(gitignorePath, '.webmcp-check/runs/\n', { mode: 0o600 });
  }
  process.stdout.write('Created webmcp-check.yaml, journeys/smoke.yaml, and .gitignore entry for .webmcp-check/runs/.\n');
  process.exit(ExitCode.OK);
}

async function validateCommand(options: CommandOptions): Promise<void> {
  await loadConfig(options.config ?? 'webmcp-check.yaml');
  process.stdout.write('Configuration and journeys are valid.\n');
  process.exit(ExitCode.OK);
}

async function scanCommand(url: string | undefined, options: CommandOptions): Promise<void> {
  const { config, base } = await loadOptionalConfig(options.config ?? 'webmcp-check.yaml');
  const target = resolveTargetUrl(config, url);
  const policyCheck = checkNavigationUrl(target, { allowedOrigins: config.policy.allowedOrigins });
  if (!policyCheck.allowed) {
    exitWith(ExitCode.BLOCKED_BY_POLICY, policyCheck.finding ? `${policyCheck.finding.code} ${policyCheck.finding.location}: ${policyCheck.finding.message}` : 'Target URL blocked by policy.');
  }
  if (config.policy.execution !== 'discover-only' && !options.output && options.format === undefined) {
    // RFC 8.3 FR-EXEC-002: scan is always discover-only regardless of policy.execution.
  }
  const { report } = await scan(target, runnerOptions(config, options.timeout));
  await emit({ ...report, command: 'scan' }, options, base, '.webmcp-check', config.runtime.mode);
}

async function testCommand(url: string | undefined, options: CommandOptions): Promise<void> {
  const { config, base } = await loadConfig(options.config ?? 'webmcp-check.yaml');

  let journeys: Journey[] = config.journeys;
  if (options.journey) {
    journeys = journeys.filter((journey) => journey.id === options.journey);
    if (journeys.length === 0) {
      exitWith(ExitCode.INVALID_CONFIG, `No journey with id "${options.journey}" is defined in the configuration.`);
    }
  }
  if (journeys.length === 0) {
    exitWith(ExitCode.INVALID_CONFIG, 'The configuration contains no journeys. Add one or run `webmcp-check init`.');
  }

  const target = resolveTargetUrl(config, url, journeys[0]?.startUrl);
  const policyCheck = checkNavigationUrl(target, { allowedOrigins: config.policy.allowedOrigins });
  if (!policyCheck.allowed) {
    exitWith(ExitCode.BLOCKED_BY_POLICY, policyCheck.finding ? `${policyCheck.finding.code} ${policyCheck.finding.location}: ${policyCheck.finding.message}` : 'Target URL blocked by policy.');
  }

  const { report } = await runJourneys(journeys, { ...runnerOptions(config, options.timeout), url: target });
  await emit(report, options, base, '.webmcp-check', config.runtime.mode);
}

async function compareCommand(baselinePath: string | undefined, options: CommandOptions): Promise<void> {
  if (!baselinePath) exitWith(ExitCode.INVALID_CONFIG, 'compare requires --baseline <report.json>.');
  const baselineSource = await readTextFile(path.resolve(baselinePath));
  let baseline: RunReport;
  try {
    baseline = JSON.parse(baselineSource) as RunReport;
  } catch {
    exitWith(ExitCode.INVALID_CONFIG, 'The baseline file is not valid JSON.');
  }
  if (baseline.reportSchemaVersion !== 1) {
    exitWith(ExitCode.INVALID_CONFIG, `Unsupported baseline report schema version: ${String(baseline.reportSchemaVersion)}`);
  }

  const currentPath = options.output
    ? path.resolve(options.output)
    : undefined;
  if (!currentPath) exitWith(ExitCode.INVALID_CONFIG, 'compare requires --output <current-report.json>.');
  const current = JSON.parse(await readTextFile(currentPath)) as RunReport;
  if (current.reportSchemaVersion !== 1) {
    exitWith(ExitCode.INVALID_CONFIG, `Unsupported current report schema version: ${String(current.reportSchemaVersion)}`);
  }

  const diff = diffReports(baseline, current);
  const findings = baselineDiffFindings(diff);
  const failOn = options.failOn ?? 'removed,changed';
  const failConditions = failOn.split(',').map((item) => item.trim()).filter(Boolean);
  const shouldFail =
    (failConditions.includes('added') && diff.added.length > 0) ||
    (failConditions.includes('removed') && diff.removed.length > 0) ||
    (failConditions.includes('changed') && diff.changed.length > 0);

  process.stdout.write(`${JSON.stringify(diff, null, 2)}\n`);
  if (shouldFail) {
    const details = findings.map((item) => `${item.severity} ${item.location}: ${item.message}`).join('\n');
    exitWith(ExitCode.ASSERTION_FAILED, `Baseline diff detected:\n${details}`);
  }
  process.exit(ExitCode.OK);
}

function addSharedOptions(command: Command): Command {
  return command
    .option('-c, --config <file>', 'Path to webmcp-check.yaml', 'webmcp-check.yaml')
    .addOption(new Option('-f, --format <format>', 'Report format. Defaults to json,html,junit.').choices(['json', 'html', 'junit']))
    .option('-o, --output <file>', 'Write the report to this file instead of a run directory');
}

export function createProgram(): Command {
const program = new Command();
program
  .name('webmcp-check')
  .description('Local-first WebMCP discovery, contract validation, and read-only journey testing.')
  .version('0.1.0');

program
  .command('doctor')
  .description('Check local browser and runtime prerequisites without touching the network.')
  .option('--output <file>', 'Write the doctor JSON report to this path')
  .action((options: CommandOptions) => doctorCommand(options).catch((error: unknown) => exitWith(ExitCode.INTERNAL_ERROR, error instanceof Error ? error.message : String(error))));

program
  .command('init')
  .description('Create webmcp-check.yaml and an example journey in the current directory.')
  .action(() => initCommand().catch((error: unknown) => exitWith(ExitCode.INTERNAL_ERROR, error instanceof Error ? error.message : String(error))));

program
  .command('validate')
  .description('Validate the local configuration and journey definitions without launching a browser.')
  .option('-c, --config <file>', 'Path to webmcp-check.yaml', 'webmcp-check.yaml')
  .action((options: CommandOptions) => validateCommand(options).catch((error: unknown) => exitWith(ExitCode.INTERNAL_ERROR, error instanceof Error ? error.message : String(error))));

program
  .command('scan')
  .description('Discover tools and validate contracts on one explicit URL. Never invokes tools.')
  .argument('[url]', 'Target URL. Defaults to project.baseUrl.')
  .option('-c, --config <file>', 'Path to webmcp-check.yaml. Optional for scans.')
  .addOption(new Option('-f, --format <format>', 'Report format. Defaults to json,html,junit.').choices(['json', 'html', 'junit']))
  .option('-o, --output <file>', 'Write the report to this file instead of a run directory')
  .option('--timeout <ms>', 'Browser timeout in milliseconds')
  .action((url: string | undefined, options: CommandOptions) => scanCommand(url, options).catch((error: unknown) => exitWith(ExitCode.INTERNAL_ERROR, error instanceof Error ? error.message : String(error))));

program
  .command('test')
  .description('Run configured read-only Journeys against one explicit URL.')
  .argument('[url]', 'Target URL. Defaults to project.baseUrl.')
  .option('-c, --config <file>', 'Path to webmcp-check.yaml', 'webmcp-check.yaml')
  .option('--journey <id>', 'Run only the journey with this id')
  .addOption(new Option('-f, --format <format>', 'Report format. Defaults to json,html,junit.').choices(['json', 'html', 'junit']))
  .option('-o, --output <file>', 'Write the report to this file instead of a run directory')
  .option('--timeout <ms>', 'Browser timeout in milliseconds')
  .action((url: string | undefined, options: CommandOptions) => testCommand(url, options).catch((error: unknown) => exitWith(ExitCode.INTERNAL_ERROR, error instanceof Error ? error.message : String(error))));

program
  .command('compare')
  .description('Compare a local report against a baseline report. Does not revisit the site.')
  .requiredOption('--baseline <file>', 'Path to the baseline report.json')
  .requiredOption('--output <file>', 'Path to the current report.json')
  .option('--fail-on <conditions>', 'Comma-separated diff conditions that fail the run: added,removed,changed', 'removed,changed')
  .action((options: CommandOptions) => compareCommand(options.baseline, options).catch((error: unknown) => exitWith(ExitCode.INTERNAL_ERROR, error instanceof Error ? error.message : String(error))));

program.addHelpText('after', `
Exit codes:
  0  all configured blocking checks passed
  1  journey assertion or blocking contract gate failed
  2  invalid configuration or journey definition
  3  browser or runtime failed to start
  4  required WebMCP mode unavailable
  5  operation blocked by safety policy
  6  runner internal error

Safety:
  scan never invokes tools. test only calls tools listed in your journeys, and blocks
  consequential, unknown-risk, and write-like operations by default. All output stays
  on your machine; nothing is uploaded.
`);
return program;
}

export async function main(argv: string[] = process.argv): Promise<void> {
  await createProgram().parseAsync(argv);
}

const invokedDirectly = process.argv[1] && (process.argv[1].endsWith('cli/dist/index.js') || process.argv[1].endsWith('cli/src/index.ts'));
if (invokedDirectly) {
  main().catch((error: unknown) => exitWith(ExitCode.INTERNAL_ERROR, error instanceof Error ? error.message : String(error)));
}
