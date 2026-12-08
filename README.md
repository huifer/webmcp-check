# webmcp-check

<p align="center">
  <strong>A local-first, zero-telemetry toolkit for testing the WebMCP browser API</strong>
</p>

<p align="center">
  <a href="#-quick-start">Quick Start</a> •
  <a href="#-commands">Commands</a> •
  <a href="#-configuration">Configuration</a> •
  <a href="#-ci-integration">CI Integration</a> •
  <a href="#-architecture">Architecture</a> •
  <a href="#-documentation">Documentation</a> •
  <a href="#-contributing">Contributing</a>
</p>

<p align="center">
  <a href="https://github.com/huifer/webmcp-check/actions"><img src="https://img.shields.io/github/actions/workflow/status/huifer/webmcp-check/ci.yml?branch=main&logo=github&label=CI" alt="CI Status"></a>
  <a href="https://www.npmjs.com/package/webmcp-check"><img src="https://img.shields.io/npm/v/webmcp-check?logo=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/webmcp-check"><img src="https://img.shields.io/npm/dm/webmcp-check?logo=npm" alt="npm downloads"></a>
  <a href="https://github.com/huifer/webmcp-check/blob/main/LICENSE"><img src="https://img.shields.io/github/license/huifer/webmcp-check" alt="License"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/node/v/webmcp-check?logo=node.js" alt="Node Version"></a>
  <a href="https://github.com/huifer/webmcp-check/blob/main/CHANGELOG.md"><img src="https://img.shields.io/github/v/release/huifer/webmcp-check?include_prereleases&logo=github&label=release" alt="Latest Release"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/huifer/webmcp-check"><img src="https://api.scorecard.dev/projects/github.com/huifer/webmcp-check/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://github.com/huifer/webmcp-check/actions/workflows/codeql.yml"><img src="https://github.com/huifer/webmcp-check/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
  <a href="https://github.com/huifer/webmcp-check/network/updates"><img src="https://img.shields.io/badge/dependabot-enabled-brightgreen?logo=dependabot" alt="Dependabot"></a>
</p>

---

## The Problem

**WebMCP** lets a page expose structured JavaScript tools to browser agents via `document.modelContext`. The spec is
small, but the failure modes are large — and _silent_:

| Silent Failure                                 | Why It Matters                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| Empty / vague description                      | Agent cannot decide when to call the tool                                      |
| Schema an agent can never satisfy              | `required: ['bar']` but `bar` not in `properties` — no valid input exists      |
| Missing `readOnlyHint` (default `false`)       | Agent must assume mutation. Safe tools blocked by default.                     |
| `readOnlyHint: true` on `delete_account`       | Annotations are _claims_, not guarantees. We do not resolve the contradiction. |
| `consequentialHint: true` (payments, bookings) | Must never run automatically; a human must decide.                             |
| `untrustedContentHint: true`                   | Output may contain injection payloads — straight into agent context.           |
| Late / unstable registration (SPA)             | Tool surface changes under the agent's feet.                                   |
| Polyfill presented as native interop           | False confidence; a polyfill is not a cross-browser guarantee.                 |
| No regression gate                             | A PR removes a tool or breaks a schema and nobody notices until prod.          |

The WebMCP spec and Chrome's own guidance spell out exactly what _should_ be true. **webmcp-check makes those rules
enforced.**

---

## Quick Start

### Prerequisites

- **Node.js ≥ 22.12**
- **pnpm ≥ 12** (or npm/yarn)
- **Playwright Chromium** (auto-installed)

```bash
# Install the CLI
pnpm add -D webmcp-check
# or: npm install --save-dev webmcp-check

# Install Playwright Chromium (one-time)
pnpm exec playwright install chromium

# Verify everything works
npx webmcp-check doctor
```

### First Scan

```bash
# 1. Scaffold config
npx webmcp-check init

# 2. Scan your page (must be HTTPS or localhost, with WebMCP flag enabled)
npx webmcp-check scan https://staging.example.com

# 3. Review the report
open .webmcp-check/runs/*/report.html
```

### CI Gate (Recommended)

```bash
# 1. Scan preview URL in CI
npx webmcp-check scan https://preview-my-pr.example.com

# 2. Gate the merge — fails on any regression
npx webmcp-check compare --baseline .webmcp-check/baseline/report.json
```

Store the baseline `report.json` in your repo and update it deliberately when the tool surface legitimately changes.

---

## Commands

| Command                             | Purpose                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------- |
| `doctor`                            | Check prerequisites: Playwright, WebMCP flag, Node, pnpm                  |
| `init`                              | Scaffold `webmcp-check.yaml` with commented examples                      |
| `scan <url>`                        | Discover tool surface, lint contracts, evaluate policy, write 5 artifacts |
| `validate`                          | Parse config & journeys without a browser                                 |
| `test --journey <name> --url <url>` | Run read-only journey with JSON Pointer assertions                        |
| `compare --baseline <path>`         | Diff run vs approved baseline → **exit code gate for CI**                 |

