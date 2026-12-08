/**
 * Configuration types for webmcp-check.yaml
 */

export interface Config {
  /** Output directory for run artifacts (default: .webmcp-check/runs) */
  runDir?: string
  /** Tools explicitly allowed to execute despite mutating risk */
  allowedTools?: string[]
  /** Custom secret patterns for redaction */
  redact?: string[]
  /** Journeys for `test` command */
  journeys?: Record<string, JourneyConfig>
  /** Default launch args for Playwright */
  launchArgs?: string[]
  /** Network wait strategy */
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle'
  /** Extra wait for late registrations (ms) */
  settleWaitMs?: number
}

export interface JourneyConfig {
  /** Journey steps */
  steps: JourneyStep[]
}

export interface JourneyStep {
  /** Tool name to call */
  tool: string
  /** Input arguments for the tool */
  input: Record<string, unknown>
  /** Expected assertions */
  expect?: Expectation[]
}

export interface Expectation {
  /** JSON Pointer path in the result */
  path: string
  /** Operation: exists, eq, ne, gt, gte, lt, lte, contains, matches */
  op: 'exists' | 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'matches'
  /** Expected value (for eq, ne, gt, gte, lt, lte, contains, matches) */
  value?: unknown
}

/** Default configuration values */
export const DEFAULT_CONFIG: Required<Config> = {
  runDir: '.webmcp-check/runs',
  allowedTools: [],
  redact: [],
  journeys: {},
  launchArgs: ['--enable-features=WebMCPTesting'],
  waitUntil: 'networkidle',
  settleWaitMs: 800,
}

/** Load and merge config from file with defaults */
export async function loadConfig(configPath: string): Promise<Config> {
  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const yaml = await import('yaml')

  try {
    const content = await fs.readFile(configPath, 'utf8')
    const parsed = yaml.parse(content) as Config
    return { ...DEFAULT_CONFIG, ...parsed }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return DEFAULT_CONFIG
    }
    throw err
  }
}

/** Find config file starting from cwd and walking up */
export async function findConfig(startDir: string): Promise<string | null> {
  const fs = await import('node:fs/promises')
  const path = await import('node:path')

  let dir = startDir
  while (true) {
    const configPath = path.join(dir, 'webmcp-check.yaml')
    try {
      await fs.access(configPath)
      return configPath
    } catch {
      const parent = path.dirname(dir)
      if (parent === dir) return null
      dir = parent
    }
  }
}