# ADR-003: Platform object trap — never serialize, always read fields

**Status:** Accepted
**Date:** 2026-12-08

## Context

Chrome 160 (spec PR #348) changed `getTools()` to return `Tool` instances that
are *platform objects*, not plain dictionaries:

- `JSON.stringify(tool)` returns `"{}"`
- `{ ...tool }` copies nothing
- `structuredClone(tool)` throws
- `Object.keys(tool).length === 0`
- Yet `tool.name`, `tool.inputSchema`, etc. are readable.

Pre-155 builds also return `inputSchema` as a stringified JSON document instead
of an object. Pre-160, `annotations` is an object; from 160 on it is `null`
when the page registered none — `null` means "all four hints are `false`".

## Decision

`@webmcp-check/spec/src/normalize.ts` is the **only** place that touches a raw
tool value. It:

1. Reads fields individually via property access (`tool.name`), never
   `Object.keys`, never spread, never `JSON.stringify`.
2. Detects the platform object via `Object.keys(tool).length === 0` while
   named fields are readable (`looksLikePlatformObject()`).
3. Accepts both `object` and stringified `inputSchema`/`outputSchema`, records
   the encoding provenance (`object` | `stringified` | `absent` | `other`).
4. Normalizes `null` annotations to `null` (meaning all-false), and records
   `legacyWindowPresent` for pre-160 `window` field.
5. Returns a plain `DiscoveredTool` that the rest of the product can safely
   serialize, diff, and report on.

The adapter sends a plain snapshot across the Playwright boundary (via
`page.evaluate(() => JSON.stringify(tools))` **after** the page has already
read fields individually). The raw `Tool` objects never cross the process
boundary.

## Consequences

- No other module in the monorepo calls `JSON.stringify` on a tool or spreads
  one. `normalizeTool()` is the hard boundary.
- The version matrix (`CHROME_VERSION_MATRIX`) documents exactly when the
  behaviour changed; `changesSince(version)` tells the report which quirks
  apply to the page's Chrome build.
- Tests cover: platform object, stringified schema, null annotations, null
  schemas, broken entries.