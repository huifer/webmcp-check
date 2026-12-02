import { describe, expect, it } from 'vitest'
import { isWriteLikeName } from '../src/index.js'

describe('write-like name heuristic (whole-token matching)', () => {
  it('flags genuinely write-like tools', () => {
    for (const name of ['delete_all_users', 'confirmPayment', 'add_to_cart', 'checkout', 'place-order', 'send_message']) {
      expect(isWriteLikeName(name), name).toBe(true)
    }
  })

  it('does not flag read-only names that merely contain a verb as a substring', () => {
    for (const name of ['huge_output', 'input_form_data', 'compute_report', 'get_output', 'output_formatter']) {
      expect(isWriteLikeName(name), name).toBe(false)
    }
  })
})
