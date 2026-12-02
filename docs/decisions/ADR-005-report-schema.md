# ADR-005: Versioned local report schema

- **Status:** Accepted
- **Date:** 2026-12-02

## Decision

Reports are local JSON artifacts tagged with a schema version plus runner, adapter, browser, runtime-mode, target-origin, and timing metadata. HTML reports escape all untrusted text; JSON, HTML, and JUnit are generated locally. Report schema changes require fixture and migration tests.
