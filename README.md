# webmcp-check

Technical home of **webmcp-check** — a local-first toolkit for testing the browser
tools your agent depends on.

WebMCP is an emerging browser capability: a page can expose structured tools to
agents through `document.modelContext`. A tool that registers successfully can
still be unusable — weak descriptions, schemas an agent cannot satisfy, or a page
left in the wrong state after a call. This repository is the engineering home for
testing that surface on your own machine, and gating it in your own CI.

> **Naming and affiliation**
> The WebMCP specification is maintained separately by the W3C Web Machine
> Learning Community Group and implemented in Chrome. This project is an
> independent testing toolkit. It is not affiliated with W3C or Chrome, and it
> does not claim any official status. The protocol is called *WebMCP*; this
> toolkit is called *webmcp-check*.

> **Status**
> Rebuilt from a clean slate on 2026-12-08 after the previous repository was
> retired. No npm package has been published; any package name in the docs is
> provisional until scope ownership is confirmed.

## What belongs here

- **Toolkit source** — `packages/`
- **Design decisions** — `docs/decisions/` (ADRs, written before the code they
  constrain)
- **Safety model** — what the tool may and may not do to a page or to you
- **Report contract** — the machine-readable output CI consumes
- **Fixtures** — local sample sites, checked in, never fetched from the network

## Principles

1. **Local-first.** No account, no cloud runner, no telemetry, no report upload.
2. **Read-only by default.** Discovering a tool surface never calls a tool.
3. **Annotations are claims, not guarantees.** Anything a page asserts about a
   tool (`readOnlyHint`, `consequentialHint`, …) is treated as untrusted input.
4. **Human-owned evidence.** Reports and baselines are files you read and diff,
   not a service you trust.

## Documentation

Technical material for the WebMCP tool surface — API shapes, browser support,
prompt-injection and page-state risks — is collected under `docs/`.

## License

MIT. See [LICENSE](LICENSE).