# ADR-005: Report contract — artifacts over API

**Status:** Accepted
**Date:** 2026-12-08

## Context

The product must be CI-friendly. A CI gate needs a machine-readable artifact
that can be diffed (`compare`) and annotated on PRs. An API endpoint or
hosted dashboard would violate "local-first, no telemetry".

## Decision

Every `scan` / `test` writes a **run directory**:

```
.webmcp-check/runs/2026-12-08T12-34-56Z-abc123/
├── report.json         # machine-readable, stable schema
├── report.html         # standalone, no JS, human-readable
├── junit.xml           # CI-friendly, failures → test cases
├── tool-snapshot.json  # raw surface for offline diff / debugging
└── findings.json       # just the findings array (for PR annotations)
```

### `report.json` schema (versioned)

```ts
type Report = {
  reportSchemaVersion: 1
  run: {
    id: string              // timestamp-random
    startedAt: string       // ISO 8601
    finishedAt: string
    mode: 'native' | 'polyfill' | 'source-only' | 'unsupported'
    url: string
    chromiumVersion?: string
    applicableChanges: VersionChange[]  // from CHROME_VERSION_MATRIX
  }
  tools: NormalizedTool[]   // spec/normalize output
  findings: Finding[]       // spec annotations + schema + description lint
  journeys?: JourneyResult[]
}
```

- `reportSchemaVersion` increments on breaking changes. `compare` refuses to
  diff across versions.
- `junit.xml` maps each `Finding[severity=error]` to a failed test case;
  `warning` → skipped (CI shows but does not fail).
- `tool-snapshot.json` is the raw `DiscoveredTool[]` for `compare` to diff
  field-by-field.
- `findings.json` is a convenience for PR annotation bots.

### Redaction before disk

Before any file is written, the report passes through a redactor:

1. Built-in secret patterns: API keys, JWTs, AWS keys, private keys, cookies,
   `Authorization` headers, connection strings.
2. User-configured patterns from `webmcp-check.yaml` `redact: []`.
3. Redaction is a string replacement (`[REDACTED]`) on the serialized JSON,
   not a structural mutation — the shape stays valid for diffing.

## Consequences

- No network call after the initial `scan` URL load. All artifacts are local
  files the user owns.
- `compare` is a local diff: `report.json` vs baseline `report.json` → exit
  code. CI can run it without any secrets or external service.
- The HTML report is a single file (`report.html`) with inlined CSS, no
  external assets, no JS — it opens in any browser, even air-gapped.
- The run directory name is sortable by time (`YYYY-MM-DDTHH-MM-SSZ-<id>`).
- `runDir` is configurable; default `.webmcp-check/runs/`.