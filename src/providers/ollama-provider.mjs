import { AIProvider } from './provider.mjs';
import { RulesProvider } from './rules-provider.mjs';
import { validateExtractedSpec } from '../request-parser.mjs';
import { extractRequestSemantics } from '../products.mjs';
import { parseQuantity } from '../units.mjs';
import { EXTRACTION_SCHEMA } from './extraction-schema.mjs';

export { EXTRACTION_SCHEMA };

export class OllamaProvider extends AIProvider {
  constructor({ model = 'qwen3:0.6b', endpoint = 'http://127.0.0.1:11434/api/chat', timeoutMs = 30_000 } = {}) {
    super();
    const url = new URL(endpoint);
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      throw new Error('Ollama endpoint must remain loopback-only');
    }
    this.model = model;
    this.endpoint = endpoint;
    this.timeoutMs = timeoutMs;
  }

  async extract(request) {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        model: this.model,
        stream: false,
        think: false,
        format: EXTRACTION_SCHEMA,
        options: { temperature: 0 },
        messages: [
          { role: 'system', content: 'Извлеки только поля запроса в JSON по схеме. Не выбирай товар, offer_id, цену, упаковки или поставщика. Не додумывай отсутствующие свойства. Разрешай замену только когда в тексте есть явное разрешение на конкретную замену.' },
          { role: 'user', content: request.text },
        ],
      }),
    });
    if (!response.ok) throw new Error(`Ollama HTTP ${response.status}`);
    const payload = await response.json();
    if (typeof payload.message?.content !== 'string') throw new Error('Ollama response has no message.content');
    let extracted;
    try { extracted = JSON.parse(payload.message.content); }
    catch { throw new Error('Ollama returned invalid JSON'); }
    const spec = validateExtractedSpec(extracted, `ollama:${this.model}`);
    const knownQuantity = parseQuantity(request.text);
    const known = extractRequestSemantics(request.text);
    if (!knownQuantity || spec.quantityMicros !== knownQuantity.quantityMicros || spec.unit !== knownQuantity.unit) {
      throw new Error('Ollama quantity/unit conflicts with deterministic text parsing');
    }
    if (known.category && spec.category !== known.category) throw new Error('Ollama category conflicts with deterministic text parsing');
    for (const [key, value] of Object.entries(known.attributes)) {
      if (key in spec.attributes && spec.attributes[key] !== value) throw new Error(`Ollama attribute conflicts with source text: ${key}`);
      spec.attributes[key] = value;
    }
    for (const [key, values] of Object.entries(spec.allowedSubstitutions)) {
      const explicitlyAllowed = known.allowedSubstitutions[key] ?? [];
      if (values.some((value) => !explicitlyAllowed.includes(value))) {
        throw new Error(`Ollama invented an unapproved substitution: ${key}`);
      }
    }
    spec.allowedSubstitutions = known.allowedSubstitutions;
    spec.negativeAttributes = { ...spec.negativeAttributes, ...known.negativeAttributes };
    spec.unresolvedConstraints = [...new Set([...spec.unresolvedConstraints, ...known.unresolvedConstraints])];
    return spec;
  }
}

export function createProvider(name = 'rules') {
  if (name === 'rules') return new RulesProvider();
  if (name === 'ollama') return new OllamaProvider({ model: process.env.OLLAMA_MODEL || 'qwen3:0.6b' });
  if (name === 'api') throw new Error('External API provider is not configured');
  throw new Error(`Unknown AI provider: ${name}`);
}
