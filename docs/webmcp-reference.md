# WebMCP Protocol Reference (checked against primary sources)

> **Source discipline:** Every claim below traces to one of the primary sources listed at the bottom.
> `pnpm verify:protocol` fails the build when this file and `@webmcp-check/spec/src/capabilities.ts` drift.

---

## Entry point

```ts
interface Document {
  readonly modelContext?: ModelContext;
}
```

`document.modelContext` is a `SecureContext` (HTTPS only). The Permissions Policy feature `tools` defaults to `'self'`.
Cross-origin frames need `allow="tools"` on the embedding `<iframe>` and an `exposedTo` grant from the tool owner.

---

## `ModelContext` (the registry)

```ts
[(Exposed = Window), SecureContext];
interface ModelContext {
  /** Register a tool. Returns a Promise (Chrome 151+). */
  registerTool(tool: ModelContextTool, options?: RegisterToolOptions): Promise<void>;

  /** List tools visible to the caller. */
  getTools(options?: GetToolsOptions): Promise<Tool[]>;

  /** Invoke one specific tool registration. */
  executeTool(tool: Tool, input?: object, options?: ExecuteToolOptions): Promise<any>;

  /** Tell agents to wait until promise settles before reading tools (Chrome 160+). */
  waitForToolsUntil(promise: Promise<any>): Promise<void>;

  /** Fired when the registry changes. */
  ontoolchange: ((this: ModelContext, ev: Event) => any) | null;
  ontoolactivated: ((this: ModelContext, ev: ToolEvent) => any) | null;
  ontoolcancel: ((this: ModelContext, ev: ToolEvent) => any) | null;
}
```

### `ModelContextTool` — registration shape

| Field          | Type                  | Required | Notes                                                              |
| -------------- | --------------------- | -------- | ------------------------------------------------------------------ |
| `name`         | `DOMString`           | ✅       | 1–128 chars, `^[A-Za-z0-9_.-]+$`. Duplicate → `InvalidStateError`. |
| `title`        | `USVString`           |          | Human-readable display title.                                      |
| `description`  | `DOMString`           | ✅       | Non-empty. The agent's only semantic handle.                       |
| `inputSchema`  | `object`              |          | JSON Schema object. Non-object → `TypeError` at registration.      |
| `outputSchema` | `object`              |          | JSON Schema object (Chrome 159+).                                  |
| `execute`      | `ToolExecuteCallback` | ✅       | `(input, { signal }) => Promise<any>`.                             |
| `annotations`  | `ToolAnnotations`     |          | All four default `false`.                                          |

### `ToolAnnotations`

```ts
dictionary ToolAnnotations {
  readOnlyHint = false;            // only reads data, no side effects
  untrustedContentHint = false;    // output may include content the site does not control
  consequentialHint = false;       // high-stakes, irreversible, real-world action (Chrome 154+)
  debugging = false;               // developer tooling, not end users (Chrome 156+)
}
```

**Key spec fact:** all four default to `false`. "Absent" = "mutating" = the most dangerous posture.

### `RegisterToolOptions`

| Field       | Type                  | Notes                                                           |
| ----------- | --------------------- | --------------------------------------------------------------- |
| `exposedTo` | `sequence<USVString>` | Origins in the document tree allowed to see/execute this tool.  |
| `signal`    | `AbortSignal`         | Abort → unregisters _this_ registration. No `unregisterTool()`. |

### `GetToolsOptions`

| Field         | Type                  | Notes                                                                |
| ------------- | --------------------- | -------------------------------------------------------------------- |
| `fromOrigins` | `sequence<USVString>` | Query these origins in accessible frames. Default: same-origin only. |

### `ExecuteToolOptions`

| Field    | Type          | Notes                                               |
| -------- | ------------- | --------------------------------------------------- |
| `signal` | `AbortSignal` | Cancellation reaches the page's `execute` callback. |

---

## `Tool` — discovery shape (platform object since Chrome 160)

```ts
[Exposed=Window, SecureContext]
interface Tool {
  readonly attribute DOMString name;
  readonly attribute DOMString title;
  readonly attribute DOMString description;
  readonly attribute object? inputSchema;        // null when absent (160+)
  readonly attribute object? outputSchema;       // null when absent (160+)
  readonly attribute WindowProxy? source;        // `window` renamed to `source` (160+)
  readonly attribute USVString origin;
  readonly attribute object? annotations;        // null when absent (160+)
}
```

