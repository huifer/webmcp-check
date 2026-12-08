---
name: Feature Request
about: Suggest an idea for webmcp-check
title: '[FEATURE] '
labels: ['enhancement', 'needs-triage']
assignees: ''
---

## Problem Statement

What problem does this solve? Who has this problem?

## Proposed Solution

Describe the solution you'd like. Be specific about:

- New CLI command or option?
- New config field?
- New finding type / risk level?
- New report artifact?
- Change to safety model?

## How It Fits webmcp-check

Explain why this belongs in **webmcp-check** specifically:

- Does it align with "local-first, zero-telemetry"?
- Does it respect "read-only by default"?
- Does it treat annotations as claims, not guarantees?
- Does it keep human-owned evidence (files, not services)?

If this involves **tool execution**, explain how it fits the safety model:

- Which risk levels does it apply to?
- Does it require `allowedTools` opt-in?
- Does it need human review?

## Alternatives Considered

What other solutions did you consider? Why were they rejected?

## Additional Context

- Links to WebMCP spec / Chrome guidance if relevant
- Mockups of CLI output or report changes
- Related ADRs or prior art
