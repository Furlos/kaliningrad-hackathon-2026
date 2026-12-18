import { AIProvider } from './provider.mjs';
import { RulesProvider } from './rules-provider.mjs';
import { extractRequestSemantics } from '../products.mjs';

// Only publish fixed categories; never forward upstream messages, bodies or credentials.
function failureKind(error) {
  if (Number.isInteger(error?.status)) return 'http_' + error.status +
    (Number.isInteger(error.providerCode) ? '_cf_' + error.providerCode : '');
  if (error?.name === 'TimeoutError') return 'timeout';
  const code = error?.cause?.code;
  if (['ENOTFOUND','ECONNRESET','EAI_AGAIN','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_SOCKET','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','ENETUNREACH'].includes(code)) return code;
  switch (error?.message) {
    case 'fetch failed': return 'transport';
    case 'Invalid OpenAI-compatible response': return 'invalid_envelope';
    case 'OpenAI-compatible response has no message content': return 'missing_content';
    case 'OpenAI-compatible provider returned invalid JSON': return 'invalid_json';
    case 'Provider returned an invalid extraction batch': return 'invalid_batch';
    case 'Cloud.ru output truncated': return 'output_limit';
    default: return 'invalid_response_or_network';
  }
}

const clone = (x) => structuredClone(x);
const sourceName = route => route.name === 'gateway' && route.provider.cloudRu ? 'cloudru' : route.name;
const externalSource = (name, model) => 'llm:' + name + ':' + model;
const cachedSource = (source) => source?.startsWith('llm:') ? source.replace(/^llm:/, 'llm-cache:') : source;
const safeModel = (model, fallback) => typeof model === 'string' && /^[A-Za-z0-9._/@:-]{1,120}$/.test(model) ? model : fallback;

/** Bounded, process-local router. It never gives a model access to the catalog or pricing. */
export class RoutedProvider extends AIProvider {
  constructor(routes, { now = Date.now, cacheTtlMs = 300_000, cacheMax = 256, maxConcurrent = 2 } = {}) {
    super();
    this.routes = routes.map((route) => ({ ...route, times: [], day: -1, daily: 0, cooldownUntil: 0 }));
    this.rules = new RulesProvider();
    this.cache = new Map();
    this.inFlight = new Map();
    this.now = now;
    this.cacheTtlMs = cacheTtlMs;
    this.cacheMax = cacheMax;
    this.maxConcurrent = maxConcurrent;
  }

  // The live server enables this guard. Offline CLI and tests never call out on import.
  async checkGateway(probe) {
    const route = this.routes.find(r => sourceName(r) === 'cloudru');
    if (!route || route.checking || route.inventory === 'available') return;
    route.checking = true;
    route.inventory ??= 'checking';
    try {
      route.inventory = await probe(route.provider.model, route.provider.apiKey);
    } catch { route.inventory = 'unreachable'; }
    finally { route.checking = false; }
  }

  status() {
    return { mode: 'router', configured: this.routes.length,
      routes: this.routes.map((r) => ({ name: sourceName(r), model: r.provider.model, inventory: r.inventory, last_ms: r.lastMs, last_result: r.lastResult ?? 'not_called', last_rejections:r.lastRejections??{} })) };
  }

  reserve(route) {
    if (route.inventory && route.inventory !== 'available') return false;
    const now = this.now();
    const day = Math.floor(now / 86_400_000);
    if (route.day !== day) { route.day = day; route.daily = 0; }
    route.times = route.times.filter((time) => time > now - 60_000);
    if (route.cooldownUntil > now || route.daily >= route.rpd || route.times.length >= route.rpm) return false;
    route.times.push(now);
    route.daily++;
    return true;
  }

  cacheRead(text) {
    const entry = this.cache.get(text);
    if (!entry || entry.expires <= this.now()) { this.cache.delete(text); return null; }
    this.cache.delete(text);
    this.cache.set(text, entry);
    const value = clone(entry.spec);
    value.source = cachedSource(value.source);
    if (value.suggestionSource) value.suggestionSource = cachedSource(value.suggestionSource);
    return value;
  }

  cacheWrite(text, spec) {
    this.cache.delete(text);
    this.cache.set(text, { expires: this.now() + this.cacheTtlMs, spec: clone(spec) });
    while (this.cache.size > this.cacheMax) this.cache.delete(this.cache.keys().next().value);
  }

