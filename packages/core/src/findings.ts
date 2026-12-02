import type { Severity } from './types.js';

/**
 * Stable finding codes. The numeric suffix is part of the public contract:
 * findings are referenced from reports, CI gates, and documentation.
 */
export const FindingCode = {
  INVALID_URL: 'WMCP-URL-001',
  BLOCKED_ORIGIN: 'WMCP-SEC-001',
  NAVIGATION_FAILED: 'WMCP-BROWSER-001',
  NAVIGATION_TIMEOUT: 'WMCP-BROWSER-002',
  MODE_UNSUPPORTED: 'WMCP-BROWSER-003',
  DISCOVERY_EMPTY: 'WMCP-DISCOVERY-001',
  DISCOVERY_PARTIAL: 'WMCP-DISCOVERY-002',
  TOOL_NAME_MISSING: 'WMCP-TOOL-001',
  TOOL_NAME_INVALID: 'WMCP-TOOL-002',
  TOOL_NAME_PLACEHOLDER: 'WMCP-TOOL-003',
  TOOL_DESCRIPTION_MISSING: 'WMCP-TOOL-004',
  TOOL_DESCRIPTION_WEAK: 'WMCP-TOOL-005',
  TOOL_ANNOTATION_UNKNOWN: 'WMCP-TOOL-006',
  TOOL_ANNOTATION_MISMATCH: 'WMCP-TOOL-007',
  TOOL_ORIGIN_MISSING: 'WMCP-TOOL-008',
  SCHEMA_INVALID: 'WMCP-SCHEMA-001',
  SCHEMA_UNSAFE: 'WMCP-SCHEMA-002',
  SCHEMA_PARAM_DESCRIPTION_MISSING: 'WMCP-SCHEMA-003',
  EXEC_BLOCKED_CONSEQUENTIAL: 'WMCP-EXEC-001',
  EXEC_BLOCKED_UNKNOWN_RISK: 'WMCP-EXEC-002',
  EXEC_BLOCKED_WRITE_LIKE: 'WMCP-EXEC-003',
  EXEC_BLOCKED_ORIGIN: 'WMCP-EXEC-004',
  EXEC_BLOCKED_SCHEMA: 'WMCP-EXEC-005',
  EXEC_TIMEOUT: 'WMCP-EXEC-006',
  EXEC_FAILED: 'WMCP-EXEC-007',
  JOURNEY_INVALID: 'WMCP-JOURNEY-001',
  JOURNEY_BLOCKED_ACTION: 'WMCP-JOURNEY-002',
  JOURNEY_ASSERTION_FAILED: 'WMCP-JOURNEY-003',
  JOURNEY_STEP_FAILED: 'WMCP-JOURNEY-004',
  CONFIG_INVALID: 'WMCP-CONFIG-001',
  PATH_BLOCKED: 'WMCP-IO-001',
  DOCTOR_WARNING: 'WMCP-DOCTOR-001',
  BASELINE_DIFF: 'WMCP-DIFF-001',
} as const;

export type FindingCodeValue = (typeof FindingCode)[keyof typeof FindingCode];

export interface FindingInput {
  code: string;
  severity: Severity;
  message: string;
  location: string;
  evidence?: string;
  fix?: string;
}

export function finding(
  code: string,
  severity: Severity,
  message: string,
  location: string,
  evidence?: string,
  fix?: string,
): FindingInput {
  return {
    code,
    severity,
    message,
    location,
    ...(evidence === undefined ? {} : { evidence }),
    ...(fix === undefined ? {} : { fix }),
  };
}

export function compareFindings(a: FindingInput, b: FindingInput): number {
  return (
    a.code.localeCompare(b.code) ||
    a.location.localeCompare(b.location) ||
    a.message.localeCompare(b.message)
  );
}

/** RFC 10.3 exit codes. */
export const ExitCode = {
  OK: 0,
  ASSERTION_FAILED: 1,
  INVALID_CONFIG: 2,
  RUNTIME_FAILED: 3,
  MODE_UNAVAILABLE: 4,
  BLOCKED_BY_POLICY: 5,
  INTERNAL_ERROR: 6,
} as const;

export type ExitCodeValue = (typeof ExitCode)[keyof typeof ExitCode];
