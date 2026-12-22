import { AppError } from '../lib/errors.js';

// Keys like "$gt" or "a.b" are never legitimate input; reject them at any depth
// so they cannot reach a MongoDB filter (SEC-01).
function findUnsafeKey(value, path = []) {
  if (value === null || typeof value !== 'object') return null;
  for (const [key, child] of Object.entries(value)) {
    if (key.includes('$') || key.includes('.')) return [...path, key];
    const found = findUnsafeKey(child, [...path, key]);
    if (found) return found;
  }
  return null;
}

const validationFailed = (fields) =>
  new AppError(400, 'VALIDATION_FAILED', 'Some of the information sent is not valid.', { fields });

// Parses params, query and body with strict zod schemas. Parsed values land on
// req.valid; handlers never read req.body directly.
export function validate(schemas) {
  return (req, res, next) => {
    req.valid = {};
    const fields = [];
    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      const input = req[part] ?? {};
      const unsafe = findUnsafeKey(input);
      if (unsafe) {
        fields.push({ location: part, path: unsafe.join('.'), message: 'Unsupported field name' });
        continue;
      }
      if (!schema) continue;
      const result = schema.safeParse(input);
      if (result.success) {
        req.valid[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          const path = issue.code === 'unrecognized_keys' ? [...issue.path, ...issue.keys] : issue.path;
          // zod messages describe the rule, never the submitted value
          fields.push({ location: part, path: path.join('.'), message: issue.code === 'unrecognized_keys' ? 'Unknown field' : issue.message });
        }
      }
    }
    if (fields.length > 0) throw validationFailed(fields);
    next();
  };
}