**CRITICAL — platform object behaviour (Chrome 160+, spec PR #348):**

- `JSON.stringify(tool)` returns `"{}"`
- `{ ...tool }` copies nothing
- `structuredClone(tool)` throws
- `Object.keys(tool).length === 0`
- Fields **must** be read individually: `tool.name`, `tool.inputSchema`, …

---

## Version matrix (Chrome milestones that change the surface)

| Milestone | Change                                                                                                                               | Impact for a page / checker                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 147       | `provideContext()` / `clearContext()` removed                                                                                        | Must register tools individually.                                                 |
| 148       | `unregisterTool()` → AbortSignal                                                                                                     | Unregistration is per-registration controller.                                    |
| 150       | `navigator.modelContext` deprecated (removed 152)                                                                                    | Feature detection on `document.modelContext` only.                                |
| 151       | `registerTool()` returns a `Promise`                                                                                                 | Async registration; unhandled rejections hide failures.                           |
| 153       | `execute(input, { signal })`; unregistering no longer cancels in-flight                                                              | Cancellation reaches page code; old "unregister as kill switch" breaks.           |
| 154       | `consequentialHint` added                                                                                                            | Pre-154: cannot mark consequential; treat absence as unknown, not safe.           |
| 155       | `executeTool()` takes object; `getTools()` returns `inputSchema` as object                                                           | Pre-155: stringified schema in `getTools()`. Discovery must accept both.          |
| 156       | `toolactivated` / `toolcancel` moved from `window` to `document.modelContext`                                                        | `window` listeners silently stop.                                                 |
| 159       | Optional `outputSchema` on `registerTool()`                                                                                          | Absence is no longer a defect.                                                    |
| 160       | `getTools()` returns `Tool` platform objects; `window` → `source`; empty schemas/annotations are `null`; `waitForToolsUntil()` added | **Platform object trap** — cannot serialize, spread, or clone. Read individually. |

---

## Declarative API (HTML form markup)

```html
<form toolname="search_products" tooldescription="Search the catalog.">
  <input name="query" toolparamdescription="Keyword to search for." />
  <select name="category" toolparamdescription="Category filter.">
    <option value="all">All</option>
  </select>
</form>
```

- `toolname` (required): same grammar as `ModelContextTool.name`.
- `tooldescription` (required): natural language description.
- `toolparamdescription` (optional): per-field description in the generated schema.
- `toolautosubmit` (optional): without it, the agent fills the form and the _user_ clicks submit.

**Discovery:** the checker reads this markup from the HTML source without a browser (`source-only` mode). It is a
legitimate but limited surface.

---

## Permissions & cross-origin

- `Permissions-Policy: tools=()` → disables WebMCP for the document and all frames inside it, before any script runs.
- `exposedTo` (on registration) + `fromOrigins` (on `getTools()`) must both grant the cross-origin path. One-sided
  grants are ignored.
- Secure context required (HTTPS). Localhost counts as secure for dev.

---

## Chrome testing flag

```bash
--enable-features=WebMCPTesting
```

Playwright can launch Chromium with this flag (`launchOptions: { args: ['--enable-features=WebMCPTesting'] }`) and run
against the _real_ implementation. No stubbing needed. The `examples/fixture-site/` in this repo uses this for
integration tests.

---

## Primary sources (checked 2026-12-08)

1. **W3C Web Machine Learning CG — WebMCP Draft Community Group Report**  
   https://webmachinelearning.github.io/webmcp/

2. **Chrome for Developers — WebMCP API updates** (per-version changelog)  
   https://developer.chrome.com/docs/ai/webmcp/updates

3. **Chrome for Developers — Agentic JavaScript Tools** (IDL + field tables)  
   https://developer.chrome.com/docs/modern-web-guidance/guides/webmcp/agentic-javascript-tools

4. **Chrome for Developers — WebMCP (English)**  
   https://developer.chrome.com/docs/ai/webmcp

5. **Chrome for Developers — Securing WebMCP tools**  
   https://developer.chrome.com/docs/ai/webmcp/secure-tools

6. **Chrome for Developers — Declarative API**  
   https://developer.chrome.com/docs/ai/webmcp/declarative-api

> The draft is explicitly **not a W3C Standard** and has no cross-browser guarantee. `webmcp-check` tests the surface as
> implemented in Chromium.
