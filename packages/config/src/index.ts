import { z } from 'zod';
import { FindingCode, finding } from '@webmcp-check/core';
import type { Finding, Journey, JourneyStep } from '@webmcp-check/core';
import { parse as parseYaml } from 'yaml';

const MAX_CONFIG_BYTES = 256 * 1024;
const MAX_JOURNEY_STEPS = 200;
const MAX_JOURNEYS = 100;

const operators = [
  'exists', 'notExists', 'equals', 'notEquals', 'contains', 'matches',
  'greaterThan', 'lessThan', 'lengthEquals', 'isTrue', 'isFalse',
] as const;

const runtimeModeSchema = z.enum(['native-required', 'polyfill-allowed', 'source-only']);

const policySchema = z.object({
  execution: z.enum(['discover-only', 'read-only']).default('read-only'),
  allowedOrigins: z.array(z.string().min(1).max(512)).max(64).default([]),
  allowConsequential: z.literal(false).default(false),
  allowUnknownMutationRisk: z.boolean().default(false),
  captureScreenshots: z.boolean().default(false),
  redact: z.array(z.string().min(1).max(128)).max(64).default([]),
}).strict();

const runtimeSchema = z.object({
  mode: runtimeModeSchema,
  browser: z.enum(['chromium']).default('chromium'),
  timeoutMs: z.number().int().min(1000).max(120_000).default(15_000),
  navigationTimeoutMs: z.number().int().min(1000).max(120_000).default(20_000),
}).strict();

const projectSchema = z.object({
  name: z.string().min(1).max(128),
  baseUrl: z.string().min(1).max(2048),
}).strict();

const stepSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('goto'), url: z.string().min(1).max(2048), timeoutMs: z.number().int().min(1000).max(120_000).optional() }).strict(),
  z.object({ action: z.literal('waitForTools'), timeoutMs: z.number().int().min(1000).max(120_000).optional(), minCount: z.number().int().min(0).max(1000).optional() }).strict(),
  z.object({ action: z.literal('assertToolExists'), tool: z.string().min(1).max(256) }).strict(),
  z.object({ action: z.literal('callTool'), tool: z.string().min(1).max(256), input: z.unknown().optional(), saveAs: z.string().min(1).max(128).optional(), timeoutMs: z.number().int().min(1000).max(120_000).optional() }).strict(),
  z.object({ action: z.literal('assertToolResult'), from: z.string().min(1).max(128), path: z.string().max(512).optional(), operator: z.enum(operators), expected: z.unknown().optional() }).strict(),
  z.object({ action: z.literal('assertUrl'), expected: z.string().min(1).max(2048), operator: z.enum(['equals', 'contains', 'matches']).default('contains') }).strict(),
  z.object({ action: z.literal('assertText'), text: z.string().min(1).max(1024) }).strict(),
  z.object({ action: z.literal('assertVisible'), text: z.string().min(1).max(1024) }).strict(),
  z.object({ action: z.literal('screenshot'), name: z.string().min(1).max(128).optional() }).strict(),
  z.object({ action: z.literal('end') }).strict(),
]);

const journeySchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(256),
  description: z.string().max(2048).optional(),
  startUrl: z.string().max(2048).optional(),
  steps: z.array(stepSchema).min(1).max(MAX_JOURNEY_STEPS),
}).strict();

const configSchema = z.object({
  version: z.literal(1),
  project: projectSchema,
  runtime: runtimeSchema,
  policy: policySchema,
  journeys: z.array(journeySchema).max(MAX_JOURNEYS).default([]),
}).strict();

export interface ProjectConfig {
  version: 1;
  project: { name: string; baseUrl: string };
  runtime: {
    mode: 'native-required' | 'polyfill-allowed' | 'source-only';
    browser: 'chromium';
    timeoutMs: number;
    navigationTimeoutMs: number;
  };
  policy: {
    execution: 'discover-only' | 'read-only';
    allowedOrigins: string[];
    allowConsequential: false;
    allowUnknownMutationRisk: boolean;
    captureScreenshots: boolean;
    redact: string[];
  };
  journeys: Journey[];
}
export type ConfigPolicy = z.infer<typeof policySchema>;
export type ConfigRuntime = z.infer<typeof runtimeSchema>;

export interface ParseResult<T> {
  value?: T;
  findings: Finding[];
}

