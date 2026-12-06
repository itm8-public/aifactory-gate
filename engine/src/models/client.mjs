const TIMEOUT_MS = 120_000;

export function createModelClient({ endpoint, token, fetchImpl = fetch }) {
  if (!/^https:\/\/[a-z0-9.-]+(\/[\w.-]+)*\/?$/i.test(endpoint ?? '')) throw new Error('model endpoint must be an https URL');
  if (!token) throw new Error('model token is missing');
  const url = `${endpoint.replace(/\/$/, '')}/openai/v1/chat/completions`;

  return async function complete({ deployment, system, user, schema, schemaName, structured = true, temperature }) {
    const body = {
      model: deployment,
      ...(temperature === undefined ? {} : { temperature }),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: structured
        ? { type: 'json_schema', json_schema: { name: schemaName, strict: true, schema } }
        : { type: 'json_object' },
    };
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      let code = '';
      try {
        const body = await res.json();
        code = String(body?.error?.code ?? body?.error?.innererror?.code ?? '').replace(/[^\w.-]/g, '').slice(0, 40);
      } catch {
      }
      throw new Error(`${deployment}: HTTP ${res.status}${code ? ` (${code})` : ''}`);
    }
    const json = await res.json();
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error(`${deployment}: no message content`);
    let data;
    try {
      data = JSON.parse(content);
    } catch {
      throw new Error(`${deployment}: answer is not JSON`);
    }
    const problem = validate(data, schema);
    if (problem) throw new Error(`${deployment}: answer does not match the schema (${problem})`);
    return { data, usage: json.usage ?? {} };
  };
}

export function validate(value, schema, at = '$') {
  if (schema.enum && !schema.enum.includes(value)) return `${at} not one of ${schema.enum.join(', ')}`;
  switch (schema.type) {
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return `${at} is not an object`;
      for (const key of schema.required ?? []) if (!(key in value)) return `${at}.${key} is missing`;
      for (const [key, sub] of Object.entries(schema.properties ?? {})) {
        if (key in value) {
          const p = validate(value[key], sub, `${at}.${key}`);
          if (p) return p;
        }
      }
      return null;
    }
    case 'array': {
      if (!Array.isArray(value)) return `${at} is not an array`;
      if (schema.maxItems !== undefined && value.length > schema.maxItems) return `${at} has more than ${schema.maxItems} items`;
      for (let i = 0; i < value.length; i++) {
        const p = validate(value[i], schema.items, `${at}[${i}]`);
        if (p) return p;
      }
      return null;
    }
    case 'string':
      return typeof value === 'string' ? null : `${at} is not a string`;
    case 'integer':
      return Number.isInteger(value) ? null : `${at} is not an integer`;
    default:
      return null;
  }
}
