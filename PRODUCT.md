# Product: webmcp-check

## One-sentence value

A local-first, zero-telemetry toolkit that turns a page's `document.modelContext` into a testable contract — discover,
lint, and gate it in your own CI.

---

## The problem (what we solve)

WebMCP lets a page expose JavaScript tools to browser agents. The spec is small, but the failure modes are large and
_silent_:

| Silent failure                                       | Why it matters                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| Empty / vague description                            | Agent cannot decide when to call the tool.                                     |
| Over-long description                                | Chrome guidance: 500 chars tool, 150 chars/property. Wasted context.           |
| Schema an agent can never satisfy                    | `required: ['bar']` but `bar` not in `properties` — no valid input exists.     |
| Missing `readOnlyHint` (the spec default is `false`) | Agent must assume mutation. Safe tools blocked by default.                     |
| `readOnlyHint: true` on a name like `delete_account` | Annotations are _claims_, not guarantees. We do not resolve the contradiction. |
| `consequentialHint: true` (payments, bookings)       | Must never run automatically; human decides.                                   |
| `untrustedContentHint: true`                         | Output may contain injection payloads; straight into agent context.            |
| Late / unstable registration (SPA route change)      | Tool surface changes under the agent's feet.                                   |
| Cross-frame exposure misconfiguration (`exposedTo`)  | Leaks tools to untrusted origins or hides them from needed ones.               |
| Polyfill result presented as native interop          | False confidence; a polyfill is not a cross-browser guarantee.                 |
| No regression gate                                   | A PR removes a tool or breaks a schema and nobody notices until prod.          |

The WebMCP spec and Chrome's own guidance spell out exactly what _should_ be true. The checker makes those rules
_enforced_.

---

## Who it is for

1. **Frontend / full-stack devs** whose pages register WebMCP tools. They add `scan` to CI and get a contract diff on
   every PR.
2. **Agent builders** consuming a page's tools. They debug integration problems locally instead of guessing why the
   agent "didn't call my tool".
3. **QA / platform teams** who want a machine-readable gate (`compare`) that fails the build when the surface drifts.

---

## What it is NOT (non-goals)

- ❌ A browser agent. We never drive a page on behalf of a user.
- ❌ A backend MCP inspector. `document.modelContext` is in the page, not on a server.
- ❌ Cloud service. No account, no telemetry, no report upload, no hosted dashboard.
- ❌ A polyfill or shim. We test _what the page exposes_; we do not implement the API.
- ❌ Write-tool execution by default. Our safety model blocks mutating and consequential tools unless explicitly opted
  in.

---

## Command surface (publicly committed on webmcp.so)

```
webmcp-check doctor               # prerequisites: browser binary, feature flags
webmcp-check init                 # scaffold webmcp-check.yaml
webmcp-check scan <url>           # discover, lint, write local report
webmcp-check validate             # parse config without a browser
webmcp-check test --journey X     # run a read-only journey with assertions
webmcp-check compare --baseline   # diff run vs approved baseline → exit code gate
```

---

## Runtime modes (never mixed in output)

A `scan` reports **exactly one** mode:

| Mode          | Meaning                                                                         | Interop claim                                      |
| ------------- | ------------------------------------------------------------------------------- | -------------------------------------------------- |
| `native`      | Browser ships `document.modelContext` (flag / origin trial).                    | ✅ Yes — this build of Chrome speaks the protocol. |
| `polyfill`    | Page / library implements the surface in JS.                                    | ❌ No — this is a page-specific shim.              |
| `source-only` | No API present; only declarative `<form toolname=…>` markup readable from HTML. | ⚠️ Declarative only; no live execution possible.   |
| `unsupported` | Neither API nor declarative markup found.                                       | ❌ No WebMCP surface.                              |

The mode is computed from feature detection + polyfill markers + declarative source scan. It is **never** inferred from
the URL or the page's claims.

---

## Safety / execution policy (the only way the product can be trusted)

1. **Annotations are claims, not guarantees.** The spec says so; Chrome's guidance tells agent builders to assume
   mutation unless `readOnlyHint` is explicitly true.
2. **`consequentialHint: true` → never executed.** No config override. The point of the hint is that a human decides.
3. **`readOnlyHint` absent/false → blocked unless explicitly allowed.** The config `allowedTools: ['search_products']`
   is the escape hatch.
4. **Write-like name + `readOnlyHint: true` → blocked for human review.** We do not guess. Whole-token matching, no
   substring false positives (`output`/`huge_output` never flagged as a mutation).
5. **Private / loopback origins → exact allowlist entry required.**
6. **Reports redacted before disk.** Secret patterns (API keys, JWT, cookies) and user-configured keys never leave the
   machine.

