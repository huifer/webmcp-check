## Description

Brief description of what this PR does.

## Type of Change

- [ ] Bug fix (non-breaking change fixing an issue)
- [ ] New feature (non-breaking change adding functionality)
- [ ] Breaking change (fix or feature that changes existing behavior)
- [ ] Documentation update
- [ ] Refactor / code quality
- [ ] Test addition / improvement
- [ ] CI / build / tooling

## Related Issues

Fixes #(issue number) Related to #(issue number)

## ADR Check

**If this introduces a new non-trivial decision:**

- [ ] New ADR created at `docs/decisions/ADR-XXX-short-title.md`
- [ ] ADR follows template: Status, Date, Context, Decision, Consequences
- [ ] ADR linked from `docs/decisions/README.md` and `PRODUCT.md` if user-visible

## Testing

- [ ] All existing tests pass (`pnpm test`)
- [ ] New tests added for new functionality
- [ ] Integration tests pass against fixture site (`pnpm --filter @webmcp-check/adapter test`)
- [ ] Manual verification: `pnpm --filter @webmcp-check/cli dev -- scan <test-url>`

## Type Safety

- [ ] `pnpm typecheck` passes (all packages)

## Protocol Verification

- [ ] `pnpm verify:protocol` passes (docs ↔ code sync)

## Documentation

- [ ] `PRODUCT.md` updated if user-visible behavior changes
- [ ] `docs/webmcp-reference.md` updated if protocol interpretation changes
- [ ] `README.md` updated if CLI surface changes
- [ ] `CHANGELOG.md` updated (Keep a Changelog format, under `[Unreleased]`)
- [ ] JSDoc comments on new public APIs

## Safety Model

**If this affects tool execution, findings, or risk triage:**

- [ ] Does not weaken "read-only by default"
- [ ] Does not allow `consequentialHint: true` tools to auto-execute
- [ ] Does not remove human-review requirement for `mislabeled` tools
- [ ] Write-like name heuristic uses whole-token matching
- [ ] Private/loopback origins require exact allowlist entry

## Breaking Changes

If this is a breaking change, describe:

- What breaks
- Migration path for users
- Version bump required (major)

## Checklist

- [ ] My code follows the project's code style
- [ ] I have performed a self-review of my code
- [ ] I have commented my code, particularly in hard-to-understand areas
- [ ] I have made corresponding changes to the documentation
- [ ] My changes generate no new warnings
- [ ] I have added tests that prove my fix is effective or that my feature works
- [ ] New and existing unit tests pass locally with my changes
- [ ] Any dependent changes have been merged and published