```bash
# Full help
npx webmcp-check --help

# Command-specific help
npx webmcp-check scan --help
```

---

## Configuration

`webmcp-check.yaml` (created by `init`):

```yaml
# Where the reports go (default: .webmcp-check/runs)
runDir: .webmcp-check/runs

# Safety: only these tools may be executed in `test`, even if mutating.
# Exact name match required.
allowedTools:
  - search_products
  - add_to_cart

# Redaction patterns added to the built-in secret detector.
redact:
  - MY_CUSTOM_API_KEY

# Journeys for `test --journey <name>`
journeys:
  smoke:
    steps:
      - tool: search_products
        input:
          query: tshirt
          category: clothing
        expect:
          - path: '$.products'
            op: exists
          - path: '$.total'
            op: gte
            value: 1

# Playwright launch args (WebMCP flag added automatically)
launchArgs: []

# Network wait strategy: load | domcontentloaded | networkidle
waitUntil: networkidle

# Extra wait for late registrations (ms)
settleWaitMs: 800
```

### Journey Assertions (JSON Pointer)

| Op                          | Meaning                                            |
| --------------------------- | -------------------------------------------------- |
| `exists`                    | Path exists and is not null                        |
| `eq` / `ne`                 | Strict equality / inequality                       |
| `gt` / `gte` / `lt` / `lte` | Numeric comparison                                 |
| `contains`                  | Array includes value, or string contains substring |
| `matches`                   | String matches regex                               |

---

## CI Integration

**No GitHub Actions lock-in.** Works with any CI (GitLab, CircleCI, Buildkite, Jenkins, etc.).

```yaml
# .github/workflows/webmcp-check.yml (example)
name: webmcp-check
on: [pull_request]
jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'pnpm'
      - run: pnpm install --frozen-lockfile
      - run: pnpm exec playwright install --with-deps chromium
      - run: pnpm exec webmcp-check scan https://preview-${{ github.event.pull_request.number }}.example.com
      - run: pnpm exec webmcp-check compare --baseline .webmcp-check/baseline/report.json
```

**Artifacts to commit:**

- `.webmcp-check/baseline/report.json` — your approved baseline
- `webmcp-check.yaml` — your config

---

## Runtime Modes (Never Mixed)

A `scan` reports **exactly one** mode:

| Mode          | Meaning                                                                | Interop Claim                                     |
| ------------- | ---------------------------------------------------------------------- | ------------------------------------------------- |
| `native`      | Browser ships `document.modelContext` (flag / origin trial)            | ✅ Yes — this build of Chrome speaks the protocol |
| `polyfill`    | Page / library implements the surface in JS                            | ❌ No — page-specific shim                        |
| `source-only` | No API; only declarative `<form toolname=…>` markup readable from HTML | ⚠️ Declarative only; no live execution            |
| `unsupported` | Neither API nor declarative markup found                               | ❌ No WebMCP surface                              |

The mode is computed from feature detection + polyfill markers + declarative source scan. **Never inferred from URL or
page claims.**

---

## Safety Model (Why You Can Trust This)

1. **Annotations are claims, not guarantees.** The spec says so; Chrome's guidance tells agent builders to assume
   mutation unless `readOnlyHint: true`.
2. **`consequentialHint: true` → never executed.** No config override. The point of the hint is that a human decides.
3. **`readOnlyHint` absent/false → blocked unless explicitly allowed.** `allowedTools: ['search_products']` is the
   escape hatch.
4. **Write-like name + `readOnlyHint: true` → blocked for human review.** We do not guess. Whole-token matching (no
   `output`/`huge_output` false positives).
5. **Private / loopback origins → exact allowlist entry required.**
6. **Reports redacted before disk.** Secret patterns (API keys, JWT, cookies) + user-configured keys never leave the
   machine.

```
scan:        read-only discovery, never calls a tool
test:        only executes tools in `allowedTools` that pass risk triage
compare:     local diff, no network
init/validate/doctor:  no browser, no page contact
```

---

## Artifacts (`.webmcp-check/runs/<timestamp>-<run-id>/`)

| File                 | Purpose                                                         |
| -------------------- | --------------------------------------------------------------- |
| `report.json`        | Machine-readable: mode, tool surface, findings, journey results |
| `report.html`        | Human-readable, standalone, **no JS dependencies**              |
| `junit.xml`          | CI-friendly; failures map to test cases                         |
| `tool-snapshot.json` | Raw tool surface for offline diff / debugging                   |
| `findings.json`      | Just the findings array (for PR annotations)                    |

---

## Architecture (Monorepo)