---

## Artifacts (the `.webmcp-check/runs/` contract)

Every `scan` / `test` lands in `.webmcp-check/runs/<timestamp>-<run-id>/`:

| File                 | Purpose                                                          |
| -------------------- | ---------------------------------------------------------------- |
| `report.json`        | Machine-readable: mode, tool surface, findings, journey results. |
| `report.html`        | Human-readable, standalone, no JS dependencies.                  |
| `junit.xml`          | CI-friendly; failures map to test cases.                         |
| `tool-snapshot.json` | Raw tool surface for offline diff / debugging.                   |
| `findings.json`      | Just the findings array (for PR annotations).                    |

---

## Config file (`webmcp-check.yaml`)

```yaml
# Where the reports go (default: .webmcp-check/runs)
runDir: .webmcp-check/runs

# Safety: only these tools may be executed in `test`, even if mutating.
# The name must match the tool exactly.
allowedTools: []

# Redaction patterns added to the built-in secret detector.
redact:
  - 'MY_CUSTOM_API_KEY'

# Journeys for `test --journey <name>`
journeys:
  product-search-basic:
    steps:
      - tool: search_products
        input: { query: 'tshirt' }
        expect:
          - path: '$.products'
            op: 'exists'
          - path: '$.total'
            op: 'gte'
            value: 1
```

---

## CI integration

The `compare` command is the CI gate: it exits non-zero when the current run differs from an approved baseline. Wire it
into any CI system (no webmcp-specific integration required):

```sh
# 1. Install
npm install --save-dev webmcp-check
pnpm exec playwright install chromium

# 2. Scan the preview URL
npx webmcp-check scan https://staging.example.com

# 3. Gate the merge: non-zero exit on regression
npx webmcp-check compare --baseline .webmcp-check/baseline/report.json
```

Store the baseline `report.json` in the repo (or as a CI artifact) and update it deliberately when the tool surface
legitimately changes.

---

## Architecture (packages)

```
@webmcp-check/spec       # pure TS: types, name rules, annotation triage, schema/description lint, version matrix, normalization
@webmcp-check/adapter    # in-page discovery probe (Playwright), source-only declarative scan, mode detection
@webmcp-check/policy     # execution safety gate (what may run under what config)
@webmcp-check/report     # findings, redaction, report.json / .html / junit / snapshot
@webmcp-check/cli        # commander CLI, config, doctor, scan, validate, test, compare
```

No package reaches outside this monorepo except `@webmcp-check/cli` which depends on Playwright and the other four.

---

## Version compatibility (the matrix we maintain)

The checker knows **exactly** which Chrome milestone changed what (`@webmcp-check/spec` → `CHROME_VERSION_MATRIX`). If
the page runs on Chrome 154, the report notes that `consequentialHint` did not exist yet. If it runs on 160+, the
adapter never calls `JSON.stringify(tool)` — it reads fields individually. This is not a heuristic; it is a documented
matrix, synced to `docs/webmcp-reference.md` and guarded by `pnpm verify:protocol`.

---

## Release & distribution

- **Single-file ESM bundle** via `tsup` (`webmcp-check` on npm, `npx webmcp-check`).
- Internal packages `@webmcp-check/*` stay private.
- MIT license, no CLAs. Contributions welcome.
- Security issues: `security@webmcp.so` (see `SECURITY.md`).

---

## Road to 1.0 (this repo)

| Milestone | What ships                                                                     |
| --------- | ------------------------------------------------------------------------------ |
| 0.1 (now) | `@webmcp-check/spec` — 69 tests, zero deps, all rules covered.                 |
| 0.2       | `@webmcp-check/adapter` — Playwright probe, mode detection, source-only scan.  |
| 0.3       | `@webmcp-check/policy` + `@webmcp-check/report` — gate, redaction, HTML/JUnit. |
| 0.4       | `@webmcp-check/cli` — full command surface, `compare` gate, config.            |
| 0.5       | Example fixtures, CI template, docs.                                           |
| 1.0       | `npm publish webmcp-check`, baseline artifacts, `CHANGELOG.md`.                |

---

## How to contribute

1. Read `docs/decisions/` — every non-trivial decision has an ADR written **before** the code it constrains.
2. Tests first. The spec package is pure logic; add a failing test, then the fix. The adapter has Playwright integration
   tests against a local fixture site (in `examples/fixture-site/`).
3. Never add telemetry, never add a network call that isn't the `scan` URL.
4. Keep the CLI command surface stable — it is public API.

---

## Security model summary

```
scan:        read-only discovery, never calls a tool
test:        only executes tools in `allowedTools` that pass the risk triage
compare:     local diff, no network
init/validate/doctor:  no browser, no page contact
```
