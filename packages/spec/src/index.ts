/**
 * `@webmcp-check/spec` — the specification model.
 *
 * Pure TypeScript, zero dependencies, zero browser access. Everything here can
 * be reasoned about and tested without launching Chromium, which is what makes
 * the contract logic trustworthy: the rules about names, annotations, schemas,
 * descriptions and version behaviour are unit-tested against the primary
 * sources rather than against a live browser.
 *
 * The browser-facing halves of the product (`@webmcp-check/adapter`,
 * `@webmcp-check/cli`) depend on this package; nothing here depends on them.
 */

export * from './types'
export * from './names'
export * from './annotations'
export * from './schema'
export * from './descriptions'
export * from './capabilities'
export * from './normalize'