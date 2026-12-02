# CLI reference

The CLI is the stable public interface of this project. Commands, exit codes,
and the report schema are versioned contracts.

Package name `webmcp-check` is provisional until npm scope ownership is
confirmed. All examples below use `npx webmcp-check`; substitute your local
build (`node packages/cli/dist/index.js`) while developing.

## Commands

### doctor

Checks local prerequisites without touching the network: Node version, Playwright
Chromium availability, and whether a browser actually launches.

```sh
npx webmcp-check doctor [--output doctor.json]
```

### scan

Discover-only. Loads the target page, discovers tools, validates contracts,
writes a local run directory. Never invokes a tool.

```sh
npx webmcp-check scan <url> [-c webmcp-check.yaml] [-f json|html|junit] [-o <file>]
```

### init

Scaffolds `webmcp-check.yaml`, `journeys/smoke.yaml`, and a `.gitignore`
entry for `.webmcp-check/runs/`. Refuses to overwrite existing files.

### validate

Parses and validates the configuration and Journeys without launching a browser.

### test

Runs configured Journeys. Only `callTool` steps invoke tools, and only after the
execution policy approves them.

```sh
npx webmcp-check test [url] [--journey <id>] [--timeout <ms>]
```

### compare

Diffs a local report against a baseline report. Does not revisit the site.

```sh
npx webmcp-check compare --baseline ./baseline/report.json --output .webmcp-check/runs/latest/report.json [--fail-on added,removed,changed]
```

## Exit codes

| Code | Meaning |
|---:|---|
| 0 | All configured blocking checks passed |
| 1 | Journey assertion or blocking contract gate failed |
| 2 | Invalid configuration or Journey definition |
| 3 | Browser or runtime failed to start |
| 4 | Required WebMCP mode unavailable |
| 5 | Operation blocked by safety policy |
| 6 | Runner internal error |

## Configuration

`webmcp-check.yaml` — full schema and validation rules:
[configuration.md](configuration.md)

## Report output

Each run writes to `.webmcp-check/runs/<UTC timestamp>-<run id>/`:

```
report.json          machine-readable report (schema version 1)
report.html          standalone offline HTML report
junit.xml            JUnit XML for CI test reporting
tool-snapshot.json   normalized tool metadata captured during the run
findings.json        findings only
artifacts/           screenshots, only when policy.captureScreenshots is true
```

The report schema (`reportSchemaVersion: 1`) is a versioned contract; see
`docs/decisions/ADR-005-report-schema.md`.
