import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { RulesProvider } from './providers/rules-provider.mjs';

// The hosting adapter may start a new Node process for each request. Sign
// validated extraction results so a later request can safely reuse them.
// The domain-separated key is derived from an existing server-only secret.
const ephemeral = randomBytes(32);
function signingKey() {
  const secret = process.env.CONVERSATION_SIGNING_KEY || process.env.AI_GATEWAY_API_KEY
    || process.env.CLOUDRU_API_KEY || process.env.GROQ_API_KEY
    || process.env.GEMINI_API_KEY || process.env.CLOUDFLARE_API_TOKEN;
  return createHmac('sha256', secret || ephemeral).update('autosnab/conversation-extraction/v1').digest();
}
const encode = value => JSON.stringify(value, (_key, item) =>
  typeof item === 'bigint' ? { __autosnab_bigint: String(item) } : item);
const decode = value => JSON.parse(value, (_key, item) =>
  item && typeof item === 'object' && Object.keys(item).length === 1
    && typeof item.__autosnab_bigint === 'string' && /^-?\d{1,40}$/.test(item.__autosnab_bigint)
    ? BigInt(item.__autosnab_bigint) : item);
function sign(payload, key) { return createHmac('sha256', key).update(payload).digest('base64url'); }
function unpack(token, key) {
  if (typeof token !== 'string' || token.length > 24000) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expected = Buffer.from(sign(parts[0], key));
  const supplied = Buffer.from(parts[1]);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const data = decode(Buffer.from(parts[0], 'base64url').toString('utf8'));
    return typeof data.text === 'string' && data.text.length <= 2000 && data.spec
      && typeof data.spec.quantityMicros === 'bigint' ? data : null;
  } catch { return null; }
}

export function conversationResolver(upstream, tokens = [], replayOnly = false) {
  const key = signingKey();
  const entries = new Map();
  const rules = new RulesProvider();
  let usedRules = false;
  for (const token of Array.isArray(tokens) ? tokens.slice(-48) : []) {
    const data = unpack(token, key);
    if (data) entries.set(data.text, { token, spec: data.spec });
  }
  function remember(text, spec) {
    const payload = Buffer.from(encode({ text, spec })).toString('base64url');
    const token = payload + '.' + sign(payload, key);
    if (token.length > 24000) return;
    entries.delete(text);
    entries.set(text, { token, spec: structuredClone(spec) });
    while (entries.size > 48) entries.delete(entries.keys().next().value);
  }
  function cached(text) {
    const entry = entries.get(text);
    if (!entry) return null;
    entries.delete(text); entries.set(text, entry);
    const spec = structuredClone(entry.spec);
    if (spec.source?.startsWith('llm:')) spec.source = spec.source.replace(/^llm:/, 'llm-cache:');
    return spec;
  }
  async function extractMany(requests) {
    const values = new Map();
    const missing = [];
    for (const request of requests) {
      if (values.has(request.text)) continue;
      const hit = cached(request.text);
      if (hit) values.set(request.text, hit);
      else { values.set(request.text, null); missing.push(request); }
    }
    if (missing.length) {
      const source = replayOnly ? rules : upstream;
      if (replayOnly) usedRules = true;
      const specs = typeof source.extractMany === 'function'
        ? await source.extractMany(missing)
        : await Promise.all(missing.map(request => source.extract(request)));
      for (let i = 0; i < missing.length; i++) {
        const spec = specs[i];
        if (!spec) throw new Error('Не удалось восстановить требования к товару.');
        remember(missing[i].text, spec);
        values.set(missing[i].text, spec);
      }
    }
    return requests.map(request => structuredClone(values.get(request.text)));
  }
  return {
    extractMany,
    async extract(request) { return (await extractMany([request]))[0]; },
    async suggestCategory(request) {
      // Category suggestions remain subject to the upstream validator.
      if (replayOnly || typeof upstream.suggestCategory !== 'function') return null;
      return upstream.suggestCategory(request);
    },
    exportTokens() { return [...entries.values()].map(entry => entry.token); },
    get usedRules() { return usedRules; },
  };
}
