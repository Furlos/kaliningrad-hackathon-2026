import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalog } from '../src/catalog.mjs';
import { RulesProvider } from '../src/providers/rules-provider.mjs';
import { compareOffers, optimizeBasket, quoteOne, recalculateQuantity } from '../src/service.mjs';
import { createApiServer } from '../src/server.mjs';
import { AutoProvider, OpenAICompatibleProvider } from '../src/providers/openai-compatible-provider.mjs';

const catalog = await loadCatalog(new URL('../materials/catalog.json', import.meta.url));
const rules = new RulesProvider();

test('single request and comparisons use exact offers first', async () => {
  const request = { request_id: 'any-id', text: '12 л молока 3,2% пастеризованного' };
  const quote = await quoteOne(request, catalog, rules);
  assert.equal(quote.status, 'exact');
  assert.ok(['P011','P012'].includes(quote.offer_id));
  const compared = await compareOffers(request, catalog, rules);
  assert.ok(compared.offers.length > 1);
  assert.ok(compared.offers.every((offer) => offer.status === 'exact'));
});

test('basket adapter finds the official control total without using reference answers', async () => {
  const result = await optimizeBasket([
    { request_id: 'milk-line', text: '12 л молока пастеризованного 3,2%' },
    { request_id: 'eggs-line', text: 'Куриное яйцо С1 45 шт' },
  ], catalog, rules);
  assert.equal(result.status, 'optimal');
  assert.equal(result.total_rub, 1980);
  assert.deepEqual(result.lines.map((line) => line.offer_id), ['P011', 'P043']);
  assert.equal(result.lines.find((line) => line.offer_id === 'P043').quantity, 90);
  assert.equal(result.lines.find((line) => line.offer_id === 'P043').surplus, 45);
});

test('egg pack comparison distinguishes single-item optimum from supplier-basket optimum', async () => {
  const single = await quoteOne({ request_id: 'any-id', text: 'Яйцо куриное С1 45 шт' }, catalog, rules);
  assert.equal(single.offer_id, 'P041');
  assert.equal(single.quantity, 50);
  const basket = await optimizeBasket([
    { request_id: 'milk', text: '12 л молока пастеризованного 3,2%' },
    { request_id: 'eggs', text: 'Яйцо куриное С1 45 шт' },
  ], catalog, rules);
  const eggLine = basket.lines.find((line) => line.need_id === 'eggs');
  assert.equal(eggLine.offer_id, 'P043');
  assert.equal(eggLine.quantity, 90);
  assert.equal(eggLine.surplus, 45);
  assert.equal(basket.total_rub, 1980);
});

test('recalculation keeps requested, delivered and surplus amounts separate for gram edits', async () => {
  const result = await recalculateQuantity({ text: '750 г сливочное масло 82,5%', quantity: 750, unit: 'g' }, catalog, rules);
  assert.equal(result.offer_id, 'P022');
  assert.equal(result.requested_quantity, 0.75);
  assert.equal(result.fulfilled_quantity, 1);
  assert.equal(result.quantity, 1);
  assert.equal(result.surplus, 0.25);
  assert.equal(result.total_rub, 920);
});

test('dialog quantity update reparses source semantics and recalculates packs', async () => {
  const result = await recalculateQuantity({ text: '1 л молоко пастеризованное 3,2%', quantity: 2400, unit: 'ml' }, catalog, rules);
  assert.equal(result.unit, 'l');
  assert.equal(result.quantity, 3);
  assert.equal(result.requested_quantity, 2.4);
  assert.equal(result.fulfilled_quantity, 3);
  assert.ok(Math.abs(result.surplus - 0.6) < 1e-12);
  assert.equal(result.status, 'exact');
});

