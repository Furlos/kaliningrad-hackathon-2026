import { processBatch, processOne } from './batch.mjs';
import { decimalToMicros, fromMicros, validateCatalog } from './catalog.mjs';
import { makeResult } from './explain.mjs';
import { findCandidates, chooseOffer } from './matching.mjs';
import { normalizeUnitAmount } from './units.mjs';
import { optimizeBasket as runBasketOptimizer, DEFAULT_TARIFFS } from '../modules/basket-optimizer/optimizer.js';
import { validateExtractedSpec } from './request-parser.mjs';

const publicOffer = (offer) => {
  const { pack_quantity_micros: _internal, ...result } = offer;
  return result;
};
function assertText(text, label = 'request.text') {
  if (typeof text !== 'string' || !text.trim() || text.length > 2000) throw new Error(`${label} must contain 1–2000 characters`);
}
function assertId(id) {
  if (typeof id !== 'string' || !id.trim() || id.length > 128) throw new Error('request_id must contain 1–128 characters');
}
async function mapLimit(values, limit, mapFn) {
  const result = Array(values.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= values.length) return;
      result[index] = await mapFn(values[index], index);
    }
  }));
  return result;
}
const candidateView = ({ offer, compatibility, calculation }) => ({
  offer_id: offer.offer_id, supplier_id: offer.supplier_id, name: offer.name,
  status: compatibility.level, packs: calculation.packs,
  quantity: fromMicros(calculation.quantityMicros), unit: offer.base_unit,
  surplus: fromMicros(calculation.excessMicros), pack_price_rub: offer.pack_price_rub,
  total_rub: calculation.totalRub, stock_packs: offer.stock_packs,
  substitutions: compatibility.mismatches,
});

function packShortageExplanation(spec,catalog) {
  if (!spec.packConstraint) return null;
  const eligible = catalog.filter(offer => awaitlessMatching.classifyCompatibility(spec,offer).accepted);
  const maximum = eligible.reduce((max,offer) => {
    const stock = BigInt(offer.stock_packs) * offer.pack_quantity_micros;
    return stock > max ? stock : max;
  },0n);
  const unit = {kg:'кг',l:'л',pcs:'шт'}[spec.unit] ?? spec.unit;
  const pack = spec.packConstraint.unit === 'kg' && spec.packConstraint.quantityMicros < 1_000_000n
    ? fromMicros(spec.packConstraint.quantityMicros)*1000 + ' г'
    : fromMicros(spec.packConstraint.quantityMicros) + ' ' + ({kg:'кг',l:'л',pcs:'шт'}[spec.packConstraint.unit]);
  const number = value => String(fromMicros(value)).replace('.',',');
  if (!eligible.length) return 'Нет подходящего предложения с обязательной фасовкой ' + pack + '.';
  if (maximum < spec.quantityMicros) return 'Фасовка ' + pack + ': нужно ' + number(spec.quantityMicros) + ' ' + unit + ', доступно максимум ' + number(maximum) + ' ' + unit + ' у одного предложения. Другую фасовку без разрешения не подбираю.';
  return null;
}

export async function quoteOne(request, catalog, provider) {
  if (!request) throw new Error('request_id and text are required');
  assertId(request.request_id);
  assertText(request.text);
  const raw = await provider.extract(request);
  const spec = raw.quantityMicros === undefined ? validateExtractedSpec(raw, provider.constructor.name) : raw;
  const choice = chooseOffer(spec, catalog);
  const result = makeResult(request.request_id, spec, choice);
  if (!choice.selected) result.explanation = packShortageExplanation(spec,catalog) ?? result.explanation;
  return { ...result, requested_quantity: fromMicros(spec.quantityMicros), requested_unit: spec.unit,
    fulfilled_quantity: result.quantity, surplus: choice.selected ? fromMicros(choice.selected.calculation.excessMicros) : null,
    provider: raw.source ?? provider.constructor.name, ...(raw.providerError ? { provider_error: raw.providerError } : {}) };
}

export async function compareOffers(request, catalog, provider) {
  if (!request) throw new Error('request.text must be a string');
  assertText(request.text);
  if (request.request_id !== undefined) assertId(request.request_id);
  const spec = await provider.extract(request);
  const matches = findCandidates(spec, catalog);
  return { request_id: request.request_id ?? null, status: matches.length ? 'ok' : 'no_match', provider: spec.source ?? provider.constructor.name, offers: matches.map(candidateView) };
}

