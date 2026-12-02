# webmcp-cli

Open-source, local-first toolkit for testing the browser tools your agent depends on.

WebMCP is an emerging browser capability: a page can expose structured tools to agents through `document.modelContext`. A tool that registers successfully can still be unusable — weak descriptions, schemas an agent cannot satisfy, or a page left in the wrong state after a call. This CLI turns that surface into something you can test, on your machine, and gate in your own CI.

> **Try the hosted docs at [webmcp.so](https://webmcp.so)** — the website is the product home for guides and examples; the toolkit itself lives in this repository and runs entirely on your machine.

## What it does

- **`scan <url>`** — opens the page in a local Playwright Chromium, discovers the WebMCP tool surface (native API, polyfill, or declarative form markup), validates contracts, and writes a local report. **Never invokes a tool.**
- **`test`** — runs the Journeys you configured: explicit tool calls with deterministic inputs, JSON Pointer result assertions, and page-state assertions.
- **`doctor` / `init` / `validate` / `compare`** — check prerequisites, scaffold config, validate without a browser, and diff a run against an approved baseline.

Everything stays local: no account, no cloud runner, no report upload, no telemetry.

## Safety model

Annotations are claims, not guarantees. The default policy:

- `scan` never executes tools
- `test` only calls tools your Journey lists
- `consequentialHint: true` is always blocked
- tools without `readOnlyHint` are blocked unless you opt in per config
- a write-like tool name annotated read-only is blocked and flagged for human review
- private/loopback origins require an exact allowlist entry
- reports are redacted (secret patterns + your configured keys) before hitting disk

## Quickstart

```sh
pnpm install
pnpm exec playwright install chromium   # once per machine
pnpm build

node packages/cli/dist/index.js doctor
node packages/cli/dist/index.js scan https://staging.example.com
node packages/cli/dist/index.js init
node packages/cli/dist/index.js test
```

Full command reference, configuration schema, Journey format, and exit codes: [docs/cli-reference.md](docs/cli-reference.md).

## Repository layout

| Path | Purpose |
|---|---|
| `packages/core` | Shared contracts: report schema, findings, JSON Pointer, assertions |
| `packages/config` | `webmcp-check.yaml` parsing and validation (strict) |
| `packages/security-policy` | Origin policy, execution decisions, redaction |
| `packages/browser-adapter` | Versioned adapter over `document.modelContext` + Playwright |
| `packages/runner` | Discovery, contract validation, Journey execution |
| `packages/reporters` | JSON, standalone HTML, and JUnit XML report rendering |
| `packages/cli` | The `webmcp-check` command-line interface |
| `tests/fixtures/site` | Deterministic fixture page for end-to-end checks |
| `examples/fixture-site` | A real generated report, committed as example data |

## Testing

```sh
pnpm install
pnpm test                       # unit tests across packages
# end-to-end against the bundled fixture:
python3 -m http.server 8477 --bind 127.0.0.1 --directory tests/fixtures/site
node packages/cli/dist/index.js scan http://127.0.0.1:8477
node packages/cli/dist/index.js test
```

The fixture page ships a documented polyfill exposing three tools — one genuinely read-only, one misleadingly annotated as read-only, one marked consequential — so discovery, execution, and policy blocking are all observable.

## Publishing (maintainers)

The npm package name is `webmcp-check` (available at time of writing). Before publishing:

1. Re-check the name is still available on npm and does not conflict with the WebMCP protocol (W3C CG draft + Chrome implementation) or its ecosystem.
2. Configure the protected release workflow (`.github/workflows/release.yml`) with `NPM_TOKEN`.
3. Tags drive releases: `git tag v0.1.0 && git push origin v0.1.0`.

## Relationship to webmcp.so

This repository is the open-source toolkit. The website at [webmcp.so](https://webmcp.so) — copy, design, and guides — is a separate, proprietary project. Reports or links in the docs may reference the site; nothing in this CLI sends data anywhere.

## License

[MIT](LICENSE) © 2026 WebMCP.so contributors

## Publishing this repository to GitHub

This repository is prepared to be pushed to a public GitHub repository as-is:

```sh
git remote add origin git@github.com:<your-org>/webmcp-cli.git
git push -u origin main
```

It contains no WebMCP.so website source, no private assets, and no credentials.
The website (webmcp.so) is a separate, proprietary repository.
