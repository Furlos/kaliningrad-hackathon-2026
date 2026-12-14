import { normalizeText } from './normalize.mjs';
import { parseQuantity, parsePackConstraint, stripPackSizes } from './units.mjs';

export const CATEGORIES = [
  'Молоко', 'Масло сливочное', 'Мука', 'Яйца', 'Томаты',
  'Курица', 'Сливки', 'Сыр', 'Масло растительное', 'Рис',
];

export function detectCategory(input) {
  const text = normalizeText(input);
  if (/сливочн[\p{L}]* масл[\p{L}]*|масл[\p{L}]* сливочн[\p{L}]*/u.test(text)) return 'Масло сливочное';
  if (/томат|помидор/u.test(text)) return 'Томаты';
  if (/сливк/u.test(text)) return 'Сливки';
  if (/моцарелл|сулугуни|сырн[\p{L}]* продукт|сыр/u.test(text)) return 'Сыр';
  if (/масло|подсолнечн|оливков|рафинированн|нерафинированн/u.test(text)) {
    if (/молок|сливочн/u.test(text)) return null;
    return 'Масло растительное';
  }
  if (/молок|молоч|овсян[\p{L}]* напит/u.test(text)) return 'Молоко';
  if (/мук/u.test(text)) return 'Мука';
  if (/яйц|яиц/u.test(text)) return 'Яйца';
  if (/курин|куриц|грудк|индейк|индюш/u.test(text)) return 'Курица';
  if (/рис/u.test(text)) return 'Рис';
  return null;
}

function percentage(text, category, request = false) {
  if (request && ['Молоко','Сливки','Масло сливочное'].includes(category)) {
    // Decimal punctuation is often omitted in chat. First remove total quantity
    // and packaging so that 180 g and 10 kg cannot become fat percentages.
    let remaining = stripPackSizes(text);
    const quantity = parseQuantity(remaining);
    if (quantity) {
      const amount = quantity.rawAmount.replaceAll('.', '\\.');
      const unit = quantity.rawUnit;
      remaining = remaining.replace(new RegExp('(?<![\\p{L}\\p{N}.])' + amount + '\\s*' + unit + '(?![\\p{L}])','u'),' ');
      remaining = remaining.replace(new RegExp('(?<![\\p{L}\\p{N}])' + unit + '\\s*' + amount + '(?![\\p{L}\\p{N}.])','u'),' ');
    }
    const spaced = remaining.match(/(?<![\p{L}\p{N}.])(\d{1,2})\s+(\d)(?![\p{L}\p{N}.])/u);
    if (spaced) return Number(spaced[1] + '.' + spaced[2]);
    const decimal = remaining.match(/(?<![\p{L}\p{N}.])(\d{1,2}\.\d+)(?![\p{L}\p{N}.])/u);
    if (decimal) return Number(decimal[1]);
  }
  const match = text.match(/(\d+(?:\.\d+)?)\s*(?:%|процент(?:а|ов)?(?:\s|$))/u);
  if (match) return Number(match[1]);
  if (category === 'Молоко' || category === 'Сливки') {
    const implicit = text.match(/\b(\d+\.\d+)\s+(?=(?:ультра\s*)?пастериз|молочн|питьев)/u);
    if (implicit) return Number(implicit[1]);
  }
  return undefined;
}

function eggGrade(text) {
  const match = text.match(/(?<![\p{L}\p{N}])[cс]\s*([01])(?!\d)/iu);
  return match ? `C${match[1]}` : undefined;
}