test('HTTP API exposes catalog, suppliers, quote, compare, basket, dialog and official batch', async (t) => {
  const server = createApiServer({ catalog, provider: rules });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const get = async (path) => fetch(`${base}/${path}`).then((r) => r.json());
  const post = async (path, body) => fetch(`${base}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  assert.ok((await get('catalog')).offers.length > 0);
  assert.ok((await get('suppliers')).suppliers.some((supplier) => supplier.supplier_id === 'S3'));
  assert.equal((await post('quote', { request_id: 'q1', text: '5 л молока пастеризованного 3,2%' })).body.status, 'exact');
  assert.equal((await post('compare', { request_id: 'q2', text: '5 л молока пастеризованного 3,2%' })).body.status, 'ok');
  assert.equal((await post('basket/optimize', { requests: [{ request_id: 'q3', text: '12 л молока пастеризованного 3,2%' }] })).body.status, 'optimal');
  const recalculated = (await post('dialog/recalculate', { text: '1 л молоко пастеризованное 3,2%', quantity: 2400, unit: 'ml' })).body;
  assert.equal(recalculated.quantity, 3);
  assert.equal(recalculated.requested_quantity, 2.4);
  assert.equal(recalculated.fulfilled_quantity, 3);
  assert.ok(Math.abs(recalculated.surplus - 0.6) < 1e-12);
  const batch = await post('batch', [{ request_id: 'q4', text: '5 л молока пастеризованного 3,2%' }]);
  assert.equal(batch.status, 200);
  assert.equal(batch.body[0].request_id, 'q4');
  const control = await post('basket/optimize', { requests: [
    { request_id: 'm', text: '12 л молока пастеризованного 3,2%' },
    { request_id: 'e', text: 'Яйцо куриное С1 45 шт' },
  ] });
  assert.equal(control.body.lines.find((line) => line.offer_id === 'P043').quantity, 90);
  assert.equal(control.body.lines.find((line) => line.offer_id === 'P043').surplus, 45);
  const turn = await post('conversation/turn', { message: '12 л молока пастеризованного 3,2%' });
  assert.equal(turn.body.status, 'updated');
  assert.equal(turn.body.context.items.length, 1);
  const cors = await fetch(`${base}/health`, { headers: { origin: 'http://localhost:3000' } });
  assert.equal(cors.headers.get('access-control-allow-origin'), 'http://localhost:3000');
  const bad = await post('quote', { text: 'missing id' });
  assert.equal(bad.status, 400);
  const mediaType = await fetch(`${base}/quote`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(mediaType.status, 415);
  const tooLong = await post('quote', { request_id: 'long', text: 'x'.repeat(2001) });
  assert.equal(tooLong.status, 400);
});

test('HTTP API limits calls by client and sets Retry-After', async (t) => {
  const server = createApiServer({ catalog, provider: rules, rateLimits: { generalPerMinute: 20, aiUnitsPerMinute: 1 } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/quote`;
  const call = () => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request_id: 'x', text: '1 л молоко коровье' }) });
  assert.equal((await call()).status, 200);
  const limited = await call();
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);
});

test('OpenAI-compatible provider validates extraction and never receives catalog data', async (t) => {
  const originalFetch = globalThis.fetch;
  let sent;
  let responseObject = {
    category: 'Молоко', quantity: 1, unit: 'l', attributes: {}, negativeAttributes: {},
    allowedSubstitutions: {}, unresolvedConstraints: [],
  };
  globalThis.fetch = async (url, options) => {
    sent = { url, body: JSON.parse(options.body), headers: options.headers };
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(responseObject) } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const provider = new OpenAICompatibleProvider({ baseUrl: 'https://api.example.test/v1', apiKey: 'test-secret', model: 'test-model' });
  const spec = await provider.extract({ text: '1 л молоко пастеризованное 3,2%' });
  assert.equal(sent.url, 'https://api.example.test/v1/chat/completions');
  assert.equal(sent.body.temperature, 0);
  assert.equal(sent.body.response_format.type, 'json_schema');
  assert.equal(sent.body.messages[1].content, '1 л молоко пастеризованное 3,2%');
  assert.equal(JSON.stringify(sent.body).includes('P011'), false);
  assert.equal(sent.headers.authorization, 'Bearer test-secret');
  assert.deepEqual(spec.attributes, { fatPercent: 3.2, kind: 'dairy', processing: 'pasteurized' });
  assert.equal(spec.quantityMicros, 1_000_000n);
  responseObject = { ...responseObject, attributes: { ...spec.attributes, fatPercent: 1.5 } };
  await assert.rejects(() => provider.extract({ text: '1 л молоко пастеризованное 3,2%' }), /conflicts with source text/);
  globalThis.fetch = async () => new Response('x'.repeat(262_145), { status: 200 });
  await assert.rejects(() => provider.extract({ text: '1 л молоко пастеризованное 3,2%' }), /exceeds 256 KiB/);
});

test('OpenAI-compatible provider enforces upstream timeout', async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => new Promise((_resolve, reject) => {
    const rejectOnAbort = () => reject(new Error('mock upstream aborted'));
    if (options.signal.aborted) rejectOnAbort();
    else options.signal.addEventListener('abort', rejectOnAbort, { once: true });
  });
  t.after(() => { globalThis.fetch = originalFetch; });
  const provider = new OpenAICompatibleProvider({ baseUrl: 'https://api.example.test/v1', model: 'test-model', timeoutMs: 5 });
  await assert.rejects(() => provider.extract({ text: '1 л молоко коровье' }), /mock upstream aborted/);
});

