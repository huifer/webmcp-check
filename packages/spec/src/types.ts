/**
 * Type model for the WebMCP browser API, transcribed from the primary sources:
 *
 * - W3C Web Machine Learning CG — WebMCP Draft Community Group Report
 *   https://webmachinelearning.github.io/webmcp/
 * - Chrome for Developers — WebMCP API updates (per-version changelog)
 *   https://developer.chrome.com/docs/ai/webmcp/updates
 * - Chrome for Developers — Agentic JavaScript Tools (IDL + field tables)
 *
 * See `docs/webmcp-reference.md` in this repository for the checked-in summary
 * and for the exact claims each type encodes.
 *
 * IMPORTANT — platform object (Chrome 160+, spec PR #348):
 * `getTools()` returns `Tool` instances that are *platform objects*, not plain
 * dictionaries. `JSON.stringify(tool)` returns `"{}"`, `{ ...tool }` copies
 * nothing, and `structuredClone(tool)` throws. Always read fields individually
 * (`tool.name`, `tool.inputSchema`, …). `normalizeTool()` in `./normalize` does
 * exactly that, so no other module in this package should touch a raw tool.
 */

/** A JSON Schema value as it arrives from the page. Deliberately loose. */
export type JsonSchema = Record<string, unknown>

/**
 * Tool annotations. All four default to `false` per the spec — including when
 * `annotations` is absent entirely. "Absent" therefore means "mutating",
 * which is the single most consequential fact a checker must encode.
 */
export interface ToolAnnotations {
  /** Only reads data; changes nothing. */
  readOnlyHint?: boolean
  /** Output may include content the site does not control (injection signal). */
  untrustedContentHint?: boolean
  /** High-stakes, irreversible, or real-world action. */
  consequentialHint?: boolean
  /** Meant for debugging and developer tooling, not end users (Chrome 156+). */
  debugging?: boolean
}

/** The registration shape: what a page passes to `registerTool()`. */
export interface ModelContextTool {
  /** 1–128 chars, `^[A-Za-z0-9_.-]+$`, unique per page. */
  name: string
  /** Human-readable display title (spec: `USVString`, optional). */
  title?: string
  /** Required, non-empty. The agent's only semantic handle on the tool. */
  description: string
  /** JSON Schema object for the input argument. */
  inputSchema?: JsonSchema
  /** JSON Schema object for the return value (Chrome 159+). */
  outputSchema?: JsonSchema
  annotations?: ToolAnnotations
}

/** Options accepted by `registerTool(tool, options)`. */
export interface RegisterToolOptions {
  /** Origins in the document tree allowed to discover/execute this tool. */
  exposedTo?: string[]
  /** Aborting this signal unregisters the tool. No `unregisterTool()`. */
  signal?: AbortSignal
}

/** Options accepted by `getTools(options)`. */
export interface GetToolsOptions {
  /** Query these origins in accessible frames; default is same-origin only. */
  fromOrigins?: string[]
  outputSchema?: boolean
}

/** The discovery shape: what `getTools()` returns (normalized). */
export interface DiscoveredTool {
  name: string
  title?: string
  description: string
  /** `null` when the page registered no schema (Chrome 160+ reports null). */
  inputSchema: JsonSchema | null
  /** `null` when absent. */
  outputSchema: JsonSchema | null
  /** `null` when absent — meaning all four hints are `false`. */
  annotations: ToolAnnotations | null
  /** Origin of the document that owns the registration, when reported. */
  origin?: string
}

/** How the tool surface is actually reachable on the page under test. */
export type RuntimeMode =
  /** The browser ships the API (flag / origin trial). Real interop claim. */
  | 'native'
  /** A page-supplied or library polyfill implements it. Not an interop claim. */
  | 'polyfill'
  /** No API at all: only declarative form markup can be read from source. */
  | 'source-only'
  /** Neither an API nor declarative markup was found. */
  | 'unsupported'

/** Feature-detection snapshot taken inside the page. */
export interface Capabilities {
  hasModelContext: boolean
  hasGetTools: boolean
  hasExecuteTool: boolean
  hasRegisterTool: boolean
  hasWaitForToolsUntil: boolean
  hasToolChangeEvent: boolean
  /** `window.isSecureContext` — WebMCP requires a secure context. */
  secureContext: boolean
  chromiumVersion?: string
  /** Full User-Agent string from the page. */
  userAgent?: string
  /** True when the registry looks like a polyfill rather than the platform. */
  looksLikePolyfill: boolean
}

/** Severity of a contract finding. */
export type Severity = 'error' | 'warning' | 'info'

/** A single contract problem found on the tool surface. */
export interface Finding {
  /** Stable machine-readable code, e.g. `TOOL_NAME_INVALID`. */
  code: string
  severity: Severity
  /** Tool the finding belongs to (`null` for page-level findings). */
  tool: string | null
  /** Human-readable explanation, one sentence. */
  message: string
  /** Why it matters to an agent, when not obvious. */
  rationale?: string
  /** Concrete fix, when there is one. */
  suggestion?: string
}