import { AIProvider } from './provider.mjs';
import { RulesProvider } from './rules-provider.mjs';
import { EXTRACTION_SCHEMA } from './extraction-schema.mjs';
import { validateExtractedSpec } from '../request-parser.mjs';
import { extractRequestSemantics } from '../products.mjs';
import { parseQuantity } from '../units.mjs';

async function boundedJson(response, maxBytes = 262_144) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('Provider response exceeds 256 KiB');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Provider response body is empty');
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw new Error('Provider response exceeds 256 KiB'); }
    chunks.push(value);
  }
  const merged = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(merged));
}

export class OpenAICompatibleProvider extends AIProvider {
  constructor({ baseUrl = process.env.OPENAI_BASE_URL, apiKey = process.env.OPENAI_API_KEY, model = process.env.OPENAI_MODEL, timeoutMs = 20_000 } = {}) {
    super();
    if (!baseUrl || !model) throw new Error('OPENAI_BASE_URL and OPENAI_MODEL are required');
    const url = new URL(baseUrl);
    if (!['https:', 'http:'].includes(url.protocol) || (url.protocol === 'http:' && !['127.0.0.1','localhost','[::1]'].includes(url.hostname))) {
      throw new Error('External OpenAI-compatible endpoints must use HTTPS');
    }
    this.endpoint = url.toString().replace(/\/$/, '').endsWith('/chat/completions')
      ? url.toString() : `${url.toString().replace(/\/$/, '')}/chat/completions`;
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs;
  }

  async extract(request) {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}) },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        model: this.model, temperature: 0, max_tokens: 512, stream: false,
        ...(process.env.OPENAI_REASONING_EFFORT ? { reasoning_effort: process.env.OPENAI_REASONING_EFFORT } : {}),
        response_format: { type: 'json_schema', json_schema: { name: 'request_parameters', strict: false, schema: EXTRACTION_SCHEMA } },
        messages: [
          { role: 'system', content: 'Извлеки только параметры заявки в JSON по схеме. Не выбирай товар, offer_id, цену, упаковки или поставщика. Не додумывай отсутствующие свойства. Разрешай замену только при явном разрешении конкретной замены.' },
          { role: 'user', content: request.text },
        ],
      }),
    });
    if (!response.ok) throw new Error(`OpenAI-compatible HTTP ${response.status}`);
    let payload;
    try { payload = await boundedJson(response); }
    catch (error) { throw new Error(`OpenAI-compatible response JSON is invalid: ${error.message}`); }
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('OpenAI-compatible response has no message content');
    let raw;
    try { raw = JSON.parse(content); } catch { throw new Error('OpenAI-compatible provider returned invalid JSON'); }
    const spec = validateExtractedSpec(raw, `openai-compatible:${this.model}`);
    const knownQuantity = parseQuantity(request.text);
    const known = extractRequestSemantics(request.text);
    if (!knownQuantity || spec.quantityMicros !== knownQuantity.quantityMicros || spec.unit !== knownQuantity.unit) throw new Error('Provider quantity/unit conflicts with deterministic parsing');
    if (known.category && spec.category !== known.category) throw new Error('Provider category conflicts with deterministic source parsing');
    if (!spec.category) throw new Error('Provider could not identify a supported product category');
    // Let the model resolve a supported category only when deterministic rules
    // cannot. Attribute constraints still come from text-grounded local rules.
    const semantic = known.category ? known : extractRequestSemantics(`${spec.category} ${request.text}`);
    const evidencedAttributes = semantic.attributes;
    for (const [key, value] of Object.entries(evidencedAttributes)) {
      if (key in spec.attributes && spec.attributes[key] !== value) throw new Error(`Provider attribute conflicts with source text: ${key}`);
      if (!(key in spec.attributes)) spec.attributes[key] = value;
    }
    for (const [key, value] of Object.entries(spec.attributes)) {
      if (!(key in evidencedAttributes) || evidencedAttributes[key] !== value) throw new Error(`Provider invented an unsupported attribute: ${key}`);
    }
    spec.category = known.category ?? spec.category;
    for (const [key, values] of Object.entries(spec.negativeAttributes)) {
      if (JSON.stringify(values) !== JSON.stringify(semantic.negativeAttributes[key] ?? [])) throw new Error(`Provider invented an unsupported exclusion: ${key}`);
    }
    for (const [key, values] of Object.entries(spec.allowedSubstitutions)) {
      if (values.some((value) => !(semantic.allowedSubstitutions[key] ?? []).includes(value))) throw new Error(`Provider invented an unapproved substitution: ${key}`);
    }
    spec.allowedSubstitutions = semantic.allowedSubstitutions;
    spec.negativeAttributes = semantic.negativeAttributes;
    if (spec.unresolvedConstraints.some((value) => !semantic.unresolvedConstraints.includes(value))) throw new Error('Provider invented an unresolved constraint');
    spec.unresolvedConstraints = semantic.unresolvedConstraints;
    return spec;
  }
}

export class AutoProvider extends AIProvider {
  constructor() { super(); this.rules = new RulesProvider(); }
  async extract(request) {
    try { return await new OpenAICompatibleProvider().extract(request); }
    catch (error) {
      const spec = await this.rules.extract(request);
      spec.source = 'rules-fallback';
      spec.providerError = error.message;
      return spec;
    }
  }
}

export function createProvider(name = process.env.AI_PROVIDER || 'rules') {
  if (name === 'rules') return new RulesProvider();
  if (name === 'openai-compatible' || name === 'openai') return new OpenAICompatibleProvider();
  if (name === 'auto') return new AutoProvider();
  throw new Error(`Unknown AI provider: ${name}`);
}