type ParsedJourney = z.infer<typeof journeySchema>;

/** Narrow Zod's `| undefined` optionals to the shared Journey contract. */
export function normalizeJourney(value: ParsedJourney): Journey {
  return {
    id: value.id,
    name: value.name,
    steps: value.steps.map((step): JourneyStep => {
      switch (step.action) {
        case 'goto':
          return step.timeoutMs === undefined ? { action: 'goto', url: step.url } : { action: 'goto', url: step.url, timeoutMs: step.timeoutMs };
        case 'waitForTools': {
          const base = { action: 'waitForTools' as const };
          const withTimeout = step.timeoutMs === undefined ? base : { ...base, timeoutMs: step.timeoutMs };
          return step.minCount === undefined ? withTimeout : { ...withTimeout, minCount: step.minCount };
        }
        case 'assertToolExists':
          return { action: 'assertToolExists', tool: step.tool };
        case 'callTool': {
          const base = { action: 'callTool' as const, tool: step.tool };
          const withInput = step.input === undefined ? base : { ...base, input: step.input };
          const withSave = step.saveAs === undefined ? withInput : { ...withInput, saveAs: step.saveAs };
          return step.timeoutMs === undefined ? withSave : { ...withSave, timeoutMs: step.timeoutMs };
        }
        case 'assertToolResult': {
          const base = { action: 'assertToolResult' as const, from: step.from, operator: step.operator };
          const withPath = step.path === undefined ? base : { ...base, path: step.path };
          return step.expected === undefined ? withPath : { ...withPath, expected: step.expected };
        }
        case 'assertUrl':
          return { action: 'assertUrl', expected: step.expected, operator: step.operator };
        case 'assertText':
          return { action: 'assertText', text: step.text };
        case 'assertVisible':
          return { action: 'assertVisible', text: step.text };
        case 'screenshot':
          return step.name === undefined ? { action: 'screenshot' } : { action: 'screenshot', name: step.name };
        case 'end':
          return { action: 'end' };
      }
    }),
    ...(value.description === undefined ? {} : { description: value.description }),
    ...(value.startUrl === undefined ? {} : { startUrl: value.startUrl }),
  };
}

function toProjectConfig(value: z.infer<typeof configSchema>): ProjectConfig {
  return { ...value, journeys: value.journeys.map(normalizeJourney) };
}

function parseDocument<T>(
  source: string,
  maxLength: number,
  schema: z.ZodType<T>,
  label: string,
  unknownActionCode?: string,
): ParseResult<T> {
  if (source.length > maxLength) {
    return { findings: [finding(FindingCode.CONFIG_INVALID, 'error', `${label} exceeds the ${maxLength}-character limit`, label)] };
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(source);
  } catch (error) {
    const message = error instanceof Error ? error.message.split('\n')[0] ?? 'invalid YAML' : 'invalid YAML';
    return { findings: [finding(FindingCode.CONFIG_INVALID, 'error', `${label} is not valid YAML: ${message}`, label)] };
  }

  const result = schema.safeParse(parsed);
  if (result.success) return { value: result.data, findings: [] };

  const findings: Finding[] = result.error.issues.slice(0, 50).map((issue) => {
    const path = issue.path.length ? `/${issue.path.map((part) => String(part)).join('/')}` : '';
    const location = `${label}${path}`;
    const code = unknownActionCode && issue.code === 'invalid_union' && issue.message.includes('action')
      ? unknownActionCode
      : label === 'journey' ? FindingCode.JOURNEY_INVALID : FindingCode.CONFIG_INVALID;
    return finding(code, 'error', issue.message, location);
  });

  // RFC 9.1: an unknown step must fail validation, never be silently ignored.
  if (unknownActionCode && parsed && typeof parsed === 'object' && 'steps' in parsed) {
    const steps = (parsed as { steps?: unknown }).steps;
    if (Array.isArray(steps)) {
      const known = ['goto', 'waitForTools', 'assertToolExists', 'callTool', 'assertToolResult', 'assertUrl', 'assertText', 'assertVisible', 'screenshot', 'end'];
      const index = steps.findIndex((step) => (
        step && typeof step === 'object' && 'action' in step
        && typeof (step as { action?: unknown }).action === 'string'
        && !known.includes((step as { action: string }).action)
      ));
      if (index >= 0) {
        return {
          findings: [finding(
            unknownActionCode,
            'error',
            'Unknown journey step action. Only the documented read-only step set is allowed.',
            `journey/steps/${index}/action`,
          )],
        };
      }
    }
  }

  return { findings };
}

