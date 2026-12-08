# Contributing to webmcp-check

Thank you for contributing! This document explains how to work on the codebase effectively.

## Quick Start

```bash
# Clone & install
git clone https://github.com/huifer/webmcp-check.git
cd webmcp-check
pnpm install

# Install Playwright browsers
pnpm exec playwright install chromium

# Run all checks (typecheck + test + build)
pnpm check

# Run CLI locally
pnpm --filter @webmcp-check/cli dev -- --help
```

## Development Workflow

### 1. Read the ADRs First

Every non-trivial decision has an **Architecture Decision Record** in `docs/decisions/`. Read them before changing
related code:

| ADR                                                       | Topic                          | Constrains                                          |
| --------------------------------------------------------- | ------------------------------ | --------------------------------------------------- |
| [001](docs/decisions/ADR-001-pure-spec-model.md)          | Pure specification model first | `@webmcp-check/spec` — zero deps, no browser access |
| [002](docs/decisions/ADR-002-annotation-risk-ordering.md) | Annotation risk ordering       | `@webmcp-check/policy` — risk triage logic          |
| [003](docs/decisions/ADR-003-platform-object-trap.md)     | Platform object trap           | `@webmcp-check/adapter` — field-by-field reading    |
| [004](docs/decisions/ADR-004-four-runtime-modes.md)       | Four runtime modes             | Mode detection, never mixed in output               |
| [005](docs/decisions/ADR-005-report-contract.md)          | Report contract                | `@webmcp-check/report` — artifact formats           |
| [006](docs/decisions/ADR-006-no-backend.md)               | No backend/telemetry           | Entire codebase                                     |

**Rule:** The PR that adds code must include the ADR if it's a new decision.

### 2. Tests First

- **`@webmcp-check/spec`** — Pure logic, 69 tests. Add a failing test, then the fix.
- **`@webmcp-check/adapter`** — Playwright integration tests against `examples/fixture-site/`.
- **`@webmcp-check/policy`**, **`@webmcp-check/report`**, **`@webmcp-check/cli`** — Unit tests.

```bash
# Run tests for a specific package
pnpm --filter @webmcp-check/spec test
pnpm --filter @webmcp-check/adapter test

# Run all tests
pnpm test
```

### 3. Type Safety

All packages use strict TypeScript. `pnpm typecheck` must pass.

```bash
pnpm typecheck
```

### 4. Protocol Verification

The `docs/webmcp-reference.md` and `@webmcp-check/spec/src/capabilities.ts` must stay in sync.

```bash
pnpm verify:protocol
```

## Project Structure

```
packages/
├── spec/       # Pure TS types, rules, version matrix (0 deps)
├── adapter/    # Playwright in-page probes
├── policy/     # Execution safety gate
├── report/     # Artifact generation & redaction
└── cli/        # Commander CLI (depends on all above)
```

**Dependency rule:** `spec` has zero external deps. `adapter`, `policy`, `report` depend only on `spec`. `cli` depends
on all four + Playwright + Commander.

## Code Style

- **ESM only** (`"type": "module"` in all packages)
- **No `any`** — use `unknown` + narrowing
- **No enums** — use `const` objects + `as const`
- **Explicit returns** on public functions
- **JSDoc** on all exported functions/types
- **Error messages** — actionable, one sentence, include suggestion when possible

## Adding a New Feature

1. **Check if an ADR exists** — if not, write one first (`docs/decisions/ADR-XXX.md`)
2. **Implement in the right package** — respect the dependency flow
3. **Add tests** — unit for logic, integration for browser behavior
4. **Update documentation** — `PRODUCT.md`, `docs/webmcp-reference.md`, relevant ADR
5. **Run `pnpm check`** — must pass before PR

## CLI Command Surface

The CLI commands are **public API**. Changes require:

- Backward compatibility or explicit major version bump
- Updated help text (`--help`)
- Updated `PRODUCT.md` command table
- Example in `README.md`

Current surface:

```
webmcp-check doctor
webmcp-check init [--force]
webmcp-check scan <url> [options]
webmcp-check validate [options]
webmcp-check test --journey <name> --url <url> [options]
webmcp-check compare --baseline <path> [options]
```

## Reporting Bugs

Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md). Include:

- Node.js version (`node -v`)
- pnpm version (`pnpm -v`)
- Playwright version (`pnpm exec playwright --version`)
- Chrome/Chromium version (from `doctor` output)
- Minimal reproduction (URL or fixture)
- Expected vs actual behavior

## Feature Requests

Use the [feature request template](.github/ISSUE_TEMPLATE/feature_request.md). Explain:

- The problem you're solving
- Why it belongs in webmcp-check (not a separate tool)
- How it fits the safety model (especially if it involves tool execution)

## Security Issues

**Do not file public issues.** Email **security@webmcp.so** — see [SECURITY.md](SECURITY.md).

## Release Process

Maintainers only:

1. Update `CHANGELOG.md` (Keep a Changelog format)
2. Bump version in `package.json` and all `packages/*/package.json`
3. `pnpm check` passes
4. `git tag vX.Y.Z && git push --tags`
5. GitHub Actions publishes to npm
6. GitHub Release created from tag

---

## Questions?

- Check existing [discussions](https://github.com/huifer/webmcp-check/discussions)
- Open a [discussion](https://github.com/huifer/webmcp-check/discussions/new) for design questions
- PRs welcome for typo fixes, doc improvements, test additions

---

**Remember:** This is a security-sensitive toolkit. When in doubt, choose the safer option.