export async function recalculateQuantity(input, catalog, provider) {
  if (!input || input.quantity === undefined) throw new Error('text and quantity are required');
  assertText(input.text, 'text');
  if (input.request_id !== undefined) assertId(input.request_id);
  const spec = await provider.extract({ text: input.text });
  const changed = normalizeUnitAmount(input.quantity, input.unit ?? spec.unit);
  const updated = { ...spec, quantityMicros: changed.quantityMicros, unit: changed.unit };
  const choice = chooseOffer(updated, catalog);
  const result = makeResult(input.request_id ?? 'dialog', updated, choice);
  if (!choice.selected) result.explanation = packShortageExplanation(updated,catalog) ?? result.explanation;
  const fulfilled = result.quantity;
  const requested = fromMicros(changed.quantityMicros);
  return { ...result, requested_quantity: requested, requested_unit: changed.unit, fulfilled_quantity: fulfilled, surplus: choice.selected ? fromMicros(choice.selected.calculation.excessMicros) : null, provider: spec.source ?? provider.constructor.name, ...(spec.providerError ? { provider_error: spec.providerError } : {}) };
}

function prepareNeeds(requests, catalog, specs) {
  const offers = catalog.map(publicOffer);
  const exactNeeds = [];
  const alternateNeeds = [];
  const byRequest = new Map();
  requests.forEach((request, index) => {
    const spec = specs[index];
    const allMatches = spec.category ? catalog.flatMap((offer) => {
      const compatibility = awaitlessMatching.classifyCompatibility(spec, offer);
      return compatibility.accepted ? [{ offer, compatibility }] : [];
    }) : [];
    const canSupply = (item) => {
      const count = (spec.quantityMicros + item.offer.pack_quantity_micros - 1n) / item.offer.pack_quantity_micros;
      return count <= BigInt(item.offer.stock_packs);
    };
    const exact = allMatches.filter((item) => item.compatibility.level === 'exact' && canSupply(item));
    const analog = allMatches.filter((item) => item.compatibility.level === 'analog' && canSupply(item));
    const makeNeed = (items) => ({ need_id: request.request_id, quantity: fromMicros(spec.quantityMicros), unit: spec.unit, allowed_offer_ids: items.map((item) => item.offer.offer_id) });
    exactNeeds.push(makeNeed(exact));
    alternateNeeds.push(makeNeed(exact.length ? [...exact, ...analog] : analog));
    byRequest.set(request.request_id, spec);
  });
  return { offers, exactNeeds, alternateNeeds, byRequest };
}

// indirection avoids a second source of matching semantics in the optimizer adapter
import * as awaitlessMatching from './matching.mjs';

export function getCatalog(catalog) { return catalog.map(publicOffer); }
export function getSuppliers(catalog) {
  const ids = [...new Set(catalog.map((offer) => offer.supplier_id))].sort();
  return ids.map((supplier_id) => ({ supplier_id, ... (DEFAULT_TARIFFS[supplier_id] ?? { min_order_rub: 0, delivery_rub: 0 }), offer_count: catalog.filter((offer) => offer.supplier_id === supplier_id).length }));
}

export async function optimizeBasket(requests, catalog, provider) {
  if (!Array.isArray(requests) || requests.some((request) => !request || typeof request !== 'object')) throw new Error('requests must be an array of {request_id,text}');
  for (const request of requests) { assertId(request.request_id); assertText(request.text); if (request.quantity !== undefined) normalizeUnitAmount(request.quantity, request.unit ?? 'pcs'); }
  const ids = new Set();
  for (const request of requests) { if (ids.has(request.request_id)) throw new Error(`Duplicate request_id: ${request.request_id}`); ids.add(request.request_id); }
  if (requests.length > 24) throw new Error('Basket supports at most 24 needs');
  const extracted = typeof provider.extractMany === 'function' ? await provider.extractMany(requests) : null;
  const specs = await mapLimit(requests, 4, async (request, index) => {
    const spec = extracted ? extracted[index] : await provider.extract(request);
    if (request.quantity === undefined) return spec;
    const changed = normalizeUnitAmount(request.quantity, request.unit ?? spec.unit);
    return { ...spec, quantityMicros: changed.quantityMicros, unit: changed.unit };
  });
  const { offers, exactNeeds, alternateNeeds, byRequest } = prepareNeeds(requests, catalog, specs);
  let result = runBasketOptimizer({ needs: exactNeeds, offers });
  if (result.status !== 'optimal') result = runBasketOptimizer({ needs: alternateNeeds, offers });
  if (result.status === 'optimal') {
    result.lines = result.lines.map((line) => {
      const spec = byRequest.get(line.need_id);
      const offer = catalog.find((item) => item.offer_id === line.offer_id);
      const compatibility = awaitlessMatching.classifyCompatibility(spec, offer);
      return { ...line, requested_quantity: fromMicros(spec.quantityMicros), requested_unit: spec.unit, fulfilled_quantity: line.quantity, status: compatibility.level, substitutions: compatibility.mismatches, explanation: compatibility.level === 'analog' ? `Разрешённый аналог: ${compatibility.mismatches.map((m) => `${m.from} → ${m.to}`).join(', ')}` : 'Точное совпадение' };
    });
  }
  if (result.status !== 'optimal') {
    const details = specs.map(spec=>packShortageExplanation(spec,catalog)).filter(Boolean);
    if (details.length) result.constraint_explanation = details.join(' ');
  }
  const providers = [...new Set(specs.map((spec) => spec.source ?? provider.constructor.name))];
  const providerErrors = [...new Set(specs.map(spec => spec.providerError).filter(Boolean))];
  return { ...result, provider: providers.join(',') || provider.constructor.name,
    ...(providerErrors.length ? { provider_errors: providerErrors } : {}) };
}