/** RFC 9 / 9.1 project configuration. */
export function parseConfigYaml(source: string): ParseResult<ProjectConfig> {
  const result = parseDocument(source, MAX_CONFIG_BYTES, configSchema, 'config');
  if (result.value === undefined) return { findings: result.findings };

  const value = toProjectConfig(result.value);
  const findings = [...result.findings, ...validateConfigValue(value)];
  return findings.length ? { findings } : { value, findings: [] };
}

function validateConfigValue(value: ProjectConfig): Finding[] {
  const findings: Finding[] = [];
  const { project, policy } = value;

  let baseUrl: URL | undefined;
  try {
    baseUrl = new URL(project.baseUrl);
  } catch {
    findings.push(finding(FindingCode.CONFIG_INVALID, 'error', 'project.baseUrl must be an absolute URL', 'config/project/baseUrl'));
  }
  if (baseUrl && baseUrl.protocol !== 'https:' && baseUrl.protocol !== 'http:') {
    findings.push(finding(FindingCode.CONFIG_INVALID, 'error', 'project.baseUrl must use http or https', 'config/project/baseUrl', baseUrl.protocol));
  }

  for (const [index, origin] of policy.allowedOrigins.entries()) {
    try {
      const url = new URL(origin);
      // RFC 9.1: only exact origins are allowed - no wildcards, no paths.
      if (url.hostname.includes('*')) {
        findings.push(finding(FindingCode.CONFIG_INVALID, 'error', 'allowedOrigins entries must be exact origins; wildcard hostnames are not allowed', `config/policy/allowedOrigins/${index}`));
      } else if (url.origin !== origin.replace(/\/$/, '')) {
        findings.push(finding(FindingCode.CONFIG_INVALID, 'error', 'allowedOrigins entries must be exact origins without a path', `config/policy/allowedOrigins/${index}`));
      }
    } catch {
      findings.push(finding(FindingCode.CONFIG_INVALID, 'error', 'allowedOrigins entry is not a valid origin', `config/policy/allowedOrigins/${index}`));
    }
  }

  const ids = new Set<string>();
  for (const [index, journey] of value.journeys.entries()) {
    if (ids.has(journey.id)) {
      findings.push(finding(FindingCode.CONFIG_INVALID, 'error', 'Journey ids must be unique', `config/journeys/${index}/id`, journey.id));
    }
    ids.add(journey.id);
  }

  return findings;
}

/** RFC 9 standalone journey file. */
export function parseJourneyYaml(source: string): ParseResult<Journey> {
  const result = parseDocument(source, MAX_CONFIG_BYTES, journeySchema, 'journey', FindingCode.JOURNEY_BLOCKED_ACTION);
  if (result.value === undefined) return { findings: result.findings };
  return { value: normalizeJourney(result.value), findings: result.findings };
}

export function isJourneyStep(step: JourneyStep): boolean {
  return [
    'goto', 'waitForTools', 'assertToolExists', 'callTool', 'assertToolResult',
    'assertUrl', 'assertText', 'assertVisible', 'screenshot', 'end',
  ].includes(step.action);
}

export const starterConfigYaml = `version: 1
project:
  name: my-project
  baseUrl: https://example.com
runtime:
  mode: polyfill-allowed
  browser: chromium
  timeoutMs: 15000
  navigationTimeoutMs: 20000
policy:
  execution: read-only
  allowedOrigins:
    - https://example.com
  allowConsequential: false
  allowUnknownMutationRisk: false
  captureScreenshots: false
  redact:
    - password
    - access_token
    - authorization
journeys:
  - id: smoke
    name: Tool smoke check
    description: Assert that the page exposes the expected read-only tool.
    startUrl: /
    steps:
      - action: waitForTools
        timeoutMs: 10000
      - action: assertToolExists
        tool: search_products
      - action: assertVisible
        text: Products
`;

export const starterJourneyYaml = `id: smoke
name: Tool smoke check
description: A standalone journey file for CI.
steps:
  - action: waitForTools
    timeoutMs: 10000
  - action: assertToolExists
    tool: search_products
`;
