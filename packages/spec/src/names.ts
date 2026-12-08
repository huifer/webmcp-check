/**
 * Tool-name rules and the write-like name heuristic.
 *
 * The name is an agent's primary handle on a tool. The spec constrains it to
 * 1–128 characters of ASCII letters, digits, `_`, `-` and `.`, and rejects a
 * duplicate with `InvalidStateError`.
 *
 * The write-like heuristic exists for one reason: `annotations` are claims made
 * by the page, not verified facts. A page can annotate a destructive tool as
 * `readOnlyHint: true`, by mistake or on purpose. When a name unambiguously
 * says "this mutates" while the annotation says "this only reads", we refuse to
 * resolve the conflict ourselves and hand it to a human.
 */

/** Spec name pattern: ASCII alphanumerics plus `_`, `-`, `.`. */
export const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.-]+$/
export const TOOL_NAME_MIN = 1
export const TOOL_NAME_MAX = 128

/**
 * Verbat categories that make a name write-like.
 *
 * Deliberately **whole-token** matching. Substring matching produces false
 * positives that ruin trust in the tool: the token `output` contains `put`, and
 * `huge_output` was once flagged as a write by exactly that bug. If a verb is
 * not listed here it is treated as read-only — the heuristic fails open, and
 * safety comes from the annotation triage plus explicit per-tool config, never
 * from guessing.
 */
const WRITE_VERBS = new Set([
  // creating / inserting
  'create', 'add', 'insert', 'append', 'prepend', 'new', 'register', 'upload',
  // modifying
  'update', 'edit', 'modify', 'set', 'patch', 'replace', 'overwrite', 'rewrite',
  'append', 'rename', 'move', 'reorder', 'enable', 'disable', 'toggle', 'apply',
  'merge', 'split', 'link', 'unlink', 'attach', 'detach', 'assign', 'transfer',
  // persisting
  'save', 'commit', 'publish', 'deploy', 'post', 'submit', 'sync', 'write',
  'flush', 'refresh',
  // money / orders / commitments
  'pay', 'purchase', 'buy', 'order', 'checkout', 'book', 'reserve', 'subscribe',
  'unsubscribe', 'refund', 'charge', 'transfer',
  // workflow decisions
  'approve', 'reject', 'confirm', 'cancel', 'complete', 'close', 'reopen',
  'escalate', 'send', 'invite', 'grant', 'revoke', 'mark',
  // destroying
  'delete', 'remove', 'destroy', 'drop', 'purge', 'erase', 'clear', 'reset',
  'unlink', 'archive',
  // session / identity
  'login', 'logout', 'signin', 'signup', 'sign_in', 'sign_up', 'authenticate',
  'authorize', 'connect', 'disconnect',
])

/**
 * Split an identifier into lowercase tokens on camelCase, snake_case,
 * kebab-case, dot and space boundaries. `addToCart` → `add,to,cart`.
 */
export function splitNameTokens(name: string): string[] {
  const tokens: string[] = []
  for (const raw of String(name).split(/[\s_\-.]+/)) {
    if (!raw) continue
    // camelCase / PascalCase split: addToCart → add | To | Cart
    const parts = raw
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(' ')
    for (const part of parts) {
      const token = part.toLowerCase()
      if (token) tokens.push(token)
    }
  }
  return tokens
}

/** True when `name` satisfies the spec's tool-name grammar. */
export function isValidToolName(name: unknown): name is string {
  if (typeof name !== 'string') return false
  if (name.length < TOOL_NAME_MIN || name.length > TOOL_NAME_MAX) return false
  return TOOL_NAME_PATTERN.test(name)
}

/**
 * True when any whole token of `name` is a known mutation verb.
 * `huge_output` → `[huge, output]` → false. `add_to_cart` → true.
 */
export function writeLikeName(name: string): boolean {
  for (const token of splitNameTokens(name)) {
    if (WRITE_VERBS.has(token)) return true
  }
  return false
}

/** Exposed for tests and for documenting the exact list we match against. */
export function writeVerbs(): readonly string[] {
  return [...WRITE_VERBS]
}