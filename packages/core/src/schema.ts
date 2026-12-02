import Ajv, { type AnySchema } from 'ajv';

const MAX_SCHEMA_BYTES = 64 * 1024;
const MAX_SCHEMA_DEPTH = 16;
const MAX_SCHEMA_NODES = 1_000;
const SAFE_KEYWORDS = new Set([
  '$schema', 'title', 'description', 'default', 'examples', 'deprecated', 'readOnly', 'writeOnly',
  'type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
  'minLength', 'maxLength', 'minItems', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties',
  'anyOf', 'oneOf', 'allOf', 'not',
]);
const SCHEMA_MAP_KEYWORDS = new Set(['properties']);
const SCHEMA_SINGLE_KEYWORDS = new Set(['additionalProperties', 'items', 'not']);
const SCHEMA_ARRAY_KEYWORDS = new Set(['anyOf', 'oneOf', 'allOf']);

export interface SchemaIssue {
  keyword: string;
  location: string;
  message: string;
}

export interface SafeSchemaResult {
  valid: boolean;
  issues: SchemaIssue[];
}

function inspectSchema(value: unknown): string | undefined {
  const serialized = JSON.stringify(value);
  if (serialized.length > MAX_SCHEMA_BYTES) return `schema exceeds ${MAX_SCHEMA_BYTES} characters`;

  let nodes = 0;
  const visit = (schema: unknown, depth: number, location: string): string | undefined => {
    nodes += 1;
    if (nodes > MAX_SCHEMA_NODES) return `schema has more than ${MAX_SCHEMA_NODES} nodes`;
    if (depth > MAX_SCHEMA_DEPTH) return `schema exceeds maximum depth ${MAX_SCHEMA_DEPTH}`;
    if (typeof schema === 'boolean') return undefined;
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return `schema at ${location || '/'} must be an object or boolean`;

    for (const [key, child] of Object.entries(schema)) {
      const childLocation = `${location}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
      if (!SAFE_KEYWORDS.has(key)) return `unsupported or unsafe schema keyword at ${childLocation}`;
      if (key === '$schema' && child !== 'http://json-schema.org/draft-07/schema#') {
        return `unsupported schema dialect at ${childLocation}`;
      }
      if (SCHEMA_MAP_KEYWORDS.has(key)) {
        if (!child || typeof child !== 'object' || Array.isArray(child)) return `expected a schema map at ${childLocation}`;
        for (const [name, propertySchema] of Object.entries(child)) {
          const issue = visit(propertySchema, depth + 1, `${childLocation}/${name.replaceAll('~', '~0').replaceAll('/', '~1')}`);
          if (issue) return issue;
        }
      } else if (SCHEMA_SINGLE_KEYWORDS.has(key)) {
        const issue = visit(child, depth + 1, childLocation);
        if (issue) return issue;
      } else if (SCHEMA_ARRAY_KEYWORDS.has(key)) {
        if (!Array.isArray(child)) return `expected an array of schemas at ${childLocation}`;
        for (let index = 0; index < child.length; index += 1) {
          const issue = visit(child[index], depth + 1, `${childLocation}/${index}`);
          if (issue) return issue;
        }
      }
    }
    return undefined;
  };

  try {
    return visit(value, 0, '');
  } catch {
    return 'schema is not JSON-serializable';
  }
}

function compileSchema(schema: unknown): { validate?: ReturnType<Ajv['compile']>; issue?: SchemaIssue } {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return { issue: { keyword: 'schema', location: '/', message: 'tool input schema must be a JSON object' } };
  }
  const unsafeReason = inspectSchema(schema);
  if (unsafeReason) return { issue: { keyword: 'safety', location: '/', message: unsafeReason } };

  try {
    const ajv = new Ajv({
      strict: true,
      // A required property that is absent from `properties` is legal JSON Schema but
      // trips Ajv's strictRequired check, so it is validated as a normal schema.
      strictRequired: false,
      allErrors: false,
      coerceTypes: false,
      removeAdditional: false,
      useDefaults: false,
      validateSchema: true,
      ownProperties: true,
      messages: true,
    });
    return { validate: ajv.compile(schema as AnySchema) };
  } catch (error) {
    return {
      issue: { keyword: 'compile', location: '/', message: error instanceof Error ? error.message : 'schema compilation failed' },
    };
  }
}

/** Compile an untrusted, live tool schema using a deliberately small JSON Schema subset. */
export function inspectJsonSchema(schema: unknown): SafeSchemaResult {
  const result = compileSchema(schema);
  return result.issue
    ? { valid: false, issues: [result.issue] }
    : { valid: true, issues: [] };
}

/** Validate input without coercion, mutation, custom formats, or remote schema references. */
export function validateJsonSchema(schema: unknown, input: unknown): SafeSchemaResult {
  const result = compileSchema(schema);
  if (result.issue || !result.validate) {
    return { valid: false, issues: result.issue ? [result.issue] : [] };
  }
  try {
    const valid = result.validate(input) === true;
    const issues = valid ? [] : (result.validate.errors ?? []).slice(0, 20).map((error) => ({
      keyword: error.keyword,
      location: error.instancePath || '/',
      message: error.message ?? 'schema validation failed',
    }));
    return { valid, issues };
  } catch {
    return { valid: false, issues: [{ keyword: 'validation', location: '/', message: 'input could not be safely validated' }] };
  }
}