```
@webmcp-check/spec       # Pure TS: types, naming, annotation triage, schema/description lint, version matrix, normalization (0 deps, 69 tests)
@webmcp-check/adapter    # Playwright in-page probe: feature detection, tool extraction, polyfill detection, declarative scan, mode detection
@webmcp-check/policy     # Execution safety gate (risk triage, allowedTools, human-review enforcement)
@webmcp-check/report     # Redaction, report.json/.html/.xml/snapshot/findings
@webmcp-check/cli        # Commander CLI: doctor, init, scan, validate, test, compare
```

**Dependency flow:** `cli → {adapter, policy, report, spec}` — no cycles, no external reach from `spec`.

---

## Documentation

| Document                                             | Description                                                                                                                                    |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [PRODUCT.md](PRODUCT.md)                             | Full product spec: value, problems, personas, non-goals, commands, modes, safety, artifacts, config, CI, architecture, version matrix, roadmap |
| [CHANGELOG.md](CHANGELOG.md)                         | Keep a Changelog format, semantic versioning                                                                                                   |
| [docs/webmcp-reference.md](docs/webmcp-reference.md) | Protocol authority: IDL, version matrix, declarative API, permissions, flag, primary sources                                                   |
| [docs/decisions/](docs/decisions/)                   | **6 ADRs** — every non-trivial decision written _before_ the code it constrains                                                                |

---

## Version Compatibility

The checker knows **exactly** which Chrome milestone changed what (`@webmcp-check/spec` → `CHROME_VERSION_MATRIX`):

| Milestone | Change                                                                                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 147       | `provideContext()` / `clearContext()` removed                                                                                                               |
| 148       | `unregisterTool()` → `AbortSignal`                                                                                                                          |
| 150       | `navigator.modelContext` deprecated                                                                                                                         |
| 151       | `registerTool()` returns `Promise`                                                                                                                          |
| 153       | `execute(input, { signal })`; unregistering no longer cancels in-flight                                                                                     |
| 154       | `consequentialHint` added                                                                                                                                   |
| 155       | `executeTool()` takes object; `getTools()` returns `inputSchema` as object                                                                                  |
| 156       | `toolactivated`/`toolcancel` moved to `document.modelContext`                                                                                               |
| 159       | Optional `outputSchema` on `registerTool()`                                                                                                                 |
| 160       | **Platform objects** — `getTools()` returns `Tool` platform objects; `window` → `source`; empty schemas/annotations are `null`; `waitForToolsUntil()` added |

**Critical:** Chrome 160+ returns platform objects. `JSON.stringify(tool)` is `"{}"`, `{...tool}` copies nothing,
`structuredClone(tool)` throws. The adapter reads fields individually — never serializes.

---

## Test Fixtures (Local, Never Fetched)

```
examples/fixture-site/
├── index.html              # native* — 4 tools (read-only, mutating, consequential, untrusted)
├── polyfill.html           # polyfill — 1 tool via JS shim
├── declarative.html        # source-only — 2 declarative forms
├── unsupported.html        # unsupported — no WebMCP
└── permissions-policy.html # unsupported — tools=() blocks API
```

\*Current test environment (Chrome 159) reports `unsupported` for native fixture — requires Chrome 160+ with
`--enable-features=WebMCPTesting`.

Run locally:

```bash
node examples/serve-fixture.mjs 8789
npx webmcp-check scan http://localhost:8789
```

---

## Contributing

1. **Read the ADRs** — every non-trivial decision has an ADR written _before_ the code it constrains.
2. **Tests first.** The spec package is pure logic; add a failing test, then the fix.
3. **Never add telemetry, never add a network call** that isn't the `scan` URL.
4. **Keep the CLI command surface stable** — it is public API.

```bash
# Run all checks (typecheck + test + build)
pnpm check

# Verify protocol docs ↔ code sync
pnpm verify:protocol
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

---

## Security

- **Local-first:** no telemetry, no report upload, no hosted dashboard
- **Read-only by default:** `scan` never calls a tool
- **Annotations are claims:** risk triage assumes mutation unless `readOnlyHint: true`
- **`consequentialHint: true` tools never auto-executed**
- **Write-like name heuristic:** whole-token matching (no false positives)
- **Private/loopback origins:** exact allowlist entry required
- **Reports redacted before disk:** built-in + custom patterns

Report security issues: **security@webmcp.so** — see [SECURITY.md](SECURITY.md).

---

## License

MIT. See [LICENSE](LICENSE).

---

## Acknowledgments

- **W3C Web Machine Learning CG** — WebMCP specification
- **Chrome for Developers** — Implementation, guidance, and per-version changelogs
- **Playwright** — Reliable browser automation

---

<p align="center">
  <sub>webmcp-check is an independent testing toolkit. Not affiliated with W3C or Chrome.</sub>
</p>
