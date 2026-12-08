# ADR-004: Four runtime modes — never mix in output

**Status:** Accepted
**Date:** 2026-12-08

## Context

A page may expose tools via:

1. Native `document.modelContext` (flag / origin trial).
2. A page-supplied or library polyfill that implements the same surface in JS.
3. Declarative `<form toolname=…>` markup only (no API at all).
4. Nothing detectable.

Each mode carries a different interoperability claim. Conflating them would
produce false confidence: a polyfill run is not a cross-browser guarantee; a
source-only scan cannot execute anything.

## Decision

`scan` reports **exactly one** `RuntimeMode`:

| Mode | Detection | Interop claim |
|------|-----------|---------------|
| `native` | `document.modelContext` exists, `getTools`/`executeTool` present, not a polyfill | ✅ Yes — this Chromium build speaks the protocol. |
| `polyfill` | `document.modelContext` exists but has known polyfill markers (`__webmcpPolyfill`, `__isWebMCPPolyfill`, `polyfilled`) or the registry is plain-objects-everywhere | ❌ No — page-specific shim. |
| `source-only` | No `modelContext` OR it exists but has no `getTools`/`executeTool`; declarative `<form toolname>` markup found in HTML | ⚠️ Declarative only; no live execution. |
| `unsupported` | None of the above | ❌ No WebMCP surface. |

The mode is computed **inside the adapter** from feature detection + polyfill
markers + a fast HTML source scan for declarative forms. It is never inferred
from the URL, the page's claims, or the user's config.

The report includes the mode and, for `native`, the detected Chrome version
and which version-matrix changes apply (`changesSince(version)`).

## Consequences

- A `polyfill` report never says "interoperable". The HTML report renders a
  prominent banner: "This run used a page-supplied polyfill. It does not
  prove cross-browser WebMCP support."
- `source-only` reports only the declarative surface — no schema validation
  beyond what the markup provides, no execution, no journey support.
- `unsupported` is not an error; it is a valid finding for a page that has not
  adopted WebMCP yet.
- The CLI `scan` exits 0 for all modes (it is a discovery tool). `test` and
  `compare` are the gates; they only run on `native` (and `polyfill` with an
  explicit `--force` that the user must acknowledge).