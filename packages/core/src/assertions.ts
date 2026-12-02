/**
 * RFC 9.3 / 9.3 assertion helpers.
 *
 * Assertions are deterministic. No configuration file can execute arbitrary code.
 */

/** RFC 9: JSON Pointer is the canonical assertion location syntax. */
export function resolvePointer(document: unknown, pointer: string): { found: boolean; value?: unknown } {
  if (pointer === '' || pointer === '/') return { found: true, value: document };
  if (!pointer.startsWith('/')) return { found: false };

  let current: unknown = document;
  for (const rawToken of pointer.split('/').slice(1)) {
    const token = rawToken.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(token)) return { found: false };
      const index = Number(token);
      if (index >= current.length) return { found: false };
      current = current[index];
      continue;
    }
    if (current && typeof current === 'object') {
      const record = current as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(record, token)) return { found: false };
      current = record[token];
      continue;
    }
    return { found: false };
  }
  return { found: true, value: current };
}

export type ComparisonOutcome = { passed: boolean; message: string };

function asComparable(value: unknown): string | number | boolean | null {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return JSON.stringify(value);
}

/** RFC 9.3: the assertion operator set is fixed, documented, and side-effect free. */
export function evaluateAssertion(
  actual: unknown,
  operator: string,
  expected?: unknown,
): ComparisonOutcome {
  switch (operator) {
    case 'exists':
      return actual === undefined
        ? { passed: false, message: 'Expected a value at the pointer, but none was present' }
        : { passed: true, message: 'Value exists at the pointer' };
    case 'notExists':
      return actual === undefined
        ? { passed: true, message: 'No value present at the pointer, as expected' }
        : { passed: false, message: 'Expected no value at the pointer, but one was present' };
    case 'equals':
      return asComparable(actual) === asComparable(expected)
        ? { passed: true, message: 'Value equals the expected value' }
        : { passed: false, message: `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}` };
    case 'notEquals':
      return asComparable(actual) !== asComparable(expected)
        ? { passed: true, message: 'Value differs from the expected value' }
        : { passed: false, message: `Expected a value different from ${JSON.stringify(expected)}` };
    case 'contains': {
      if (typeof actual === 'string') {
        return actual.includes(String(expected ?? ''))
          ? { passed: true, message: 'String contains the expected substring' }
          : { passed: false, message: `String does not contain ${JSON.stringify(expected)}` };
      }
      if (Array.isArray(actual)) {
        return actual.some((item) => asComparable(item) === asComparable(expected))
          ? { passed: true, message: 'Array contains the expected item' }
          : { passed: false, message: `Array does not contain ${JSON.stringify(expected)}` };
      }
      return { passed: false, message: 'Value is not a string or array, so it cannot contain the expected item' };
    }
    case 'matches': {
      const text = typeof actual === 'string' ? actual : JSON.stringify(actual ?? null);
      try {
        // Bounded, anchored regular expression. Catastrophic backtracking is not accepted here.
        const pattern = new RegExp(`^(?:${String(expected ?? '')})$`);
        return pattern.test(text)
          ? { passed: true, message: 'Value matches the expected pattern' }
          : { passed: false, message: `Value does not match ${JSON.stringify(expected)}` };
      } catch {
        return { passed: false, message: 'The expected pattern is not a valid regular expression' };
      }
    }
    case 'greaterThan': {
      const left = typeof actual === 'number' ? actual : Number(actual);
      const right = typeof expected === 'number' ? expected : Number(expected);
      if (!Number.isFinite(left) || !Number.isFinite(right)) {
        return { passed: false, message: 'greaterThan requires numeric values' };
      }
      return left > right
        ? { passed: true, message: `Value ${left} is greater than ${right}` }
        : { passed: false, message: `Value ${left} is not greater than ${right}` };
    }
    case 'lessThan': {
      const left = typeof actual === 'number' ? actual : Number(actual);
      const right = typeof expected === 'number' ? expected : Number(expected);
      if (!Number.isFinite(left) || !Number.isFinite(right)) {
        return { passed: false, message: 'lessThan requires numeric values' };
      }
      return left < right
        ? { passed: true, message: `Value ${left} is less than ${right}` }
        : { passed: false, message: `Value ${left} is not less than ${right}` };
    }
    case 'lengthEquals': {
      const length = Array.isArray(actual)
        ? actual.length
        : typeof actual === 'string'
          ? actual.length
          : actual && typeof actual === 'object'
            ? Object.keys(actual).length
            : undefined;
      if (length === undefined) return { passed: false, message: 'lengthEquals requires an array, string, or object' };
      return length === expected
        ? { passed: true, message: `Length ${length} equals the expected length` }
        : { passed: false, message: `Expected length ${String(expected)}, received ${length}` };
    }
    case 'isTrue':
      return actual === true
        ? { passed: true, message: 'Value is true' }
        : { passed: false, message: `Expected true, received ${JSON.stringify(actual)}` };
    case 'isFalse':
      return actual === false
        ? { passed: true, message: 'Value is false' }
        : { passed: false, message: `Expected false, received ${JSON.stringify(actual)}` };
    default:
      return { passed: false, message: `Unknown assertion operator: ${operator}` };
  }
}
