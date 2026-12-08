/**
 * Runtime mode detection.
 *
 * The mode is computed from the capability snapshot + declarative scan result.
 * It is never inferred from the URL or config.
 */

import type { Capabilities, RuntimeMode } from '@webmcp-check/spec'
import { detectMode as specDetectMode, POLYFILL_MARKERS } from '@webmcp-check/spec'
import type { DeclarativeTool } from './declarative'

export interface ModeInput {
  capabilities: Capabilities
  declarativeTools: DeclarativeTool[]
}

export function detectMode(input: ModeInput): RuntimeMode {
  const { capabilities, declarativeTools } = input

  // No modelContext at all
  if (!capabilities.hasModelContext) {
    if (declarativeTools.length > 0) return 'source-only'
    return 'unsupported'
  }

  // modelContext exists but cannot list/execute
  if (!capabilities.hasGetTools || !capabilities.hasExecuteTool) {
    if (declarativeTools.length > 0) return 'source-only'
    return 'unsupported'
  }

  // Has the API surface — check polyfill
  if (capabilities.looksLikePolyfill) return 'polyfill'

  // Native
  return 'native'
}

/** Human-readable explanation of the mode for the report. */
export function modeExplanation(mode: RuntimeMode, input: ModeInput): string {
  const { capabilities, declarativeTools } = input

  switch (mode) {
    case 'native':
      return (
        'The page runs on a Chromium build that exposes the native ' +
        '`document.modelContext` API (flag or origin trial). This run ' +
        'proves cross-browser interoperability for this Chromium version.'
      )
    case 'polyfill':
      return (
        'The page exposes a `document.modelContext` surface that appears to be a ' +
        'JavaScript polyfill (known marker or all tools are plain objects). ' +
        'This run does NOT prove cross-browser WebMCP support.'
      )
    case 'source-only':
      return (
        capabilities.hasModelContext
          ? 'The page has `document.modelContext` but it lacks `getTools`/`executeTool`. ' +
            'Only declarative `<form toolname>` markup was readable from the HTML source.'
          : 'No `document.modelContext` API was found. Only declarative `<form toolname>` ' +
            'markup was readable from the HTML source.'
      )
    case 'unsupported':
      return 'No WebMCP surface detected (no API, no declarative markup).'
  }
}