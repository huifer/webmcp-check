import { describe, expect, it } from 'vitest'
import { parseDeclarativeTools } from '../src/declarative'

describe('parseDeclarativeTools', () => {
  it('parses a simple declarative form', () => {
    const html = `
      <form toolname="search" tooldescription="Search the catalog.">
        <input name="query" toolparamdescription="Search term">
      </form>
    `
    const tools = parseDeclarativeTools(html)
    expect(tools).toHaveLength(1)
    const tool = tools[0]
    expect(tool?.name).toBe('search')
    expect(tool?.description).toBe('Search the catalog.')
    expect(tool?.params).toHaveLength(1)
    const param = tool?.params[0]
    expect(param?.name).toBe('query')
    expect(param?.description).toBe('Search term')
    expect(tool?.autoSubmit).toBe(false)
  })

  it('parses multiple forms', () => {
    const html = `
      <form toolname="search" tooldescription="Search.">
        <input name="q" toolparamdescription="Query">
      </form>
      <form toolname="contact" tooldescription="Contact us." toolautosubmit>
        <input name="email" toolparamdescription="Email">
      </form>
    `
    const tools = parseDeclarativeTools(html)
    expect(tools).toHaveLength(2)
    expect(tools[0]?.name).toBe('search')
    expect(tools[1]?.name).toBe('contact')
    expect(tools[1]?.autoSubmit).toBe(true)
  })

  it('ignores forms without toolname', () => {
    const html = `
      <form action="/submit">
        <input name="foo">
      </form>
    `
    const tools = parseDeclarativeTools(html)
    expect(tools).toHaveLength(0)
  })

  it('handles select and textarea', () => {
    const html = `
      <form toolname="configure" tooldescription="Configure.">
        <select name="theme" toolparamdescription="UI theme">
          <option value="light">Light</option>
        </select>
        <textarea name="notes" toolparamdescription="Extra notes"></textarea>
      </form>
    `
    const tools = parseDeclarativeTools(html)
    expect(tools).toHaveLength(1)
    const tool = tools[0]
    expect(tool?.params).toHaveLength(2)
    expect(tool?.params[0]?.type).toBe('select')
    expect(tool?.params[1]?.type).toBe('textarea')
  })

  it('returns empty array for empty HTML', () => {
    expect(parseDeclarativeTools('')).toEqual([])
    expect(parseDeclarativeTools('<div>no forms</div>')).toEqual([])
  })
})