  async runGroup(entries) {
    const resolved = new Map();
    const failures = new Map();
    let pending = entries;
    let attempts = 0;
    const deadline = performance.now() + 26_000;
    for (const route of this.routes) {
      if (!pending.length || attempts >= 2) break;
      // Both HTTP adapters abort the request (including body reads) at timeoutMs.
      if ((route.provider.timeoutMs ?? 7000) > deadline - performance.now()) break;
      if (!this.reserve(route)) {
        const reason = route.inventory && route.inventory !== 'available' ? 'inventory_unavailable' : 'route_budget_or_cooldown';
        for (const entry of pending) failures.set(entry.text, reason);
        continue;
      }
      attempts++;
      const attemptStart = performance.now();
      try {
        const responses = await route.provider.extractBatch(pending.map(({ text }) => ({ text })));
        if (!Array.isArray(responses) || responses.length !== pending.length) throw new Error('Invalid provider batch');
        const next = [];
        route.lastRejections={};
        pending.forEach((entry, index) => {
          const spec = responses[index];
          if (!spec || spec.validationError || (entry.baseline.category && entry.baseline.category !== spec.category)) {
            const code=['schema','evidence','quantity_or_unit','category','polarity_or_permission','attributes','packaging'].includes(spec?.validationError)?spec.validationError:spec?'category':'schema';
            route.lastRejections[code]=(route.lastRejections[code]??0)+1;
            failures.set(entry.text, 'validation_' + code);
            next.push(entry);return;
          }
          const source = externalSource(sourceName(route), safeModel(spec.modelUsed, route.provider.model));
          // Unknown product categories are suggestions, never silently accepted substitutions.
          // Require a new explicit user category before making any procurement decision.
          const verified = entry.baseline.category
            ? { ...spec, source }
            : { ...entry.baseline, source: 'rules-fallback', suggestedCategory: spec.category, suggestionSource: source };
          this.cacheWrite(entry.text, verified);
          resolved.set(entry.text, verified);
          failures.delete(entry.text);
        });
        route.lastResult = next.length === pending.length ? 'validation_rejected' : next.length ? 'partial_success' : 'success';
        if (next.length === pending.length) route.cooldownUntil = this.now() + 10_000;
        pending = next;
      } catch (error) {
        route.lastRejections={};
        const status = error?.status;
        route.lastResult = failureKind(error);
        for (const entry of pending) failures.set(entry.text, route.lastResult);
        if (route.inventory && ['UND_ERR_CONNECT_TIMEOUT','ENOTFOUND','ECONNRESET','EAI_AGAIN','ENETUNREACH'].includes(route.lastResult)) {
          route.inventory = 'unreachable';
        }
        console.warn('[AI router] ' + route.name + ': ' + route.lastResult);
        const duration = status === 401 || status === 403 ? 900_000 :
          status === 429 ? Math.min(86_400_000, Math.max(60_000, Number(error.retryAfterMs) || 0)) : 20_000;
        route.cooldownUntil = this.now() + duration;
      } finally {
        route.lastMs = Math.round(performance.now() - attemptStart);
      }
    }
    return { resolved, failures };
  }

  async extractMany(requests) {
    if (!Array.isArray(requests) || requests.length > 24) throw new Error('Extraction supports at most 24 requests');
    if (requests.some((r) => typeof r?.text !== 'string' || !r.text.trim() || r.text.length > 2000)) throw new Error('Each request must contain 1–2000 characters');
    const baselines = await Promise.all(requests.map(async r=>{
      try{return await this.rules.extract(r);}
      catch(error){
        if(!/positive quantity|Invalid decimal|Precision exceeds|Unsupported unit/i.test(error.message))throw error;
        return {category:extractRequestSemantics(r.text).category,quantityMicros:0n,unit:'pcs',attributes:{},negativeAttributes:{},allowedSubstitutions:{},unresolvedConstraints:['quantity_unresolved'],invalidQuantity:true,source:'rules'};
      }
    }));
    const resolved = new Map();
    const failures = new Map();
    const missing = new Map();
    requests.forEach((request, index) => {
      const text = request.text;
      if (resolved.has(text) || missing.has(text)) return;
      const cached = this.cacheRead(text);
      if (cached) resolved.set(text, cached);
      else missing.set(text, { text, baseline: baselines[index] });
    });
    // One external batch per extraction attempt, at most two attempts total.
    // Oversized/remaining items go to the deterministic parser, not a long request queue.
    const group = [];
    const groupLimit = Math.min(8,...this.routes.map(r=>r.batchSize??8));
    let chars = 0;
    for (const entry of missing.values()) {
      if (group.length >= groupLimit || chars + entry.text.length > 6000) break;
      group.push(entry);
      chars += entry.text.length;
    }
    if (group.length && this.routes.length) {
      const key = JSON.stringify(group.map((r) => r.text));
      let task = this.inFlight.get(key);
      if (!task && this.inFlight.size < this.maxConcurrent) {
        task = this.runGroup(group).finally(() => this.inFlight.delete(key));
        this.inFlight.set(key, task);
      }
      if (task) {
        const result = await task;
        for (const [text, spec] of result.resolved) resolved.set(text, spec);
        for (const [text, reason] of result.failures) failures.set(text, reason);
      }
    }
    return requests.map((r, index) => resolved.has(r.text) ? clone(resolved.get(r.text)) :
      { ...baselines[index], source: 'rules-fallback', providerError: failures.get(r.text)
        ?? (this.routes.length ? 'external_unavailable_or_budget' : 'no_configured_provider') });
  }

  async extract(request) { return (await this.extractMany([request]))[0]; }

  async suggestCategory(request) {
    const spec = await this.extract(request);
    return spec.suggestedCategory ? { category: spec.suggestedCategory, source: spec.suggestionSource } : null;
  }
}

