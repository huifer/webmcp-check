# ADR-004: Safe execution policy

- **Status:** Accepted
- **Date:** 2026-12-02

## Decision

Discovery is non-executing. Tests explicitly list tools and inputs. Unknown, consequential, and write-like tools are blocked by default; `readOnlyHint` is only an untrusted signal and never a safety guarantee. Production overrides are unsupported. Secrets are redacted before writing artifacts.
