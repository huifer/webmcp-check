import { describe, expect, it } from 'vitest';
import { validateToolContract } from '../../runner/src/index.js';
import { decideExecution, readAnnotations } from '../../security-policy/src/index.js';
import type { ToolDescriptor } from '@webmcp-check/core';

function descriptor(overrides: Partial<ToolDescriptor> = {}): ToolDescriptor {
  return {
    name: 'search_products',
    description: 'Search the demo catalog by name or category.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Search text' } }, required: ['query'] },
    source: 'model-context',
    location: 'document.modelContext.getTools()[0]',
    origin: 'https://shop.example',
    ...overrides,
  };
}

describe('tool contract validation', () => {
  it('accepts a well-formed read-only tool without findings', () => {
    expect(validateToolContract(descriptor())).toEqual([]);
  });

  it('flags a missing description as a warning, not a protocol error', () => {
    const { description, ...withoutDescription } = descriptor();
    void description;
    const findings = validateToolContract(withoutDescription);
    expect(findings.map((item) => item.code)).toContain('WMCP-TOOL-004');
    expect(findings.every((item) => item.severity !== 'error')).toBe(true);
  });

  it('flags a placeholder name', () => {
    const findings = validateToolContract(descriptor({ name: 'todo_tool' }));
    expect(findings.map((item) => item.code)).toContain('WMCP-TOOL-003');
  });
});

describe('annotation reading', () => {
  it('reads known annotations and preserves unknown keys', () => {
    const { annotations, unknown } = readAnnotations({ readOnlyHint: true, experimentalFlag: 'x' });
    expect(annotations?.readOnlyHint).toBe(true);
    expect(unknown).toEqual(['experimentalFlag']);
    expect(annotations?.extra?.experimentalFlag).toBe('x');
  });
});

describe('safe execution policy', () => {
  const options = { allowConsequential: false, allowUnknownMutationRisk: false };

  it('allows a genuinely read-only tool', () => {
    const tool = descriptor({ annotations: { readOnlyHint: true } });
    expect(decideExecution(tool, options).allowed).toBe(true);
  });

  it('blocks a consequential tool even when it claims read-only', () => {
    const tool = descriptor({
      name: 'confirm_payment',
      description: 'Confirm and charge the pending payment.',
      annotations: { readOnlyHint: true, consequentialHint: true },
    });
    const decision = decideExecution(tool, options);
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.code).toBe('WMCP-EXEC-001');
  });

  it('blocks a write-like name even when annotated read-only', () => {
    const tool = descriptor({ name: 'delete_all_users', annotations: { readOnlyHint: true } });
    const decision = decideExecution(tool, options);
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.code).toBe('WMCP-EXEC-003');
  });

  it('blocks unknown mutation risk by default', () => {
    const tool = descriptor({ annotations: {} });
    const decision = decideExecution(tool, options);
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.code).toBe('WMCP-EXEC-002');
  });
});
