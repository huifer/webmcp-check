/**
 * webmcp-check CLI — local-first toolkit for testing the WebMCP browser API.
 *
 * Commands:
 *   doctor       Check prerequisites (Playwright, flags, secure context)
 *   init         Scaffold webmcp-check.yaml
 *   scan         Discover tool surface, lint contracts, write report
 *   validate     Parse config without a browser
 *   test         Run a read-only journey with assertions
 *   compare      Diff a run against an approved baseline (CI gate)
 */

import { Command } from 'commander';
import { version } from '../package.json';
import { loadConfig, findConfig, DEFAULT_CONFIG } from './config';
import { discoverAuto } from '@webmcp-check/adapter';
import { evaluateSurface, parsePolicyConfig } from '@webmcp-check/policy';
import {
  buildReport,
  writeRunArtifacts,
  generateRunId,
  type Report,
  type RunMetadata,
  type JourneyResult,
} from '@webmcp-check/report';
import type { NormalizedTool, Finding, Capabilities, VersionChange } from '@webmcp-check/spec';
import type { DeclarativeTool } from '@webmcp-check/adapter';
import { writeLikeName } from '@webmcp-check/spec';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Extend Document for WebMCP (used in page.evaluate callbacks)
declare global {
  interface Document {
    modelContext?: {
      getTools?: () => Promise<unknown[]>;
      executeTool?: (tool: unknown, input: unknown) => Promise<unknown>;
      registerTool?: (tool: unknown, options: unknown) => Promise<void>;
    };
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const program = new Command();

program
  .name('webmcp-check')
  .description('Local-first toolkit for testing the WebMCP browser API (document.modelContext)')
  .version(version)
  .addHelpText(
    'after',
    `
Examples:
  $ webmcp-check doctor
  $ webmcp-check init
  $ webmcp-check scan https://staging.example.com
  $ webmcp-check validate
  $ webmcp-check test --journey smoke
  $ webmcp-check compare --baseline .webmcp-check/baseline/report.json

Documentation: https://webmcp.so/docs/quickstart
`
  );

// ============================================================================
// doctor
// ============================================================================
program
  .command('doctor')
  .description('Check prerequisites: Playwright Chromium, WebMCP flag, secure context')
  .action(async () => {
    const { chromium } = await import('playwright');
    const { execSync } = await import('node:child_process');

    console.log('🩺 webmcp-check doctor\n');

    let allOk = true;

    // 1. Playwright Chromium
    try {
      const browser = await chromium.launch({ headless: true });
      await browser.close();
      console.log('✅ Playwright Chromium: available');
    } catch (err) {
      console.log('❌ Playwright Chromium: not found');
      console.log('   Run: pnpm exec playwright install chromium');
      allOk = false;
    }

    // 2. WebMCP testing flag
    try {
      const browser = await chromium.launch({
        headless: true,
        args: ['--enable-features=WebMCPTesting'],
      });
      await browser.close();
      console.log('✅ WebMCP testing flag: accepted');
    } catch (err) {
      console.log('❌ WebMCP testing flag: rejected (Chromium too old?)');
      allOk = false;
    }

    // 3. Node version
    const nodeVersion = process.version;
    const major = Number.parseInt(nodeVersion.slice(1).split('.')[0] ?? '0', 10);
    if (major >= 22) {
      console.log(`✅ Node.js: ${nodeVersion} (>=22)`);
    } else {
      console.log(`⚠️  Node.js: ${nodeVersion} (recommend >=22)`);
    }

    // 4. pnpm
    try {
      execSync('pnpm --version', { stdio: 'ignore' });
      console.log('✅ pnpm: available');
    } catch {
      console.log('⚠️  pnpm: not found (npm works too)');
    }

    console.log();
    if (allOk) {
      console.log('All checks passed. Ready to scan.');
      process.exit(0);
    } else {
      console.log('Some checks failed. Fix the issues above before running scan.');
      process.exit(1);
    }
  });

// ============================================================================
// init
// ============================================================================
program
  .command('init')
  .description('Scaffold webmcp-check.yaml in the current directory')
  .option('-f, --force', 'Overwrite existing config')
  .action(async opts => {
    const fs = await import('node:fs/promises');
    const yaml = await import('yaml');
    const configPath = path.join(process.cwd(), 'webmcp-check.yaml');

    try {
      await fs.access(configPath);
      if (!opts.force) {
        console.log('❌ webmcp-check.yaml already exists. Use --force to overwrite.');
        process.exit(1);
      }
    } catch {
      // file doesn't exist, proceed
    }

    const exampleConfig = `# webmcp-check configuration
# See https://webmcp.so/docs/quickstart for full reference

# Output directory for run artifacts (default: .webmcp-check/runs)
runDir: .webmcp-check/runs

# Tools explicitly allowed to execute despite mutating risk
# Exact name match required
allowedTools: []
  # - search_products
  # - add_to_cart

# Custom secret patterns for redaction (added to built-in patterns)
redact: []
  # - MY_CUSTOM_API_KEY

# Journeys for \`test --journey <name>\`
journeys:
  smoke:
    steps:
      - tool: search_products
        input:
          query: tshirt
          category: clothing
        expect:
          - path: "$.products"
            op: exists
          - path: "$.total"
            op: gte
            value: 1

# Default Playwright launch args (includes --enable-features=WebMCPTesting)
launchArgs:
  - --enable-features=WebMCPTesting

# Network wait strategy: load | domcontentloaded | networkidle
waitUntil: networkidle

# Extra wait for late registrations (ms)
settleWaitMs: 800
`;

    await fs.writeFile(configPath, exampleConfig, 'utf8');
    console.log(`✅ Created ${configPath}`);
    console.log('Edit the file to add your allowedTools and journeys.');
  });

// ============================================================================
// scan
// ============================================================================
program
  .command('scan <url>')
  .description('Discover tool surface, lint contracts, write report artifacts')
  .option('-c, --config <path>', 'Path to webmcp-check.yaml')
  .option('--no-redact', 'Disable secret redaction (not recommended)')
  .option('-o, --output <dir>', 'Override runDir from config')
  .action(async (url, opts) => {
    const configPath = opts.config ? path.resolve(opts.config) : await findConfig(process.cwd());

    const config = configPath ? await loadConfig(configPath) : DEFAULT_CONFIG;

    const runDir = opts.output ?? config.runDir!;
    const redact = opts.redact !== false;
    const redactPatterns = redact ? config.redact : [];

    console.log(`🔍 Scanning ${url}`);
    console.log(`   Mode: discovering tool surface...`);

    const discovery = await discoverAuto({
      url,
      launchArgs: config.launchArgs,
      waitUntil: config.waitUntil,
      settleWaitMs: config.settleWaitMs,
    });

    console.log(`   Mode: ${discovery.mode}`);
    console.log(`   Tools found: ${discovery.tools.length}`);
    console.log(`   Declarative tools: ${discovery.declarativeTools.length}`);

    // Policy evaluation
    const policyConfig = parsePolicyConfig(config);
    const {
      decisions,
      findings: policyFindings,
      hasHumanReviewTools,
      hasBlockedMutatingTools,
    } = evaluateSurface(discovery.tools, policyConfig, writeLikeName);

    const allFindings = [...discovery.findings, ...policyFindings];

    // Build report
    const runId = generateRunId();
    const run: RunMetadata = {
      id: runId,
      startedAt: discovery.startedAt,
      finishedAt: new Date().toISOString(),
      mode: discovery.mode,
      modeExplanation: discovery.modeExplanation,
      url: discovery.url,
      finalUrl: discovery.finalUrl,
      chromiumVersion: discovery.chromiumVersion,
      applicableChanges: [...discovery.applicableChanges],
      capabilities: discovery.capabilities,
      permissionsPolicy: discovery.permissionsPolicy,
    };

    const report = buildReport({
      run,
      tools: discovery.tools,
      declarativeTools: discovery.declarativeTools,
      droppedToolCount: discovery.droppedToolCount,
      findings: allFindings,
      decisions,
    });

    // Write artifacts
    const artifacts = await writeRunArtifacts(report, runDir, redactPatterns);

    console.log();
    console.log('📁 Artifacts written:');
    console.log(`   ${path.relative(process.cwd(), artifacts.reportPath)}`);
    console.log(`   ${path.relative(process.cwd(), artifacts.htmlPath)}`);
    console.log(`   ${path.relative(process.cwd(), artifacts.junitPath)}`);
    console.log(`   ${path.relative(process.cwd(), artifacts.snapshotPath)}`);
    console.log(`   ${path.relative(process.cwd(), artifacts.findingsPath)}`);

    // Summary
    const errors = allFindings.filter(f => f.severity === 'error').length;
    const warnings = allFindings.filter(f => f.severity === 'warning').length;
    const humanReview = decisions.filter(d => d.requiresHumanReview).length;

    console.log();
    console.log('📊 Summary:');
    console.log(
      `   Tools: ${discovery.tools.length} (${decisions.filter(d => d.allowed).length} allowed, ${humanReview} human-review)`
    );
    console.log(`   Findings: ${errors} errors, ${warnings} warnings`);
    if (hasHumanReviewTools)
      console.log('   ⚠️  Some tools require human review (consequential or mislabeled)');
    if (hasBlockedMutatingTools)
      console.log('   🚫 Some mutating tools blocked (add to allowedTools to run)');

    if (errors > 0) process.exit(1);
  });

// ============================================================================
// validate
// ============================================================================
program
  .command('validate')
  .description('Parse config and journeys without a browser')
  .option('-c, --config <path>', 'Path to webmcp-check.yaml')
  .action(async opts => {
    const configPath = opts.config ? path.resolve(opts.config) : await findConfig(process.cwd());

    if (!configPath) {
      console.log('❌ No webmcp-check.yaml found. Run `webmcp-check init` first.');
      process.exit(1);
    }

    const config = await loadConfig(configPath);

    console.log('✅ Config file parsed successfully');
    console.log(`   runDir: ${config.runDir}`);
    console.log(`   allowedTools: ${config.allowedTools?.length ?? 0}`);
    console.log(`   journeys: ${Object.keys(config.journeys || {}).join(', ') || 'none'}`);
    console.log(`   redact patterns: ${config.redact?.length ?? 0}`);

    if (config.journeys) {
      for (const [name, journey] of Object.entries(config.journeys)) {
        console.log(`   Journey "${name}": ${journey.steps?.length ?? 0} steps`);
        for (const step of journey.steps || []) {
          console.log(`     - ${step.tool} (${Object.keys(step.input).join(', ') || 'no input'})`);
          if (step.expect?.length) {
            for (const exp of step.expect) {
              console.log(
                `       expect: ${exp.path} ${exp.op} ${JSON.stringify(exp.value ?? '')}`
              );
            }
          }
        }
      }
    }

    // Validate journey tool names exist in allowedTools (for mutating tools)
    // This is a soft check - actual policy eval happens at scan/test time
    console.log();
    console.log('Config validation passed.');
  });

// ============================================================================
// test
// ============================================================================
program
  .command('test')
  .description('Run a read-only journey with assertions')
  .requiredOption('-j, --journey <name>', 'Journey name from config')
  .option('-c, --config <path>', 'Path to webmcp-check.yaml')
  .option('-u, --url <url>', 'Override URL from journey (required)')
  .option('--no-redact', 'Disable secret redaction')
  .option('-o, --output <dir>', 'Override runDir from config')
  .action(async opts => {
    if (!opts.url) {
      console.log('❌ --url is required for test command');
      process.exit(1);
    }

    const configPath = opts.config ? path.resolve(opts.config) : await findConfig(process.cwd());

    const config = configPath ? await loadConfig(configPath) : DEFAULT_CONFIG;

    const journey = config.journeys?.[opts.journey];
    if (!journey) {
      console.log(`❌ Journey "${opts.journey}" not found in config`);
      console.log(`   Available: ${Object.keys(config.journeys || {}).join(', ') || 'none'}`);
      process.exit(1);
    }

    const runDir = opts.output ?? config.runDir!;
    const redact = opts.redact !== false;
    const redactPatterns = redact ? config.redact : [];

    console.log(`🧪 Running journey: ${opts.journey}`);
    console.log(`   URL: ${opts.url}`);

    // First, discover the tool surface
    const discovery = await discoverAuto({
      url: opts.url,
      launchArgs: config.launchArgs,
      waitUntil: config.waitUntil,
      settleWaitMs: config.settleWaitMs,
    });

    // Policy evaluation
    const policyConfig = parsePolicyConfig(config);
    const { decisions, findings: policyFindings } = evaluateSurface(
      discovery.tools,
      policyConfig,
      writeLikeName
    );

    const allFindings = [...discovery.findings, ...policyFindings];
    const decisionMap = new Map(decisions.map(d => [d.tool, d]));

    // Execute journey steps
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({
      headless: true,
      args: config.launchArgs,
    });
    const page = await browser.newPage();

    const journeySteps: JourneyResult['steps'] = [];
    const journeyStartedAt = new Date().toISOString();

    for (const step of journey.steps) {
      const stepStartedAt = Date.now();
      const decision = decisionMap.get(step.tool);

      if (!decision) {
        journeySteps.push({
          tool: step.tool,
          input: step.input,
          allowed: false,
          risk: 'unknown',
          success: false,
          error: `Tool not found in discovered surface`,
          durationMs: 0,
        });
        continue;
      }

      if (!decision.allowed) {
        journeySteps.push({
          tool: step.tool,
          input: step.input,
          allowed: false,
          risk: decision.risk,
          success: false,
          error: `Blocked by policy: ${decision.reason}`,
          durationMs: 0,
        });
        continue;
      }

      // Execute the tool via executeTool
      try {
        const toolObj = await page.evaluate(async (name: string) => {
          const ctx = document.modelContext;
          if (!ctx || typeof ctx.getTools !== 'function') return null;
          const tools = (await ctx.getTools()) as Array<{ name: string }>;
          return tools.find(t => t.name === name) || null;
        }, step.tool);

        if (!toolObj) {
          throw new Error(`Tool ${step.tool} not found in getTools()`);
        }

        const result = await page.evaluate(
          async ({ tool, input }: { tool: unknown; input: unknown }) => {
            const ctx = document.modelContext;
            if (!ctx || typeof ctx.executeTool !== 'function') return null;
            return ctx.executeTool(tool, input);
          },
          { tool: toolObj, input: step.input }
        );

        // Run assertions
        let success = true;
        let error: string | undefined;
        for (const exp of step.expect || []) {
          const actual = jsonPointerGet(result, exp.path);
          if (!assertionCheck(actual, exp.op, exp.value)) {
            success = false;
            error = `Assertion failed: ${exp.path} ${exp.op} ${JSON.stringify(exp.value)} (got ${JSON.stringify(actual)})`;
            break;
          }
        }

        journeySteps.push({
          tool: step.tool,
          input: step.input,
          allowed: true,
          risk: decision.risk,
          success,
          error,
          durationMs: Date.now() - stepStartedAt,
        });
      } catch (err) {
        journeySteps.push({
          tool: step.tool,
          input: step.input,
          allowed: true,
          risk: decision.risk,
          success: false,
          error: err instanceof Error ? err.message : String(err),
          durationMs: Date.now() - stepStartedAt,
        });
      }
    }

    await browser.close();

    const journeyFinishedAt = new Date().toISOString();
    const journeyPassed = journeySteps.every(s => s.success);

    // Build report with journey results
    const runId = generateRunId();
    const run: RunMetadata = {
      id: runId,
      startedAt: journeyStartedAt,
      finishedAt: journeyFinishedAt,
      mode: discovery.mode,
      modeExplanation: discovery.modeExplanation,
      url: opts.url,
      finalUrl: discovery.finalUrl,
      chromiumVersion: discovery.chromiumVersion,
      applicableChanges: [...discovery.applicableChanges],
      capabilities: discovery.capabilities,
      permissionsPolicy: discovery.permissionsPolicy,
    };

    const report = buildReport({
      run,
      tools: discovery.tools,
      declarativeTools: discovery.declarativeTools,
      droppedToolCount: discovery.droppedToolCount,
      findings: allFindings,
      decisions,
      journeys: [
        {
          name: opts.journey,
          startedAt: journeyStartedAt,
          finishedAt: journeyFinishedAt,
          steps: journeySteps,
          passed: journeyPassed,
        },
      ],
    });

    const artifacts = await writeRunArtifacts(report, runDir, redactPatterns);

    console.log();
    console.log(`   ${journeyPassed ? '✅ PASSED' : '❌ FAILED'}`);
    for (const step of journeySteps) {
      const status = step.allowed ? (step.success ? '✅' : '❌') : '🚫';
      console.log(
        `   ${status} ${step.tool} (${step.durationMs}ms)${step.error ? ` - ${step.error}` : ''}`
      );
    }
    console.log();
    console.log('📁 Artifacts written:');
    console.log(`   ${path.relative(process.cwd(), artifacts.reportPath)}`);
    console.log(`   ${path.relative(process.cwd(), artifacts.htmlPath)}`);
    console.log(`   ${path.relative(process.cwd(), artifacts.junitPath)}`);

    if (!journeyPassed) process.exit(1);
  });

// ============================================================================
// compare
// ============================================================================
program
  .command('compare')
  .description('Diff a run report against an approved baseline (CI gate)')
  .requiredOption('-b, --baseline <path>', 'Path to baseline report.json')
  .option('-r, --run <path>', 'Path to run report.json (default: latest in runDir)')
  .option('-c, --config <path>', 'Path to webmcp-check.yaml')
  .action(async opts => {
    const fs = await import('node:fs/promises');

    // Load baseline
    let baseline: Report;
    try {
      const content = await fs.readFile(opts.baseline, 'utf8');
      baseline = JSON.parse(content);
    } catch (err) {
      console.log(`❌ Failed to load baseline: ${err}`);
      process.exit(1);
    }

    // Load run report
    let runReport: Report;
    if (opts.run) {
      const content = await fs.readFile(opts.run, 'utf8');
      runReport = JSON.parse(content);
    } else {
      // Find latest in runDir
      const configPath = opts.config ? path.resolve(opts.config) : await findConfig(process.cwd());
      const config = configPath ? await loadConfig(configPath) : DEFAULT_CONFIG;
      const runDir = config.runDir!;

      try {
        const entries = await fs.readdir(runDir, { withFileTypes: true });
        const dirs = entries
          .filter(e => e.isDirectory())
          .map(e => e.name)
          .sort()
          .reverse();
        if (dirs.length === 0) {
          console.log('❌ No runs found in runDir');
          process.exit(1);
        }
        const latest = dirs[0]!;
        const content = await fs.readFile(path.join(runDir, latest, 'report.json'), 'utf8');
        runReport = JSON.parse(content);
      } catch (err) {
        console.log(`❌ Failed to find latest run: ${err}`);
        process.exit(1);
      }
    }

    // Schema version check
    if (baseline.reportSchemaVersion !== runReport.reportSchemaVersion) {
      console.log(
        `❌ Schema version mismatch: baseline v${baseline.reportSchemaVersion} vs run v${runReport.reportSchemaVersion}`
      );
      process.exit(1);
    }

    console.log(`🔄 Comparing run ${runReport.run.id} against baseline ${baseline.run.id}`);

    const diffs: string[] = [];

    // 1. Mode
    if (baseline.run.mode !== runReport.run.mode) {
      diffs.push(`Mode changed: ${baseline.run.mode} → ${runReport.run.mode}`);
    }

    // 2. Tool surface
    const baselineTools = new Map(baseline.tools.map(t => [t.name, t]));
    const runTools = new Map(runReport.tools.map(t => [t.name, t]));

    for (const [name, tool] of baselineTools) {
      if (!runTools.has(name)) {
        diffs.push(`Tool removed: ${name}`);
      } else {
        const runTool = runTools.get(name)!;
        if (JSON.stringify(tool.annotations) !== JSON.stringify(runTool.annotations)) {
          diffs.push(`Tool ${name}: annotations changed`);
        }
        if (JSON.stringify(tool.inputSchema) !== JSON.stringify(runTool.inputSchema)) {
          diffs.push(`Tool ${name}: inputSchema changed`);
        }
        if (JSON.stringify(tool.outputSchema) !== JSON.stringify(runTool.outputSchema)) {
          diffs.push(`Tool ${name}: outputSchema changed`);
        }
      }
    }

    for (const [name] of runTools) {
      if (!baselineTools.has(name)) {
        diffs.push(`Tool added: ${name}`);
      }
    }

    // 3. Findings (error-level only for gate)
    const baselineErrors = baseline.findings.filter(f => f.severity === 'error');
    const runErrors = runReport.findings.filter(f => f.severity === 'error');

    if (runErrors.length > baselineErrors.length) {
      diffs.push(`New error findings: ${runErrors.length - baselineErrors.length}`);
    }

    // 4. Decisions
    const baselineDecisions = new Map(baseline.decisions.map(d => [d.tool, d.allowed]));
    const runDecisions = new Map(runReport.decisions.map(d => [d.tool, d.allowed]));

    for (const [name, allowed] of runDecisions) {
      if (baselineDecisions.has(name) && baselineDecisions.get(name) !== allowed) {
        diffs.push(
          `Tool ${name}: execution permission changed (${baselineDecisions.get(name)} → ${allowed})`
        );
      }
    }

    if (diffs.length === 0) {
      console.log('✅ No regressions detected. Run matches baseline.');
      process.exit(0);
    } else {
      console.log('❌ Regressions detected:');
      for (const d of diffs) {
        console.log(`   - ${d}`);
      }
      process.exit(1);
    }
  });

// ============================================================================
// Helpers
// ============================================================================

function jsonPointerGet(obj: unknown, pointer: string): unknown {
  if (pointer === '' || pointer === '$') return obj;
  const parts = pointer.startsWith('$.')
    ? pointer.slice(2).split('.')
    : pointer.split('/').slice(1);
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const idx = Number.parseInt(part, 10);
      if (Number.isNaN(idx)) return undefined;
      current = current[idx];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

function assertionCheck(actual: unknown, op: string, expected: unknown): boolean {
  switch (op) {
    case 'exists':
      return actual !== undefined && actual !== null;
    case 'eq':
      return actual === expected;
    case 'ne':
      return actual !== expected;
    case 'gt':
      return Number(actual) > Number(expected);
    case 'gte':
      return Number(actual) >= Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'lte':
      return Number(actual) <= Number(expected);
    case 'contains':
      return Array.isArray(actual)
        ? actual.includes(expected)
        : String(actual).includes(String(expected));
    case 'matches':
      return new RegExp(String(expected)).test(String(actual));
    default:
      return false;
  }
}

// Parse and run
program.parseAsync(process.argv).catch(err => {
  console.error(err);
  process.exit(1);
});