export async function officialBatch(requests, catalog, provider) {
  if (!Array.isArray(requests) || requests.length > 24) throw new Error('batch supports at most 24 requests');
  const ids = new Set();
  for (const request of requests) {
    assertId(request?.request_id); assertText(request?.text);
    if (ids.has(request.request_id)) throw new Error(`Duplicate request_id: ${request.request_id}`);
    ids.add(request.request_id);
  }
  return processBatch(requests, catalog, provider);
}

export function validateServiceCatalog(catalog) { return validateCatalog(catalog); }


// Large independent batches use the same verified matching core without LLM quota.
import { RulesProvider } from './providers/rules-provider.mjs';
export async function bulkBatch(requests, catalog, cancelled = () => false) {
  if (!Array.isArray(requests) || !requests.length || requests.length > 500) throw new Error('bulk batch must contain 1–500 requests');
  const ids = new Set();
  for (const request of requests) {
    assertId(request?.request_id); assertText(request?.text);
    if (ids.has(request.request_id)) throw new Error('Duplicate request_id: ' + request.request_id);
    ids.add(request.request_id);
  }
  const provider = new RulesProvider();
  const answers = [], errors = [];
  for (let i=0; i<requests.length; i++) {
    // Let the server handle chat, disconnects and health checks between groups.
    if (i % 25 === 0) { await new Promise(resolve => setImmediate(resolve)); if (cancelled()) break; }
    const request = requests[i];
    try { answers.push(await processOne(request, catalog, provider)); }
    catch (error) {
      if (!/positive quantity|Invalid decimal|Precision exceeds|Unsupported unit/i.test(error.message)) throw error;
      errors.push({request_id:request.request_id,message:'Не удалось определить корректное количество или единицу измерения.'});
    }
  }
  return { answers, errors, provider:'rules' };
}


// Diagnostic batch: one bounded provider call, with explicit per-row provenance.
export async function semanticBatch(requests,catalog,provider){
 if(!Array.isArray(requests)||!requests.length||requests.length>4)throw new Error('semantic batch must contain 1–4 requests');
 const ids=new Set();
 for(const request of requests){assertId(request?.request_id);assertText(request?.text);if(ids.has(request.request_id))throw new Error('Duplicate request_id: '+request.request_id);ids.add(request.request_id);}
 const answers=[],errors=[],provenance=[];
 const specs=typeof provider.extractMany==='function'?await provider.extractMany(requests):await Promise.all(requests.map(async r=>{try{return await provider.extract(r);}catch{return null;}}));
 for(let i=0;i<requests.length;i++){
  const r=requests[i],spec=specs[i];
  const source=spec?.source??'unresolved';
  provenance.push({request_id:r.request_id,source,...(spec?{
    category:spec.category,quantity:fromMicros(spec.quantityMicros),unit:spec.unit,attributes:spec.attributes,
    negativeAttributes:spec.negativeAttributes,allowedSubstitutions:spec.allowedSubstitutions,
    pack:spec.packConstraint?{quantity:fromMicros(spec.packConstraint.quantityMicros),unit:spec.packConstraint.unit}:null,
    unresolvedConstraints:spec.unresolvedConstraints,invalidQuantity:Boolean(spec.invalidQuantity)
  }:{})});
  if(!spec||spec.invalidQuantity||!spec.quantityMicros||spec.quantityMicros<=0n){errors.push({request_id:r.request_id,message:'Не удалось определить количество.'});continue;}
  answers.push(makeResult(r.request_id,spec,chooseOffer(spec,catalog)));
 }
 return {answers,errors,provenance,provider:'semantic'};
}

