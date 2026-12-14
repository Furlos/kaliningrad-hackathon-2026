import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { decimalToMicros, fromMicros, validateCatalog } from '../src/catalog.mjs';
import { parseQuantity } from '../src/units.mjs';
import { normalizeText } from '../src/normalize.mjs';
import { detectCategory, extractRequestSemantics } from '../src/products.mjs';
import { parseRequestRules } from '../src/request-parser.mjs';
import { processOne, processBatch } from '../src/batch.mjs';
import { chooseOffer } from '../src/matching.mjs';
import { RulesProvider } from '../src/providers/rules-provider.mjs';
import { validateExtractedSpec } from '../src/request-parser.mjs';
import { OllamaProvider, EXTRACTION_SCHEMA } from '../src/providers/ollama-provider.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rawCatalog = JSON.parse(await readFile(resolve(root, 'materials/catalog.json'), 'utf8'));
const catalog = validateCatalog(structuredClone(rawCatalog));
const rules = new RulesProvider();
const freshCatalog = (changes = {}) => validateCatalog(structuredClone(rawCatalog).map((offer) => ({ ...offer, ...(changes[offer.offer_id] ?? {}) })));
const resultFor = (text, offers = catalog) => processOne({ request_id: 'independent-test', text }, offers, rules);

test('catalog loader accepts all official offers and rejects duplicate IDs', () => {
  assert.equal(catalog.length, 50);
  assert.throws(() => validateCatalog([{ ...rawCatalog[0] }, { ...rawCatalog[0] }]), /Duplicate offer_id/);
});

test('decimal parser uses fixed micro-units and rejects unsafe precision', () => {
  assert.equal(decimalToMicros('0.18'), 180000n);
  assert.equal(decimalToMicros('1,250000'), 1250000n);
  assert.equal(fromMicros(1250000n), 1.25);
  assert.throws(() => decimalToMicros('0.0000001'), /Precision/);
});

test('AI extraction output is schema-validated and converts units locally', () => {
  const raw = {
    category: 'Молоко', quantity: 750, unit: 'г',
    attributes: { kind: 'dairy', fatPercent: 3.2 },
    negativeAttributes: {}, allowedSubstitutions: {}, unresolvedConstraints: [],
  };
  const spec = validateExtractedSpec(raw, 'test-model');
  assert.equal(spec.unit, 'kg');
  assert.equal(spec.quantityMicros, 750000n);
  assert.throws(() => validateExtractedSpec({ ...raw, offer_id: 'P999' }), /forbidden field/);
  assert.throws(() => validateExtractedSpec({ ...raw, attributes: { ...raw.attributes, fabricated: 'yes' } }), /not valid/);
  assert.throws(() => validateExtractedSpec({ ...raw, allowedSubstitutions: { cut: ['thigh'] } }), /invalid allowed substitutions/);
  assert.ok(EXTRACTION_SCHEMA.additionalProperties === false);
});

test('Ollama provider enforces loopback-only HTTP endpoints', () => {
  assert.equal(new OllamaProvider().endpoint, 'http://127.0.0.1:11434/api/chat');
  assert.throws(() => new OllamaProvider({ endpoint: 'https://ollama.com/api/chat' }), /loopback-only/);
  assert.throws(() => new OllamaProvider({ endpoint: 'http://192.168.1.20:11434/api/chat' }), /loopback-only/);
});

const unitCases = [
  ['0.75 kg', 'Требуется 0,75 кг риса', 'kg', 750000n],
  ['750 grams', 'нужно 750 г муки', 'kg', 750000n],
  ['2 kilograms', 'заказать 2 килограмма муки', 'kg', 2000000n],
  ['1.5 liters', 'сливки 1.5 л', 'l', 1500000n],
  ['1500 milliliters', 'молоко 1500 мл', 'l', 1500000n],
  ['0.2 liters', 'масло 200 миллилитров', 'l', 200000n],
  ['45 pieces', 'яйца 45 штук', 'pcs', 45000000n],
  ['5 units before number', 'шт 5 яиц', 'pcs', 5000000n],
  ['grouped number', 'мука 1 500 г', 'kg', 1500000n],
  ['decimal comma', 'рис 1,25 кг', 'kg', 1250000n],
  ['English units', 'rice 2 kg', 'kg', 2000000n],
  ['abbreviated unit', 'закупить 3 л молока', 'l', 3000000n],
];
for (const [name, text, unit, quantityMicros] of unitCases) {
  test(`unit conversion: ${name}`, () => {
    const parsed = parseQuantity(text);
    assert.equal(parsed.unit, unit);
    assert.equal(parsed.quantityMicros, quantityMicros);
  });
}

