# Security Policy

## Reporting a Vulnerability

**Do not file public issues for security vulnerabilities.**

Email **security@webmcp.so** with:

- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if any)

We will acknowledge receipt within **48 hours** and provide a preliminary assessment within **7 days**.

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 1.x.x   | ✅ Yes    |
| < 1.0.0 | ❌ No     |

Only the latest patch release of the current major version receives security updates.

## Security Model

webmcp-check is designed with a **defense-in-depth** security model:

### 1. Local-First, No Telemetry

- No account required
- No cloud runner
- No telemetry or analytics
- No report upload
- No hosted dashboard
- All data stays on your machine

### 2. Read-Only by Default

The `scan` command **never calls a tool**. It only:

- Navigates to the URL
- Reads `document.modelContext.getTools()`
- Scans declarative markup from HTML source
- Checks Permissions-Policy headers

### 3. Execution Safety Gate

The `test` command only executes tools that pass **all** of:

1. Tool is in `allowedTools` config (exact name match)
2. Tool declares `readOnlyHint: true`
3. Tool name does not match write-like heuristic (whole-token, no `output`/`huge_output` false positives)
4. Tool does not declare `consequentialHint: true` or `debugging: true`
5. Origin is not private/loopback without explicit allowlist entry

**`consequentialHint: true` tools are never executed by the toolkit — no config override exists.**

### 4. Annotations Are Claims, Not Guarantees

The WebMCP spec explicitly states: annotations are claims made by the page. Chrome's guidance tells agent builders to
assume mutation unless `readOnlyHint: true` is explicitly set.

Our risk triage (most to least cautious):

```
consequential > mislabeled > mutating > read-only > untrusted-output > debug-only
```

### 5. Report Redaction

All artifacts are redacted **before writing to disk**:

**Built-in patterns:**

- API keys (`api_key`, `apikey`, `api-key`)
- Secrets (`secret`, `token`)
- AWS keys (`AKIA...`)
- JWT tokens (`eyJ...`)
- Private keys (`-----BEGIN ... PRIVATE KEY-----`)
- Connection strings (`postgres://`, `mongodb://`, etc.)
- Authorization headers (`Bearer ...`)
- Generic key=value with long values (≥32 chars)
- Brace-wrapped secrets (`{{SECRET_xxx}}`)

**Custom patterns:** User-configured via `redact` in `webmcp-check.yaml`.

### 6. Permissions-Policy Enforcement

The checker verifies `Permissions-Policy: tools=(self)` is present. If the page has `tools=()`, the scan reports an
error and finds no tools — the API is disabled before any script runs.

### 7. Platform Object Handling (Chrome 160+)

Chrome 160+ returns `Tool` platform objects:

- `JSON.stringify(tool)` → `"{}"`
- `{ ...tool }` copies nothing
- `structuredClone(tool)` throws
- `Object.keys(tool).length === 0`

The adapter **reads fields individually** — never serializes, spreads, or clones.

## Known Attack Vectors (Mitigated)

| Vector                                      | Mitigation                                                           |
| ------------------------------------------- | -------------------------------------------------------------------- |
| Prompt injection via `untrustedContentHint` | Flagged as `untrusted-output` risk; output treated as untrusted text |
| Mutating tool called accidentally           | Blocked unless in `allowedTools` with `readOnlyHint: true`           |
| Consequential tool (payment) auto-executed  | **Never** — human review required, no config override                |
| Cross-origin tool leakage                   | `exposedTo` + `fromOrigins` both required; checker reports config    |
| Secret leakage in reports                   | Redaction before disk write; built-in + custom patterns              |
| Polyfill presented as native                | Mode detection: `polyfill` mode = no interop claim                   |

## Dependency Security

- **`@webmcp-check/spec`**: Zero external dependencies
- **Other packages**: Minimal, pinned dependencies
- **CLI bundle**: Includes Playwright (~7 MB), no post-install scripts
- **Supply chain**: `pnpm-lock.yaml` committed; `pnpm install --frozen-lockfile` in CI

## Disclosure Timeline

1. **Day 0**: Vulnerability reported to security@webmcp.so
2. **Day 1-2**: Acknowledgment + preliminary assessment
3. **Day 3-7**: Root cause analysis + fix development
4. **Day 7-14**: Patch release + advisory published
5. **Day 14+**: Public disclosure (CVE if applicable)

## Security Advisories

Published at:

- GitHub Security Advisories: https://github.com/huifer/webmcp-check/security/advisories
- npm advisories: `npm audit`

## Contact

**security@webmcp.so** — PGP key available on request.

For non-security issues, use [GitHub Issues](https://github.com/huifer/webmcp-check/issues).
