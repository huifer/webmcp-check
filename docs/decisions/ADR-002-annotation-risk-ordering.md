# ADR-002: Annotation risk ordering — claims, not guarantees

**Status:** Accepted
**Date:** 2026-12-08

## Context

The spec defines four annotation hints. Chrome's security guidance tells agent
builders: *assume a tool mutates state unless it is clearly marked read-only.*
A page can annotate a destructive tool as `readOnlyHint: true`, by mistake or
on purpose. The checker must decide what to do when the annotation contradicts
the name, or when the default (absent → `false`) is dangerous.

## Decision

Risk levels, most to least cautious, are computed **per tool, independent of
run config**:

| Level | Trigger | Blocked by default? | Human review? |
|-------|---------|---------------------|---------------|
| `consequential` | `consequentialHint === true` | ✅ | ✅ (never run by us) |
| `mislabeled` | `readOnlyHint === true` AND `writeLikeName(name)` | ✅ | ✅ |
| `mutating` | `readOnlyHint` absent or `false` | ✅ | ❌ (config opt-in) |
| `read-only` | `readOnlyHint === true`, name agrees | ❌ | ❌ |
| `untrusted-output` | `untrustedContentHint === true` (on read-only) | ❌ | ❌ (warn only) |
| `debug-only` | `debugging === true` (on read-only) | ❌ | ❌ (warn only) |

**Ordering rationale:**

1. `consequential` outranks everything — the hint exists so a human decides.
2. `mislabeled` catches the contradiction a machine cannot resolve.
3. `mutating` is the spec default; we block it unless the user explicitly
   opts a tool in via `allowedTools`.
4. `read-only` is the only "safe to run" class.
5. `untrusted-output` and `debug-only` are orthogonal flags surfaced on top of
   a read-only tool; they do not change the execution gate.

**Write-like name heuristic:** whole-token matching on a documented verb list
(`add`, `create`, `delete`, `pay`, `login`, …). Substring matching is
explicitly banned (`output`/`huge_output` was a real false positive in an
earlier prototype). The list is fail-open: unknown verbs are treated as
read-only, because the real gate is the annotation + explicit config.

## Consequences

- No config option can un-block `consequential` or `mislabeled`. If a user
  *must* test such a tool, they do it by hand — the tool's purpose is to be
  a gate, not a universal executor.
- The verb list is exposed (`writeVerbs()`) so users can audit it.
- `spec/src/annotations.ts` is pure logic; 100% unit-testable.