const categoryCases = [
  ['dairy milk category', 'молочко пастеризованное 2 л', 'Молоко'],
  ['butter inflection', '3 кг масла сливочного', 'Масло сливочное'],
  ['butter word order', 'сливочное масло 500 г', 'Масло сливочное'],
  ['flour morphology', 'пшеничной муки в/с 1 кг', 'Мука'],
  ['eggs Latin grade', 'яйцо куриное C1 10 шт', 'Яйца'],
  ['eggs Cyrillic grade', 'яйца кур. С1 30 штук', 'Яйца'],
  ['tomato synonym', 'помидоры сливка 2 кг', 'Томаты'],
  ['chicken cut', 'филе куриной грудки охлажденное 2 кг', 'Курица'],
  ['cream category', 'сливки молочные 20% 1 л', 'Сливки'],
  ['cheese synonym', 'сыр моцарелла 1 кг', 'Сыр'],
  ['vegetable oil', 'масло подсолнечное раф. 5 л', 'Масло растительное'],
  ['rice morphology', 'рис круглозерный 5 кг', 'Рис'],
];
for (const [name, text, expected] of categoryCases) {
  test(`category and morphology: ${name}`, () => assert.equal(detectCategory(text), expected));
}

const attributeCases = [
  ['decimal comma fat', 'молоко 3,2% 1 л', 'Молоко', 'fatPercent', 3.2],
  ['decimal point fat', 'сливки 33.0% 1 л', 'Сливки', 'fatPercent', 33],
  ['fat spoken as percent words', 'Нужно 750 г сливочного масла жирностью 82,5 процента', 'Масло сливочное', 'fatPercent', 82.5],
  ['fat without percent marker', 'молоко 3.2 пастеризованное 2 л', 'Молоко', 'fatPercent', 3.2],
  ['pasteurization abbreviation', 'молоко паст. 3.2% 1 л', 'Молоко', 'processing', 'pasteurized'],
  ['ultra-pasteurization', 'молоко ультрапастеризованное 3.2% 1 л', 'Молоко', 'processing', 'ultra_pasteurized'],
  ['flour highest grade abbreviation', 'мука пшен. в/с 2 кг', 'Мука', 'grade', 'highest'],
  ['flour first grade', 'мука пшеничная первый сорт 5 кг', 'Мука', 'grade', 'first'],
  ['egg grade canonicalization', 'яйцо куриное C1 10 шт', 'Яйца', 'grade', 'C1'],
  ['tomato shape', 'томаты свежие сливовидные 1 кг', 'Томаты', 'shape', 'plum'],
  ['chicken chilled state', 'филе кур. грудки охл. 2 кг', 'Курица', 'state', 'chilled'],
  ['rice parboiled', 'рис пропаренный 5 кг', 'Рис', 'parboiled', true],
  ['lactose-free milk', 'молоко коровье безлактозное 2 л', 'Молоко', 'lactoseFree', true],
];
for (const [name, text, category, key, expected] of attributeCases) {
  test(`attribute extraction: ${name}`, () => assert.equal(extractRequestSemantics(text).attributes[key], expected));
}

const unknownCases = [
  ['organic is unknown', 'органическое молоко 1 л'],
  ['halal is unknown', 'халяльная курица 1 кг'],
  ['gluten-free is unknown', 'безглютеновая мука 1 кг'],
  ['certification is unknown', 'сертифицированный рис 1 кг'],
  ['GMO-free is unknown', 'молоко без ГМО 1 л'],
];
for (const [name, text] of unknownCases) {
  test(`unknown characteristic is not guessed: ${name}`, async () => {
    const result = await resultFor(text);
    assert.equal(result.status, 'no_match');
    assert.equal(result.offer_id, null);
  });
}

const unitMismatchCases = [
  ['mass product requested in liters', 'рис 2 л', 'l'],
  ['volume product requested in kilograms', 'молоко 2 кг', 'kg'],
  ['piece product requested in kilograms', 'яйца куриные С1 2 кг', 'kg'],
];
for (const [name, text, expectedUnit] of unitMismatchCases) {
  test(`incompatible unit cannot be converted: ${name}`, async () => {
    const result = await resultFor(text);
    assert.equal(result.status, 'no_match');
    assert.equal(result.unit, expectedUnit);
  });
}

