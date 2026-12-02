# ADR-006: No backend constraint

- **Status:** Accepted
- **Date:** 2026-12-02

## Decision

The production website consists only of static files. Do not add a Worker, Pages Function, API, database, authentication, report upload, telemetry, or remote browser runner. Cloudflare Pages is a static file host, not an application server for this project. A future server requirement needs a separate RFC and explicit approval.
