/**
 * Runtime capability detection and the Chrome version matrix.
 *
 * `docs/webmcp-reference.md` holds the same matrix with sources. Both must be
 * updated together — `pnpm verify:protocol` fails the build when they drift.
 */

import type { Capabilities, RuntimeMode } from './types'

export interface VersionChange {
  /** Chrome milestone that introduced the change. */
  version: string
  /** One-line summary. */
  change: string
  /** What it changes for a page that wants to interoperate. */
  impact: string
  /** Where we verified it. */
  source: string
}

/**
 * Chrome release notes that change the shape of the API a page exposes.
 * Ordered oldest first; the newest entry is what we test against.
 */
export const CHROME_VERSION_MATRIX: readonly VersionChange[] = [
  {
    version: '147',
    change: 'provideContext() / clearContext() removed',
    impact: 'Pages that replaced the whole tool set at once must register tools individually.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates',
  },
  {
    version: '148',
    change: 'unregisterTool() → AbortSignal',
    impact: 'Unregistration is per-registration controller. Nothing else can remove a tool.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates',
  },
  {
    version: '150',
    change: 'navigator.modelContext deprecated (removed 152)',
    impact: 'Feature detection must look at document.modelContext only.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates',
  },
  {
    version: '151',
    change: 'registerTool() returns a Promise',
    impact: 'Registration is async; unhandled rejections hide registration failures.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates',
  },
  {
    version: '153',
    change: 'execute(input, { signal }); unregistering no longer cancels in-flight',
    impact: 'Cancellation reaches page code, and code that relied on unregistering as a kill switch breaks.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates',
  },
  {
    version: '154',
    change: 'consequentialHint added',
    impact: 'A page cannot mark a tool consequential on older builds; treat absence as unknown, not safe.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates',
  },
  {
    version: '155',
    change: 'executeTool() takes object; getTools() returns inputSchema as object',
    impact: 'Pre-155 builds return a stringified schema. Discovery must accept both forms.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates',
  },
  {
    version: '156',
    change: 'toolactivated / toolcancel moved from window to document.modelContext',
    impact: 'Event listeners attached to window silently stop firing.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates',
  },
  {
    version: '159',
    change: 'Optional outputSchema on registerTool()',
    impact: 'Output contracts are available but rare; absence is no longer a defect.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates',
  },
  {
    version: '160',
    change: 'getTools() returns Tool platform objects; window → source; empty schemas/annotations are null; waitForToolsUntil() added',
    impact:
      'Tool objects can no longer be JSON.stringify-ed, spread, or structuredClone-ed. ' +
      'Read fields individually. Absent schemas/annotations come back as null, not undefined.',
    source: 'developer.chrome.com/docs/ai/webmcp/updates (spec PR #348)',
  },
]

/** Markers a polyfill commonly leaves on the registry. */
export const POLYFILL_MARKERS = ['__webmcpPolyfill', '__isWebMCPPolyfill', 'polyfilled'] as const

/**
 * Decide how the page actually exposes tools.
 *
 * The distinction is the point: a polyfill run is *not* a native
 * interoperability claim, and reporting it as one would be a false result.
 */
export function detectMode(caps: Capabilities): RuntimeMode {
  if (!caps.hasModelContext) return 'unsupported'
  if (caps.looksLikePolyfill) return 'polyfill'
  if (caps.hasGetTools && caps.hasExecuteTool) return 'native'
  // A context that exists but cannot list or run anything is not usable.
  return 'unsupported'
}

/**
 * True when the value looks like a Chrome-160+ platform object rather than a
 * plain dictionary: no enumerable own keys, yet named fields are readable.
 */
export function looksLikePlatformObject(tool: unknown): boolean {
  if (typeof tool !== 'object' || tool === null) return false
  let keys: string[] = []
  try {
    keys = Object.keys(tool)
  } catch {
    return false
  }
  if (keys.length > 0) return false
  try {
    return typeof (tool as { name?: unknown }).name === 'string'
  } catch {
    return false
  }
}

/** Parse a Chromium version string such as "Chromium 160.0.7000.1". */
export function parseChromiumVersion(userAgent: string | undefined): string | undefined {
  if (!userAgent) return undefined
  const match = /(?:Chrome|Chromium)\/(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(userAgent)
  if (!match) return undefined
  return [match[1], match[2] ?? '0', match[3] ?? '0'].join('.')
}

/** Newest matrix entry whose milestone the given version is at least. */
export function changesSince(version: string | undefined): readonly VersionChange[] {
  if (!version) return []
  const major = Number.parseInt(version.split('.')[0] ?? '', 10)
  if (Number.isNaN(major)) return []
  return CHROME_VERSION_MATRIX.filter((entry) => {
    const milestone = Number.parseInt(entry.version, 10)
    return !Number.isNaN(milestone) && major < milestone
  })
}