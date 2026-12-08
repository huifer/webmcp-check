# ADR-006: No backend, no telemetry, no account

**Status:** Accepted
**Date:** 2026-12-08

## Context

The product runs in the user's CI, on their laptop, against their staging
URLs. Any network call beyond the target URL is a leak: it sends page URLs,
tool surfaces, and findings to a third party. That is unacceptable for a
security/testing tool.

## Decision

The product makes **exactly one** outbound network request per `scan`: the
target URL loaded in Playwright Chromium. Nothing else.

Specifically:

- ❌ No analytics, no crash reporting, no version check ping.
- ❌ No hosted dashboard, no report upload, no "cloud mode".
- ❌ No npm registry call at runtime (version check is a `pnpm outdated`
  user action).
- ❌ No automatic update check.
- ✅ `doctor` checks for the local Playwright Chromium binary and the
  `--enable-features=WebMCPTesting` flag — entirely local.
- ✅ `init` writes a local config file.
- ✅ `validate` parses the local config without a browser.
- ✅ `compare` diffs two local `report.json` files.

The CLI binary (`tsup` single-file ESM bundle) has no hidden dependencies.
`@webmcp-check/adapter` depends on `playwright` (dev dependency) only at
runtime when `scan`/`test` are invoked.

## Consequences

- The user never creates an account. The only "identity" is the git repo
  where the baseline lives.
- Security issues in the tool itself are reported via `security@webmcp.so`
  (see `SECURITY.md`), not through a bug tracker that requires login.
- CI integration is a few `npx` lines; no secrets, no service accounts.
- The product can run in air-gapped environments, behind corporate proxies,
  or on a laptop with Wi-Fi off — as long as the target URL is reachable.