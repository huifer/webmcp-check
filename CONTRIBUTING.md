# Contributing to WebMCP.so

Thanks for your interest. This project is intentionally small in surface area:
a static developer site and a local-first testing CLI. Most contributions fall
into one of those two buckets.

## Ground rules

1. **No backend. Ever, in v1.** No API routes, no Workers, no Pages Functions,
   no databases, no report upload, no telemetry. `pnpm lint:architecture` and
   `scripts/verify-static-output.mjs` enforce this in CI. If a feature seems to
   need a server, open an issue first — it is an architecture decision, not a
   pull request.
2. **Strict TypeScript.** `pnpm typecheck` must pass with `exactOptionalPropertyTypes`
   and `noUncheckedIndexedAccess` enabled. No `any` for values that come from a
   browser page; validate them at runtime instead.
3. **Tests travel with behavior.** Pure logic (config parsing, policy, assertions,
   report rendering) belongs in `packages/*/test`. Browser-dependent behavior is
   covered by the fixture page in `tests/fixtures/site` plus the E2E flow.

## Setup

```sh
pnpm install
pnpm exec playwright install chromium   # once per machine, for the runner E2E
pnpm check                              # architecture + typecheck + tests + build
```

## Working on the CLI

```sh
pnpm --filter @webmcp-so/cli dev -- doctor
pnpm --filter @webmcp-so/cli dev -- scan http://127.0.0.1:8477   # after serving the fixture
```

Serve the bundled fixture page for local end-to-end checks:

```sh
python3 -m http.server 8477 --bind 127.0.0.1 --directory tests/fixtures/site
```

## Report schema changes

`reportSchemaVersion` in `packages/core/src/version.ts` is part of the public
contract. Any change to the report shape requires:

1. A version bump and a migration note in the changelog,
2. Updated fixtures under `examples/fixture-site/`,
3. Updated tests in `packages/reporters/test/`.

## Commit style

Short imperative subjects (`runner: block write-like tools by name heuristic`).
Reference the RFC section or ADR when a change is contract-level.

## License

By contributing you agree that your contributions are licensed under the MIT
License in `LICENSE`.
