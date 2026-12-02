# ADR-003: Versioned WebMCP adapter boundary

- **Status:** Accepted
- **Date:** 2026-12-02

## Context

The WebMCP Community Group draft and browser APIs evolve. In the 2026-12-02 source snapshot the interface exposes `document.modelContext`, `getTools()`, `executeTool()`, and `toolchange`.

## Decision

Keep browser API interaction in a versioned Playwright adapter. Convert browser values into an internal JSON-safe `ToolDescriptor`; validate all values at runtime. Native, polyfill, source-only, and unsupported modes remain distinct. The adapter reports unknown metadata rather than treating it as proof of compatibility.

## Consequences

- Core packages never import browser globals.
- Tool execution resolves the live tool object inside its owning frame at call time.
- API observations are dated and should be rechecked against the current W3C draft before release.