test('OpenAI-compatible provider can recover supported categories missed by rules', async (t) => {
  const originalFetch = globalThis.fetch;
  let extracted = { category: 'Яйца', quantity: 30, unit: 'шт', attributes: {}, negativeAttributes: {}, allowedSubstitutions: {}, unresolvedConstraints: [] };
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(extracted) } }] }), { status: 200 });
  t.after(() => { globalThis.fetch = originalFetch; });
  const provider = new OpenAICompatibleProvider({ baseUrl: 'https://api.example.test/v1', model: 'test-model' });
  const spec = await provider.extract({ text: 'Нужно 30 штук яичек' });
  assert.equal(spec.category, 'Яйца');
  assert.deepEqual(spec.attributes, { species: 'chicken' });
  assert.equal(spec.quantityMicros, 30_000_000n);
  extracted = { category: 'Томаты', quantity: 2, unit: 'кг', attributes: {}, negativeAttributes: {}, allowedSubstitutions: {}, unresolvedConstraints: [] };
  const tomatoes = await provider.extract({ text: 'Закажи черри 2 кг, можно круглые' });
  assert.equal(tomatoes.category, 'Томаты');
  assert.deepEqual(tomatoes.attributes, { productForm: 'fresh', shape: 'cherry' });
  assert.deepEqual(tomatoes.allowedSubstitutions, { shape: ['round'] });
});

test('auto provider uses an actual rules parse when external configuration is absent', async () => {
  const saved = Object.fromEntries(['OPENAI_BASE_URL','OPENAI_API_KEY','OPENAI_MODEL'].map((key) => [key, process.env[key]]));
  for (const key of Object.keys(saved)) delete process.env[key];
  try {
    const spec = await new AutoProvider().extract({ text: '1 л молоко пастеризованное 3,2%' });
    assert.equal(spec.source, 'rules-fallback');
    assert.match(spec.providerError, /OPENAI_BASE_URL/);
    assert.equal(spec.quantityMicros, 1_000_000n);
  } finally {
    for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test('auto provider uses RulesProvider after a configured upstream outage', async (t) => {
  const keys = ['OPENAI_BASE_URL','OPENAI_API_KEY','OPENAI_MODEL'];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  process.env.OPENAI_BASE_URL = 'https://api.example.test/v1';
  process.env.OPENAI_API_KEY = 'test-secret';
  process.env.OPENAI_MODEL = 'test-model';
  globalThis.fetch = async () => { throw new Error('simulated upstream outage'); };
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  });
  const spec = await new AutoProvider().extract({ text: '1 л молоко пастеризованное 3,2%' });
  assert.equal(spec.source, 'rules-fallback');
  assert.equal(spec.quantityMicros, 1_000_000n);
  assert.match(spec.providerError, /simulated upstream outage/);
});


test('spaced fat percentage and mandatory pack size never silently fall back to larger packs', async () => {
  const text = 'масло сливочноле 82 5 10 кг пачками 180 грам';
  const spec = await rules.extract({text});
  assert.equal(spec.attributes.fatPercent,82.5);
  assert.equal(spec.quantityMicros,10_000_000n);
  assert.equal(spec.packConstraint.quantityMicros,180_000n);
  const quote = await quoteOne({request_id:'pack-stock',text},catalog,rules);
  assert.equal(quote.status,'no_match');
  const result = await optimizeBasket([{request_id:'pack-stock',text}],catalog,rules);
  assert.equal(result.status,'no_feasible_basket');
  assert.match(result.constraint_explanation,/7,2 кг/);
  const smaller = await quoteOne({request_id:'pack-ok',text:'масло сливочное 82 5 5 кг пачками 180 грам'},catalog,rules);
  assert.equal(smaller.offer_id,'P021');
  assert.equal(smaller.packs,28);
  assert.equal(smaller.total_rub,5292);
  const compare = await compareOffers({text:'масло сливочное 82.5 5 кг фасовкой 180 г'},catalog,rules);
  assert.deepEqual(compare.offers.map(x=>x.offer_id),['P021']);
  const reordered = await quoteOne({request_id:'pack-first',text:'масло сливочное 82,5% в пачках по 180 г, нужно 5 кг'},catalog,rules);
  assert.equal(reordered.offer_id,'P021');
  assert.equal(reordered.packs,28);
});

test('total quantity before packaging marker is not mistaken for pack size', async () => {
  const request = {request_id:'pack-overlap', text:'масло сливочное 82,5% 5 кг в пачках по 180 г'};
  const spec = await rules.extract(request);
  assert.equal(spec.quantityMicros,5_000_000n);
  assert.equal(spec.packConstraint.quantityMicros,180_000n);
  const quote = await quoteOne(request,catalog,rules);
  assert.equal(quote.offer_id,'P021');
  assert.equal(quote.packs,28);
});
