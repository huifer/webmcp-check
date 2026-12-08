/**
 * Source-only declarative scan.
 *
 * Parses HTML for `<form toolname="...">` markup without a browser.
 * Used for `source-only` mode and as a fallback when the API is absent.
 */

import type { DiscoveredTool } from '@webmcp-check/spec'

export interface DeclarativeTool {
  name: string
  description: string
  autoSubmit: boolean
  params: Array<{ name: string; description: string; type: string }>
  source: 'declarative'
}

/** Parse declarative tools from HTML source. */
export function parseDeclarativeTools(html: string): DeclarativeTool[] {
  const tools: DeclarativeTool[] = []

  // Match <form toolname="..." tooldescription="...">...</form>
  const formRegex = /<form\b([^>]*\btoolname\s*=\s*["']([^"']+)["'][^>]*)>/gi
  let formMatch: RegExpExecArray | null

  while ((formMatch = formRegex.exec(html)) !== null) {
    const formAttrs: string = formMatch[1] ?? ''
    const name: string = formMatch[2] ?? ''
    if (!name) continue

    // Extract tooldescription
    const descMatch = /\btooldescription\s*=\s*["']([^"']*)["']/i.exec(formAttrs)
    const description: string = descMatch?.[1] ?? ''

    const autoSubmit = /\btoolautosubmit\b/i.test(formAttrs)

    // Find the closing </form> and extract inputs inside
    const formStart = formMatch.index + formMatch[0].length
    const formEnd = html.indexOf('</form>', formStart)
    const formHtml = formEnd > formStart ? html.slice(formStart, formEnd) : ''

    const params: DeclarativeTool['params'] = []
    const inputRegex = /<(input|select|textarea)\b([^>]*\bname\s*=\s*["']([^"']+)["'][^>]*)>/gi
    let inputMatch: RegExpExecArray | null
    while ((inputMatch = inputRegex.exec(formHtml)) !== null) {
      const tag: string = inputMatch[1] ?? ''
      const attrs: string = inputMatch[2] ?? ''
      const paramName: string = inputMatch[3] ?? ''
      if (!tag || !paramName) continue

      const descMatch2 = /\btoolparamdescription\s*=\s*["']([^"']*)["']/i.exec(attrs)
      const paramDesc: string = descMatch2?.[1] ?? ''

      let type = 'text'
      if (tag === 'select') type = 'select'
      else if (tag === 'textarea') type = 'textarea'
      else {
        const typeMatch = /\btype\s*=\s*["']([^"']+)["']/i.exec(attrs)
        if (typeMatch) type = typeMatch[1] ?? 'text'
      }
      params.push({ name: paramName, description: paramDesc, type })
    }

    tools.push({ name, description, autoSubmit, params, source: 'declarative' })
  }

  return tools
}

/** Convert declarative tools to the normalized shape for reporting. */
export function declarativeToNormalized(
  tools: DeclarativeTool[],
): Omit<DiscoveredTool, 'inputSchema' | 'outputSchema' | 'annotations' | 'origin' | 'inputSchemaEncoding' | 'outputSchemaEncoding' | 'wasPlatformObject' | 'legacyWindowPresent'>[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    // declarative tools have no schema/annotations in the source
    // the browser builds inputSchema from the form fields at runtime
  }))
}