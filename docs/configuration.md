# Configuration reference

`webmcp-so.config.yaml` describes the project, the runtime requirements, the
execution policy, and the Journeys to run. It is meant to be committed next to
the code it protects.

```yaml
version: 1
project:
  name: storefront-preview
  baseUrl: https://staging.example.com

runtime:
  mode: native-required        # native-required | polyfill-allowed | source-only
  browser: chromium
  timeoutMs: 15000
  navigationTimeoutMs: 20000

policy:
  execution: read-only         # discover-only | read-only
  allowedOrigins:
    - https://staging.example.com
  allowConsequential: false    # must stay false; the schema rejects other values
  allowUnknownMutationRisk: false
  captureScreenshots: false
  redact:
    - password
    - access_token
    - authorization

journeys:
  - id: product-search-basic
    name: Search products
    description: Verify that an agent-facing product search tool returns matching products.
    startUrl: /search
    steps:
      - action: waitForTools
        timeoutMs: 10000
      - action: assertToolExists
        tool: search_products
      - action: callTool
        tool: search_products
        input:
          query: noise cancelling headphones
          limit: 5
        saveAs: searchResult
      - action: assertToolResult
        from: searchResult
        path: /items/0/name
        operator: exists
      - action: assertVisible
        text: noise cancelling headphones
      - action: end
```

## Validation rules

- `version` is required and must be `1`
- `project.baseUrl` must be an absolute HTTP(S) URL
- `runtime.mode` must be stated explicitly
- `policy.allowedOrigins` accepts exact origins only — wildcards and paths are rejected
- unknown keys and unknown step actions are errors, never warnings
- Journey ids must be unique and stable
- never put secrets in this file; use `policy.redact` to name keys the report must scrub

## Journey steps

| Action | Purpose |
|---|---|
| `goto` | Navigate within the configured target origin |
| `waitForTools` | Wait for tool registration with a bounded timeout |
| `assertToolExists` | Check a named tool was discovered |
| `callTool` | Invoke one explicitly listed tool with a fixed input; optionally `saveAs` |
| `assertToolResult` | Assert a JSON Pointer in a stored result |
| `assertUrl` | Assert the current URL (`equals` / `contains` / `matches`) |
| `assertText` | Assert text is present on the page |
| `assertVisible` | Assert text is visible (not hidden by CSS) |
| `screenshot` | Capture to `artifacts/`; requires `policy.captureScreenshots` |
| `end` | Terminate the Journey |

## Assertion operators

`exists`, `notExists`, `equals`, `notEquals`, `contains`, `matches` (anchored,
bounded), `greaterThan`, `lessThan`, `lengthEquals`, `isTrue`, `isFalse`.

Assertions are deterministic. No configuration file can execute arbitrary code.

## Blocked steps

When the execution policy refuses a `callTool`, the step is recorded as
`blocked_by_policy` and the run exits with code 5. It is never reported as a
pass or as an ordinary failure, because a blocked step says nothing about the
application.
