/**
 * Shared contract types for WebMCP.so.
 *
 * These types are the stable internal model. Browser-specific values are normalized
 * by `@webmcp-check/browser-adapter` before they reach this layer, so no module in
 * `core` may depend on browser globals.
 */

/** RFC 15.1 compatibility modes. Results from different modes are never merged. */
export type RuntimeMode = 'native' | 'polyfill' | 'source-only' | 'unsupported';

export type Severity = 'info' | 'warning' | 'error';

/** RFC 8.2 / 8.5 finding shape: stable code, severity, location, evidence, fix. */
export interface Finding {
  code: string;
  severity: Severity;
  message: string;
  /** Stable pointer to the offending value, e.g. `/tools/search_products/inputSchema/properties/query`. */
  location: string;
  evidence?: string;
  /** Actionable remediation hint. */
  fix?: string;
}

/** RFC 8.2 annotations surfaced by the current WebMCP draft. */
export interface ToolAnnotations {
  readOnlyHint?: boolean;
  untrustedContentHint?: boolean;
  consequentialHint?: boolean;
  debugging?: boolean;
  /** Unknown annotation keys are preserved rather than dropped. */
  extra?: Record<string, unknown>;
}

export type ToolSource = 'model-context' | 'declarative-form';

/** RFC 8.1 normalized tool metadata. */
export interface ToolDescriptor {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  outputSchema?: unknown;
  annotations?: ToolAnnotations;
  source: ToolSource;
  /** Where the tool was found, including the frame origin when available. */
  location: string;
  /** Frame origin that owns the tool. Tools from different frames are never merged. */
  origin?: string;
}

/** RFC 8.1 declarative HTML form discovery. */
export interface DeclarativeForm {
  toolName: string;
  description?: string;
  method?: string;
  action?: string;
  fields: DeclarativeField[];
  location: string;
}

export interface DeclarativeField {
  name: string;
  type: string;
  required: boolean;
  description?: string;
}

export interface BrowserInfo {
  name: string;
  version: string;
  userAgent?: string;
}

export interface TargetInfo {
  /** The URL the user explicitly asked for. */
  requestedUrl: string;
  /** The URL the browser actually landed on. */
  finalUrl: string;
  origin: string;
  title?: string;
  httpStatus?: number;
}

/** RFC 12.4 report metadata. */
export interface ReportMetadata {
  reportSchemaVersion: number;
  runnerVersion: string;
  adapterVersion: string;
  browserName: string;
  browserVersion: string;
  runtimeMode: RuntimeMode;
  startedAt: string;
  completedAt: string;
  targetOrigin: string;
}

/** RFC 9 assertion operators. Deterministic and documented; never arbitrary code. */
export type AssertionOperator =
  | 'exists'
  | 'notExists'
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'matches'
  | 'greaterThan'
  | 'lessThan'
  | 'lengthEquals'
  | 'isTrue'
  | 'isFalse';

/** RFC 9.2 journey steps. */
export type JourneyStep =
  | { action: 'goto'; url: string; timeoutMs?: number }
  | { action: 'waitForTools'; timeoutMs?: number; minCount?: number }
  | { action: 'assertToolExists'; tool: string }
  | { action: 'callTool'; tool: string; input?: unknown; saveAs?: string; timeoutMs?: number }
  | { action: 'assertToolResult'; from: string; path?: string; operator: AssertionOperator; expected?: unknown }
  | { action: 'assertUrl'; expected: string; operator?: 'equals' | 'contains' | 'matches' }
  | { action: 'assertText'; text: string }
  | { action: 'assertVisible'; text: string }
  | { action: 'screenshot'; name?: string }
  | { action: 'end' };

export interface Journey {
  id: string;
  name: string;
  description?: string;
  startUrl?: string;
  steps: JourneyStep[];
}

export type StepStatus = 'passed' | 'failed' | 'blocked_by_policy' | 'skipped' | 'errored';

export interface StepResult {
  index: number;
  action: JourneyStep['action'];
  status: StepStatus;
  message: string;
  location: string;
  durationMs: number;
  evidence?: string;
}

/** RFC 8.4 FR-JRN-006: a successful tool call and a successful journey are separate outcomes. */
export interface JourneyResult {
  id: string;
  name: string;
  status: 'passed' | 'failed' | 'blocked_by_policy' | 'errored';
  durationMs: number;
  steps: StepResult[];
  /** Number of tools that were actually invoked during this journey. */
  toolCalls: number;
}

export interface ToolCallRecord {
  tool: string;
  /** Redacted input echoed into the report. */
  input?: unknown;
  /** Redacted result summary. */
  resultSummary?: string;
  durationMs: number;
  status: 'succeeded' | 'failed' | 'blocked_by_policy';
  error?: string;
}

/** RFC 12.4 local report. */
export interface RunReport {
  reportSchemaVersion: number;
  runnerVersion: string;
  adapterVersion: string;
  browserName: string;
  browserVersion: string;
  runtimeMode: RuntimeMode;
  startedAt: string;
  completedAt: string;
  targetOrigin: string;
  command: 'doctor' | 'scan' | 'validate' | 'test' | 'compare';
  target?: TargetInfo;
  browser?: BrowserInfo;
  status: 'passed' | 'warning' | 'failed';
  tools: ToolDescriptor[];
  declarativeForms: DeclarativeForm[];
  findings: Finding[];
  journeyResults: JourneyResult[];
  toolCalls: ToolCallRecord[];
  summary: {
    tools: number;
    findingsBySeverity: Record<Severity, number>;
    journeysPassed: number;
    journeysFailed: number;
    journeysBlocked: number;
    checks: number;
    checksPassed: number;
    checksFailed: number;
  };
  /** Unknown API fields are preserved here instead of being silently dropped (RFC 11.5). */
  rawMetadata?: Record<string, unknown>;
}

/** RFC 8.1 discovery result. */
export interface DiscoveryResult {
  mode: RuntimeMode;
  target: TargetInfo;
  browser: BrowserInfo;
  tools: ToolDescriptor[];
  declarativeForms: DeclarativeForm[];
  findings: Finding[];
  /** Capability probe details for the compatibility matrix. */
  capabilities: {
    hasModelContext: boolean;
    hasGetTools: boolean;
    hasExecuteTool: boolean;
    hasRegisterTool: boolean;
    hasWaitForToolsUntil: boolean;
    /** Detected polyfill marker, when the page ships one. */
    polyfill?: string;
  };
}
