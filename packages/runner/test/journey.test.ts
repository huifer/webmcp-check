import { describe, expect, it } from 'vitest';
import { evaluateAssertion, resolvePointer } from '@webmcp-check/core';
import { validateToolSchemas } from '../src/index.js';
import type { ToolDescriptor } from '@webmcp-check/core';

describe('RFC 9.3 assertion operators', () => {
  it('resolves RFC 6901 JSON Pointer paths', () => {
    const document = { items: [{ name: 'Studio headphones' }], count: 2 };
    expect(resolvePointer(document, '/items/0/name')).toEqual({ found: true, value: 'Studio headphones' });
    expect(resolvePointer(document, '/items/9/name').found).toBe(false);
    expect(resolvePointer(document, '/count')).toEqual({ found: true, value: 2 });
  });

  it('evaluates the documented operator set deterministically', () => {
    expect(evaluateAssertion('Studio headphones', 'exists').passed).toBe(true);
    expect(evaluateAssertion(undefined, 'exists').passed).toBe(false);
    expect(evaluateAssertion(3, 'equals', 3).passed).toBe(true);
    expect(evaluateAssertion(3, 'notEquals', 4).passed).toBe(true);
    expect(evaluateAssertion('noise cancelling', 'contains', 'cancelling').passed).toBe(true);
    expect(evaluateAssertion(['a', 'b'], 'contains', 'b').passed).toBe(true);
    expect(evaluateAssertion('PX-104', 'matches', 'PX-\\d+').passed).toBe(true);
    expect(evaluateAssertion(5, 'greaterThan', 4).passed).toBe(true);
    expect(evaluateAssertion(5, 'lessThan', 4).passed).toBe(false);
    expect(evaluateAssertion([1, 2, 3], 'lengthEquals', 3).passed).toBe(true);
    expect(evaluateAssertion(true, 'isTrue').passed).toBe(true);
    expect(evaluateAssertion(false, 'isFalse').passed).toBe(true);
    expect(evaluateAssertion('x', 'definitelyNotAnOperator').passed).toBe(false);
  });

  it('never executes content from the page as code', () => {
    // Even a hostile "operator" value can only produce a failed comparison.
    const hostile = evaluateAssertion('process.exit()', 'process.exit()' as never);
    expect(hostile.passed).toBe(false);
  });
});

describe('input schema findings', () => {
  it('warns when a tool declares no input schema', () => {
    const tools: ToolDescriptor[] = [{
      name: 'search_products',
      description: 'Search the catalog.',
      source: 'model-context',
      location: 'document.modelContext.getTools()[0]',
    }];
    const findings = validateToolSchemas(tools);
    expect(findings.map((item) => item.code)).toContain('WMCP-SCHEMA-001');
  });

  it('flags parameters without descriptions via JSON Pointer', () => {
    const tools: ToolDescriptor[] = [{
      name: 'search_products',
      description: 'Search the catalog.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
      source: 'model-context',
      location: 'document.modelContext.getTools()[0]',
    }];
    const findings = validateToolSchemas(tools);
    expect(findings[0]?.code).toBe('WMCP-SCHEMA-003');
    expect(findings[0]?.location).toBe('document.modelContext.getTools()[0]/inputSchema/properties/query');
  });
});