const substitutionCases = [
  {
    name: 'round tomatoes only with explicit permission',
    text: 'томаты сливка свежие 35 кг, можно круглые',
    changes: { P051: { stock_packs: 0 }, P052: { stock_packs: 0 } },
    status: 'analog', offer: 'P053',
  },
  {
    name: 'round tomatoes rejected without permission',
    text: 'томаты сливка свежие 35 кг',
    changes: { P051: { stock_packs: 0 }, P052: { stock_packs: 0 } },
    status: 'no_match', offer: null,
  },
  {
    name: 'chilled-to-frozen with explicit permission',
    text: 'филе грудки курицы охлажденное 25 кг, можно замороженное',
    changes: { P061: { stock_packs: 0 }, P062: { stock_packs: 0 } },
    status: 'analog', offer: 'P063',
  },
  {
    name: 'frozen chicken rejected without permission',
    text: 'филе грудки курицы охлажденное 25 кг',
    changes: { P061: { stock_packs: 0 }, P062: { stock_packs: 0 } },
    status: 'no_match', offer: null,
  },
  {
    name: 'negative round restriction selects plum',
    text: 'томаты свежие 4 кг, не круглые',
    changes: {},
    status: 'exact', offer: 'P051',
  },
  {
    name: 'negative frozen restriction selects chilled',
    text: 'филе грудки курицы 6 кг, не замороженное',
    changes: {},
    status: 'exact', offer: 'P061',
  },
  {
    name: 'denied substitution is not permission',
    text: 'томаты сливка 35 кг, нельзя круглые',
    changes: { P051: { stock_packs: 0 }, P052: { stock_packs: 0 } },
    status: 'no_match', offer: null,
  },
  {
    name: 'exact tomatoes outrank cheaper permitted analog',
    text: 'томаты сливка 4 кг, можно круглые',
    changes: { P051: { pack_price_rub: 10000 }, P052: { pack_price_rub: 10000 } },
    status: 'exact', offer: 'P052',
  },
];
for (const scenario of substitutionCases) {
  test(`substitution and negation: ${scenario.name}`, async () => {
    const result = await resultFor(scenario.text, freshCatalog(scenario.changes));
    assert.equal(result.status, scenario.status);
    assert.equal(result.offer_id, scenario.offer);
  });
}

const arithmeticCases = [
  ['must round flour packages upward', 'мука пшеничная в/с 9 кг', 'P032', 1, 10, 590],
  ['full-order price beats cheaper single pack', 'масло сливочное 82,5% 750 г', 'P022', 1, 1, 920],
  ['large order uses cheapest total', 'мука пшеничная в/с 22 кг', 'P033', 1, 25, 1350],
  ['milliliter conversion and fractional packs', 'сливки молочные 33% 1500 мл', 'P073', 3, 1.5, 720],
  ['egg packs are indivisible', 'яйца куриные С1 45 шт', 'P041', 5, 50, 550],
  ['fractional catalog pack quantity is exact', 'моцарелла для пиццы 3500 г', 'P082', 2, 4, 2560],
];
for (const [name, text, offer, packs, quantity, total] of arithmeticCases) {
  test(`package arithmetic: ${name}`, async () => {
    const result = await resultFor(text);
    assert.equal(result.offer_id, offer);
    assert.equal(result.packs, packs);
    assert.equal(result.quantity, quantity);
    assert.equal(result.total_rub, total);
  });
}

test('lexicographic offer_id breaks an equal total price', async () => {
  const offers = freshCatalog({ P021: { pack_price_rub: 184 } });
  const result = await resultFor('масло сливочное 82,5% 750 г', offers);
  assert.equal(result.total_rub, 920);
  assert.equal(result.offer_id, 'P021');
});

test('do not combine stock across offers to fill one request', async () => {
  const result = await resultFor('филе куриной грудки охлажденное 50 кг');
  assert.equal(result.status, 'no_match');
  assert.equal(result.offer_id, null);
});

test('price and stock edits in a test catalog affect the winner', async () => {
  const baseline = await resultFor('помидоры сливка 4 кг');
  const repriced = await resultFor('помидоры сливка 4 кг', freshCatalog({ P051: { pack_price_rub: 1000 } }));
  const depleted = await resultFor('помидоры сливка 4 кг', freshCatalog({ P051: { stock_packs: 0 } }));
  assert.equal(baseline.offer_id, 'P051');
  assert.equal(repriced.offer_id, 'P052');
  assert.equal(depleted.offer_id, 'P052');
});

test('independent requests do not deplete shared stock', async () => {
  const text = 'молоко пастеризованное 3,2% 5 литров';
  const [first, second] = await processBatch([
    { request_id: 'repeat-a', text },
    { request_id: 'repeat-b', text },
  ], catalog, rules);
  assert.equal(first.offer_id, second.offer_id);
  assert.equal(first.packs, second.packs);
  assert.equal(first.total_rub, second.total_rub);
});

test('duplicate request IDs are rejected in a batch', async () => {
  await assert.rejects(() => processBatch([
    { request_id: 'same', text: 'рис 1 кг' },
    { request_id: 'same', text: 'рис 2 кг' },
  ], catalog, rules), /Duplicate request_id/);
});

test('all official open requests are evaluated against the reference answers', async () => {
  const [requests, answers] = await Promise.all([
    readFile(resolve(root, 'materials/examples.json'), 'utf8').then(JSON.parse),
    readFile(resolve(root, 'materials/example_answers.json'), 'utf8').then(JSON.parse),
  ]);
  const results = await processBatch(requests, catalog, rules);
  const answerById = new Map(answers.map((answer) => [answer.request_id, answer]));
  assert.equal(results.length, 24);
  for (const result of results) {
    const expected = answerById.get(result.request_id);
    assert.ok(expected, `missing reference for ${result.request_id}`);
    for (const key of ['status','offer_id','packs','quantity','unit','total_rub']) assert.equal(result[key], expected[key], `${result.request_id}.${key}`);
  }
});
