import { describe, expect, it } from 'vitest';
import { inspectJsonSchema, validateJsonSchema } from '../src/schema.js';

describe('safe live tool schema validation', () => {
  it('validates input against a supported schema without changing it', () => {
    const schema = {
      type: 'object',
      properties: { query: { type: 'string', minLength: 1 } },
      required: ['query'],
      additionalProperties: false,
    };
    const input = { query: 42, extra: true };
    const before = structuredClone(input);

    expect(inspectJsonSchema(schema).valid).toBe(true);
    expect(validateJsonSchema(schema, input).valid).toBe(false);
    expect(input).toEqual(before);
  });

  it('rejects remote references and regular expressions before compiling', () => {
    expect(inspectJsonSchema({ type: 'object', $ref: 'https://example.invalid/schema' }).valid).toBe(false);
    expect(inspectJsonSchema({ type: 'string', pattern: '(a+)+$' }).valid).toBe(false);
  });

  it('reports valid schema definitions independently from empty-input validation', () => {
    expect(inspectJsonSchema({ type: 'object', required: ['id'] }).valid).toBe(true);
    expect(validateJsonSchema({ type: 'object', required: ['id'] }, {}).valid).toBe(false);
  });
});
