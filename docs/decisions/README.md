# Design decisions

ADRs, written **before** the code they constrain.

| ID | Title | Status |
|----|-------|--------|
| [001](ADR-001-pure-spec-model.md) | Pure specification model first | Accepted |
| [002](ADR-002-annotation-risk-ordering.md) | Annotation risk ordering — claims, not guarantees | Accepted |
| [003](ADR-003-platform-object-trap.md) | Platform object trap — never serialize, always read fields | Accepted |
| [004](ADR-004-four-runtime-modes.md) | Four runtime modes — never mix in output | Accepted |
| [005](ADR-005-report-contract.md) | Report contract — artifacts over API | Accepted |
| [006](ADR-006-no-backend.md) | No backend, no telemetry, no account | Accepted |

## How to add a decision

1. Create `ADR-XXX-short-title.md` in this directory.
2. Use the template: **Status**, **Date**, **Context**, **Decision**, **Consequences**.
3. Write it *before* the code it constrains. The PR that adds the code must
   include the ADR.
4. Link it from `PRODUCT.md` if it shapes a user-visible behaviour.