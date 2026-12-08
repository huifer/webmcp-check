/**
 * `@webmcp-check/report` — artifact generation.
 *
 * Pure functions: redaction, report.json/.html/junit.xml/snapshot/findings.
 * No I/O except the `writeRunArtifacts` convenience.
 */

export * from './report'

export type {
  Report,
  RunMetadata,
  JourneyResult,
} from './report'