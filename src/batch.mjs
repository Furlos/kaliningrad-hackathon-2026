import { chooseOffer } from './matching.mjs';
import { makeResult } from './explain.mjs';
import { validateExtractedSpec } from './request-parser.mjs';
import { parseQuantity } from './units.mjs';
import { detectCategory } from './products.mjs';

export async function processOne(request, catalog, provider) {
  if (!request || typeof request.request_id !== 'string' || typeof request.text !== 'string') {
    throw new Error('Each input must contain string request_id and text');
  }
  const rawSpec = await provider.extract(request);
  const spec = rawSpec.quantityMicros === undefined ? validateExtractedSpec(rawSpec, provider.constructor.name) : rawSpec;
  const choice = chooseOffer(spec, catalog);
  return makeResult(request.request_id, spec, choice);
}

// Row-level parsing failures cannot discard valid independent requests.
// For unparseable rows, infer a base unit from the category if unambiguous.
// If neither the unit nor category is recoverable, pcs is a documented
// placeholder required by the seven-field contract; no offer is selected.
function unresolvedRow(request,catalog) {
  let parsed=null;
  try { parsed=parseQuantity(request.text); } catch { /* malformed quantity */ }
  const category=detectCategory(request.text);
  const units=[...new Set(catalog.filter(o=>o.category===category).map(o=>o.base_unit))];
  const unit=parsed?.unit ?? (units.length===1 ? units[0] : 'pcs');
  return {...makeResult(request.request_id,{unit}, {selected:null,reason:'quantity_unresolved'}),
    explanation:'Количество или единица измерения не определены однозначно. Подбор не выполнен.'};
}
export async function processBatch(requests, catalog, provider) {
  if (!Array.isArray(requests)) throw new Error('Input must be a JSON array');
  const ids = new Set();
  if (typeof provider.extractMany === 'function') {
    for (const request of requests) {
      if (!request || typeof request.request_id !== 'string' || typeof request.text !== 'string') throw new Error('Each input must contain string request_id and text');
      if (ids.has(request.request_id)) throw new Error('Duplicate request_id: ' + request.request_id);
      ids.add(request.request_id);
    }
    const specs = await provider.extractMany(requests);
    return specs.map((spec,index) => spec?.invalidQuantity ? unresolvedRow(requests[index],catalog) : makeResult(requests[index].request_id,spec,chooseOffer(spec,catalog)));
  }
  const results = [];
  for (const request of requests) {
    if (ids.has(request?.request_id)) throw new Error(`Duplicate request_id: ${request.request_id}`);
    ids.add(request?.request_id);
    try { results.push(await processOne(request, catalog, provider)); }
    catch (error) {
      // Only recover input parsing errors; never mask programming failures,
      // invalid envelopes, duplicate IDs, or unrelated provider failures.
      if (!/Could not extract a positive quantity|Invalid decimal|Precision exceeds|Unsupported unit/i.test(error.message)) throw error;
      results.push(unresolvedRow(request,catalog));
    }
  }
  return results;
}
