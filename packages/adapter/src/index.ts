/**
 * `@webmcp-check/adapter` — in-page discovery probe.
 *
 * Orchestrates Playwright to:
 * 1. Load the page with WebMCP testing flag
 * 2. Feature-detect capabilities (native vs polyfill)
 * 3. Extract tool surface (survives Chrome 160 platform object trap)
 * 4. Scan declarative markup (in-page + source fallback)
 * 5. Check Permissions-Policy
 * 6. Decide the runtime mode (native / polyfill / source-only / unsupported)
 *
 * Pure orchestration — no file I/O, no config parsing, no report generation.
 * Returns a plain `DiscoveryResult` that the CLI turns into artifacts.
 */

export * from './probes'
export * from './declarative'
export * from './mode'
export * from './discovery'

export type {
  DiscoveryConfig,
  DiscoveryResult,
} from './discovery'

export type {
  DeclarativeTool,
} from './declarative'