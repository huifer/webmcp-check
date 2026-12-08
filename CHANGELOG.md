# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-08

### Added

- **Core specification package** (`@webmcp-check/spec`): Pure TypeScript types, naming rules, annotation risk triage,
  schema/description linting, Chrome version matrix, and tool surface normalization. Zero dependencies, 69 tests.
- **Playwright adapter** (`@webmcp-check/adapter`): In-page discovery probe for feature detection, tool surface
  extraction, polyfill detection, declarative markup scanning, and runtime mode determination
  (native/polyfill/source-only/unsupported).
- **Execution safety policy** (`@webmcp-check/policy`): Risk-based gate enforcing `consequential` > `mislabeled` >
  `mutating` > `read-only` > `untrusted-output` > `debug-only` ordering. Configurable `allowedTools` allowlist.
  Human-review enforcement for `consequential` and `mislabeled` tools.
- **Report artifacts** (`@webmcp-check/report`): Redaction (built-in + custom patterns), `report.json`
  (schema-versioned), `report.html` (standalone), `junit.xml` (CI-friendly), `tool-snapshot.json` (diffing),
  `findings.json` (PR annotations).
- **CLI** (`webmcp-check`): Single-file ESM bundle via tsup with Playwright bundled (~7 MB). Commands:
  - `doctor` — Prerequisites check (Playwright, WebMCP flag, Node, pnpm)
  - `init` — Scaffold `webmcp-check.yaml` with comments
  - `scan <url>` — Discover tool surface, lint contracts, evaluate policy, write 5 artifacts
  - `validate` — Parse config and journeys without browser
  - `test --journey <name> --url <url>` — Run read-only journey with JSON Pointer assertions
  - `compare --baseline <path>` — Diff run vs approved baseline (CI gate, exits non-zero on regression)
- **Baseline artifact** for native fixture site (4 tools: search_products, add_to_cart, checkout, fetch_reviews)
- **CI-agnostic integration** example (no GitHub Actions dependency)
- **Documentation**: `PRODUCT.md`, `docs/webmcp-reference.md`, ADR-001..006
- **Test fixtures**: 5 fixtures covering native, polyfill, declarative, unsupported, and permissions-policy modes

### Security

- Local-first: no telemetry, no report upload, no hosted dashboard
- Read-only by default: `scan` never calls a tool
- Annotations are claims, not guarantees: risk triage assumes mutation unless `readOnlyHint: true`
- `consequentialHint: true` tools never auto-executed
- Write-like name heuristic uses whole-token matching (no `output`/`huge_output` false positives)
- Private/loopback origins require exact allowlist entry
- Reports redacted before disk (built-in + custom patterns)

### Compatibility

- Chrome 147–160+ version matrix tracked (`CHROME_VERSION_MATRIX`)
- Platform object handling for Chrome 160+ (no serialize/spread/clone)
- Stringified schema support for pre-155 builds
- Declarative `<form toolname>` markup support (source-only mode)
- Permissions-Policy `tools=()` detection

### Developer Experience

- `pnpm check` runs typecheck + test + build
- `pnpm verify:protocol` guards markdown ↔ TS version matrix sync
- 117 tests across 5 packages (69 spec, 16+5 adapter, 14 policy, 14 report, 4 config)
- All packages typecheck clean
- Zero external dependencies in `@webmcp-check/spec`

[Unreleased]: https://github.com/huifer/webmcp-check/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/huifer/webmcp-check/releases/tag/v1.0.0
