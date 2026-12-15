import { parseQuantity } from './units.mjs';
import { extractRequestSemantics } from './products.mjs';
import { SUBSTITUTABLE_KEYS } from './semantic-polarity.mjs';
import { normalizeUnitAmount } from './units.mjs';

export function parseRequestRules(request) {
  if (!request || typeof request.text !== 'string') throw new Error('Each request needs a text string');
  const quantity = parseQuantity(request.text);
  if (!quantity || quantity.quantityMicros <= 0n) throw new Error(`Could not extract a positive quantity and unit from: ${request.text}`);
  const semantic = extractRequestSemantics(request.text);
  return {
    category: semantic.category,
    quantityMicros: quantity.quantityMicros,
    unit: quantity.unit,
    attributes: semantic.attributes,
    negativeAttributes: semantic.negativeAttributes,
    allowedSubstitutions: semantic.allowedSubstitutions,
    unresolvedConstraints: semantic.unresolvedConstraints,
    ...(semantic.packConstraint ? { packConstraint: semantic.packConstraint } : {}),
    source: 'rules',
  };
}

export function validateExtractedSpec(raw, source = 'ai') {
  const allowedCategories = new Set(['Молоко','Масло сливочное','Мука','Яйца','Томаты','Курица','Сливки','Сыр','Масло растительное','Рис']);
  const allowedTopLevel = new Set(['category','quantity','unit','attributes','negativeAttributes','allowedSubstitutions','unresolvedConstraints']);
  const attributeDomains = {
    kind: new Set(['plant','dairy','butter','spread','cheese_product','mozzarella','suluguni']),
    fatPercent: 'number', lactoseFree: 'boolean',
    processing: new Set(['pasteurized','ultra_pasteurized']),
    form: new Set(['monolith','brine']),
    grain: new Set(['wheat','rye','round','long']),
    grade: new Set(['highest','first','C0','C1']),
    species: new Set(['chicken','quail','turkey']),
    shape: new Set(['cherry','round','plum']),
    productForm: new Set(['fresh','canned']),
    cut: new Set(['breast','thigh']),
    state: new Set(['frozen','chilled']),
    skinless: 'boolean', use: new Set(['pizza','whipping']),
    source: new Set(['olive','sunflower']),
    refinement: new Set(['refined','unrefined']), parboiled: 'boolean',
  };
  const categoryKeys = {
    'Молоко': ['kind','fatPercent','lactoseFree','processing'],
    'Масло сливочное': ['kind','fatPercent','form'],
    'Мука': ['grain','grade'], 'Яйца': ['species','grade'],
    'Томаты': ['productForm','shape'], 'Курица': ['species','cut','state','skinless'],
    'Сливки': ['kind','fatPercent','use'], 'Сыр': ['kind','use','form'],
    'Масло растительное': ['source','refinement'], 'Рис': ['grain','parboiled'],
  };
  const validAttributeValue = (key, value) => {
    const domain = attributeDomains[key];
    if (domain === 'number') return typeof value === 'number' && value >= 0 && value <= 100;
    if (domain === 'boolean') return typeof value === 'boolean';
    return domain instanceof Set && domain.has(value);
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${source} must return a JSON object`);
  for (const key of Object.keys(raw)) if (!allowedTopLevel.has(key)) throw new Error(`${source} returned forbidden field: ${key}`);
  if (raw.category !== null && !allowedCategories.has(raw.category)) throw new Error(`${source} returned an unknown category`);
  if (!Number.isFinite(raw.quantity) || raw.quantity <= 0) throw new Error(`${source} returned an invalid quantity`);
  if (!['kg','g','l','ml','pcs','шт','кг','г','л','мл'].includes(raw.unit)) throw new Error(`${source} returned an unsupported unit`);
  if (!raw.attributes || typeof raw.attributes !== 'object' || Array.isArray(raw.attributes)) throw new Error(`${source} returned invalid attributes`);
  if (!raw.allowedSubstitutions || typeof raw.allowedSubstitutions !== 'object' || Array.isArray(raw.allowedSubstitutions)) {
    throw new Error(`${source} returned invalid substitutions`);
  }
  if (!raw.negativeAttributes || typeof raw.negativeAttributes !== 'object' || Array.isArray(raw.negativeAttributes)) {
    throw new Error(`${source} returned invalid exclusions`);
  }
  const keysForCategory = new Set(categoryKeys[raw.category] ?? []);
  for (const [key, value] of Object.entries(raw.attributes)) {
    if (!keysForCategory.has(key)) throw new Error(`${source} returned an attribute not valid for this category: ${key}`);
    if (!validAttributeValue(key, value)) throw new Error(`${source} returned an unknown ${key} value`);
  }
  for (const [key, values] of Object.entries(raw.negativeAttributes)) {
    if (!keysForCategory.has(key) || !Array.isArray(values) || values.some((value) => !validAttributeValue(key, value))) {
      throw new Error(`${source} returned invalid exclusions for ${key}`);
    }
  }
  for (const [key, values] of Object.entries(raw.allowedSubstitutions)) {
    if (!SUBSTITUTABLE_KEYS.includes(key) || !keysForCategory.has(key) || !Array.isArray(values) || values.length === 0 || values.some((value) => !validAttributeValue(key, value))) {
      throw new Error(`${source} returned invalid allowed substitutions for ${key}`);
    }
  }
  if (!Array.isArray(raw.unresolvedConstraints) || raw.unresolvedConstraints.some((value) => typeof value !== 'string')) {
    throw new Error(`${source} returned invalid unresolved constraints`);
  }
  const quantity = normalizeUnitAmount(raw.quantity, raw.unit);
  return {
    category: raw.category,
    quantityMicros: quantity.quantityMicros,
    unit: quantity.unit,
    attributes: raw.attributes,
    negativeAttributes: raw.negativeAttributes ?? {},
    allowedSubstitutions: raw.allowedSubstitutions,
    unresolvedConstraints: Array.isArray(raw.unresolvedConstraints) ? raw.unresolvedConstraints : [],
    source,
  };
}
