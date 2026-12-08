---
name: Bug Report
about: Report a reproducible bug
title: '[BUG] '
labels: ['bug', 'needs-triage']
assignees: ''
---

## Environment

| Item            | Version                            |
| --------------- | ---------------------------------- |
| Node.js         | `node -v` →                        |
| pnpm            | `pnpm -v` →                        |
| Playwright      | `pnpm exec playwright --version` → |
| Chrome/Chromium | (from `webmcp-check doctor`) →     |
| webmcp-check    | `npx webmcp-check --version` →     |
| OS              | (e.g., macOS 14.5, Ubuntu 22.04) → |

## Description

A clear and concise description of what the bug is.

## Steps to Reproduce

1. Run `npx webmcp-check init` (if needed)
2. Configure `webmcp-check.yaml` (paste relevant parts)
3. Run `npx webmcp-check scan <URL>` or `test` / `compare`
4. Observe the error

```bash
# Paste the exact command that fails
npx webmcp-check scan https://example.com
```

## Expected Behavior

What you expected to happen.

## Actual Behavior

What actually happened. Include:

- Error message / stack trace
- Exit code
- Relevant output from the run

## Artifacts (if applicable)

If the bug produces a report, attach or paste relevant sections from:

- `.webmcp-check/runs/<id>/report.json`
- `.webmcp-check/runs/<id>/findings.json`
- `.webmcp-check/runs/<id>/junit.xml`

## Minimal Reproduction

If possible, provide a minimal HTML file that reproduces the issue (can be added to `examples/fixture-site/`).

## Additional Context

Any other information, configuration, or screenshots that might help.