export function extractAttributes(input, category, { request = false } = {}) {
  const text = normalizeText(input);
  const attributes = {};
  const fat = percentage(text, category, request);
  if (fat !== undefined && ['Молоко', 'Масло сливочное', 'Сливки'].includes(category)) attributes.fatPercent = fat;

  switch (category) {
    case 'Молоко':
      attributes.kind = /овсян|растительн|напиток/u.test(text) ? 'plant' : 'dairy';
      if (/безлактоз/u.test(text)) attributes.lactoseFree = true;
      if (/ультрапастериз|ультра пастериз/u.test(text)) attributes.processing = 'ultra_pasteurized';
      else if (/пастериз/u.test(text)) attributes.processing = 'pasteurized';
      break;
    case 'Масло сливочное':
      attributes.kind = /спред|маргарин|растительн/u.test(text) ? 'spread' : 'butter';
      if (/монолит/u.test(text)) attributes.form = 'monolith';
      break;
    case 'Мука':
      if (/ржан/u.test(text)) attributes.grain = 'rye';
      else if (/пшен/u.test(text)) attributes.grain = 'wheat';
      if (/высш|высшего сорта/u.test(text)) attributes.grade = 'highest';
      else if (/перв(?:ый|ого)? сорт/u.test(text)) attributes.grade = 'first';
      break;
    case 'Яйца':
      attributes.species = /перепел/u.test(text) ? 'quail' : 'chicken';
      if (eggGrade(text)) attributes.grade = eggGrade(text);
      break;
    case 'Томаты':
      attributes.productForm = /консерв/u.test(text) ? 'canned' : (request && !/свеж/u.test(text) ? 'fresh' : 'fresh');
      if (/черри/u.test(text)) attributes.shape = 'cherry';
      else if (/кругл/u.test(text)) attributes.shape = 'round';
      else if (/сливовид|сливк/u.test(text)) attributes.shape = 'plum';
      break;
    case 'Курица':
      attributes.species = /индейк|индюш/u.test(text) ? 'turkey' : 'chicken';
      if (/бедр/u.test(text)) attributes.cut = 'thigh';
      else if (/грудк/u.test(text)) attributes.cut = 'breast';
      if (/охлажд/u.test(text)) attributes.state = 'chilled';
      else if (/заморож|замороз/u.test(text)) attributes.state = 'frozen';
      if (/без\s+кож/u.test(text)) attributes.skinless = true;
      break;
    case 'Сливки':
      attributes.kind = /растительн/u.test(text) ? 'plant' : 'dairy';
      if (/для взбив/u.test(text)) attributes.use = 'whipping';
      break;
    case 'Сыр':
      if (/сырн\w* продукт/u.test(text)) attributes.kind = 'cheese_product';
      else if (/моцарелл/u.test(text)) attributes.kind = 'mozzarella';
      else if (/сулугуни/u.test(text)) attributes.kind = 'suluguni';
      if (/для пицц|пицца/u.test(text)) attributes.use = 'pizza';
      if (/рассол/u.test(text)) attributes.form = 'brine';
      break;
    case 'Масло растительное':
      if (/оливков/u.test(text)) attributes.source = 'olive';
      else if (/подсолнеч/u.test(text)) attributes.source = 'sunflower';
      if (/нераф/u.test(text)) attributes.refinement = 'unrefined';
      else if (/раф/u.test(text)) attributes.refinement = 'refined';
      break;
    case 'Рис':
      if (/круглозер|кругло зер/u.test(text)) attributes.grain = 'round';
      else if (/длиннозер|длинно зер/u.test(text)) attributes.grain = 'long';
      if (/пропар/u.test(text)) attributes.parboiled = true;
      break;
    default:
      break;
  }
  return attributes;
}

const UNSUPPORTED_MARKERS = [
  /органическ/u, /био(?:логическ)?\b/u, /халяль/u, /безглютен/u,
  /без\s+гмо/u, /фермерск/u, /сертифиц/u,
];

export function extractRequestSemantics(text) {
  const normalized = normalizeText(text);
  const category = detectCategory(normalized);
  const strictText = normalized
    .replace(/(?<![\p{L}\p{N}])(?:можно|допускаю|разрешаю)(?:\s+и)?\s+(?:заморож[\p{L}]*|кругл[\p{L}]*)/gu, ' ')
    .replace(/(?<![\p{L}\p{N}])(?:не|нельзя)\s+(?:заморож[\p{L}]*|кругл[\p{L}]*)/gu, ' ');
  const attributes = category ? extractAttributes(strictText, category, { request: true }) : {};
  const negativeAttributes = {};
  const allowedSubstitutions = {};

  if (category === 'Курица') {
    if (/не\s+(?:заморож|замороз)|нельзя\s+(?:заморож|замороз)|без\s+заморож/u.test(normalized)) {
      attributes.state = 'chilled';
      negativeAttributes.state = ['frozen'];
    }
    if (/можно\s+(?:и\s+)?заморож|допускаю\s+(?:и\s+)?заморож|разрешаю\s+(?:и\s+)?заморож/u.test(normalized)) {
      allowedSubstitutions.state = ['frozen'];
    }
  }
  if (category === 'Томаты') {
    if (/не\s+кругл|нельзя\s+кругл/u.test(normalized)) negativeAttributes.shape = ['round'];
    if (/можно\s+(?:и\s+)?кругл|допускаю\s+(?:и\s+)?кругл|разрешаю\s+(?:и\s+)?кругл/u.test(normalized)) {
      allowedSubstitutions.shape = ['round'];
    }
  }

  const unresolvedConstraints = UNSUPPORTED_MARKERS.filter((pattern) => pattern.test(normalized)).map((pattern) => pattern.source);
  const packConstraint = parsePackConstraint(text);
  if (packConstraint?.ambiguous) unresolvedConstraints.push('ambiguous_pack_size');
  const negativePermission = /не\s+(?:можно|разрешаю)|нельзя\s+(?:заморож|кругл)/u.test(normalized);
  if (negativePermission) {
    for (const key of Object.keys(allowedSubstitutions)) delete allowedSubstitutions[key];
  }

  return { category, attributes, negativeAttributes, allowedSubstitutions, unresolvedConstraints, ...(packConstraint && !packConstraint.ambiguous ? { packConstraint } : {}) };
}

export function productAttributesForOffer(offer) {
  const category = CATEGORIES.includes(offer.category) ? offer.category : null;
  if (!category) throw new Error(`Unknown catalog category: ${offer.category}`);
  return extractAttributes(`${offer.category} ${offer.name}`, category, { request: false });
}
