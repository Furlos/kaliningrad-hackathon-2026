import { chooseOffer } from './matching.mjs';
import { makeResult } from './explain.mjs';
import { validateExtractedSpec } from './request-parser.mjs';

export async function processOne(request, catalog, provider) {
  if (!request || typeof request.request_id !== 'string' || typeof request.text !== 'string') {
    throw new Error('Each input must contain string request_id and text');
  }
  const rawSpec = await provider.extract(request);
  const spec = rawSpec.quantityMicros === undefined ? validateExtractedSpec(rawSpec, provider.constructor.name) : rawSpec;
  const choice = chooseOffer(spec, catalog);
  return makeResult(request.request_id, spec, choice);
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
    return specs.map((spec, index) => makeResult(requests[index].request_id, spec, chooseOffer(spec, catalog)));
  }
  const results = [];
  for (const request of requests) {
    if (ids.has(request?.request_id)) throw new Error(`Duplicate request_id: ${request.request_id}`);
    ids.add(request?.request_id);
    results.push(await processOne(request, catalog, provider));
  }
  return results;
}
