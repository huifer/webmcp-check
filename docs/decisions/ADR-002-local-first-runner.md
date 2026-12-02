# ADR-002: Local-first Runner

- **Status:** Accepted
- **Date:** 2026-12-02

## Context

Arbitrary-site WebMCP discovery requires a real browser runtime, and the product must not run remote browsers or upload reports.

## Decision

Run Playwright Chromium from the developer's local Node.js CLI or a CI runner controlled by the developer. Store config and artifacts on that machine. There is no WebMCP.so API or telemetry.

## Consequences

- `scan` discovers and validates only. A scan never invokes tools.
- `test` runs only explicit Journey steps and obeys local policy.
- CI examples run within the user's own GitHub Actions environment.
