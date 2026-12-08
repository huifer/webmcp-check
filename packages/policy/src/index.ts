/**
 * `@webmcp-check/policy` — execution safety gate.
 *
 * Pure logic, zero I/O. Decides which tools may be executed based on
 * the risk triage from `@webmcp-check/spec` and the user's `allowedTools` config.
 */

export * from './policy'

export type {
  PolicyConfig,
  ExecutionDecision,
} from './policy'