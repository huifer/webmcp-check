import { describe, expect, it } from 'vitest'
import { createProgram } from '../src/index.js'

describe('CLI command surface', () => {
  const program = createProgram()

  it('exposes all RFC 10 commands', () => {
    const names = program.commands.map((command) => command.name())
    expect(names).toEqual(expect.arrayContaining(['doctor', 'scan', 'init', 'validate', 'test', 'compare']))
  })

  it('documents safety semantics in help text', () => {
    expect(program.commands.find((command) => command.name() === 'scan')?.description()).toContain('Never invokes tools')
    expect(program.commands.find((command) => command.name() === 'test')?.description()).toContain('read-only')
  })

  it('has no upload, server, login, or dashboard commands', () => {
    const names = program.commands.map((command) => command.name())
    for (const forbidden of ['upload', 'serve', 'login', 'dashboard', 'api']) {
      expect(names).not.toContain(forbidden)
    }
  })
})
