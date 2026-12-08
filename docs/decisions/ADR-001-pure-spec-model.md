# ADR-001: Pure specification model first

**Status:** Accepted
**Date:** 2026-12-08

## Context

The product's core value is *correct contract logic*: name validation, annotation
triage, schema/description lint, version-aware normalization. If this logic
lives inside the adapter or CLI, it cannot be unit-tested without launching
Chromium, and the rules become coupled to the transport.

## Decision

`@webmcp-check/spec` is a **zero-dependency, pure TypeScript** package. It
exports only types and functions — no I/O, no timers, no randomness, no
network. Every rule has a Vitest file that runs in <100ms. The adapter and CLI
depend on it; nothing in `spec` depends on them.

## Consequences

- The spec package is the "source of truth" for the contract. When the
  version matrix changes, only `spec/src/capabilities.ts` and
  `docs/webmcp-reference.md` are touched, and `pnpm verify:protocol` guards
  the sync.
- Adapter tests only verify *transport* (probe runs, snapshot shape); they do
  not re-test name/annotation/schema rules.
- Adding a new rule = add a test in `spec/test/`, implement in `spec/src/`,
  done.