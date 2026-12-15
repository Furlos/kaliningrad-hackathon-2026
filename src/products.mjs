import { normalizeText } from './normalize.mjs';
import { normalizeNumberWords } from './number-words.mjs';
import { requestPolarity, positiveCategoryText } from './semantic-polarity.mjs';
import { parseQuantity, parsePackConstraint, stripPackSizes } from './units.mjs';

export const CATEGORIES = [
  'Молоко', 'Масло сливочное', 'Мука', 'Яйца', 'Томаты',
  'Курица', 'Сливки', 'Сыр', 'Масло растительное', 'Рис',
];

export function detectCategory(input) {
  const text = normalizeText(input);
  if (/сливочн[\p{L}]* масл[\p{L}]*|масл[\p{L}]* сливочн[\p{L}]*|спред|сливочн[\p{L}]*\s+\d/u.test(text)) return 'Масло сливочное';
  // Fat percentage distinguishes butter from unspecified vegetable oil.
  if (/масл\p{L}*/u.test(text) && /\d+(?:\.\d+)?\s*(?:%|процент)/u.test(text)
      && !/подсолнеч|оливков|растительн|рафинирован|кокосов|кунжут|льнян|рапсов|пальмов/u.test(text)) return 'Масло сливочное';
  if (/томат|помидор|черри/u.test(text)) return 'Томаты';
  if (/слив(?:к|ок)/u.test(text)) return 'Сливки';
  if (/моцарелл|сулугуни|сырн[\p{L}]* продукт|сыр/u.test(text)) return 'Сыр';
  if (/масло|подсолнечн|оливков|рафинированн|нерафинированн/u.test(text)) {
    if (/молок|сливочн/u.test(text)) return null;
    return 'Масло растительное';
  }
  if (/молок|молоч|овсян[\p{L}]* напит|пастериз/u.test(text)) return 'Молоко';
  if (/мук|ржан|пшен/u.test(text)) return 'Мука';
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
      if (/сырн[\p{L}]* продукт/u.test(text)) attributes.kind = 'cheese_product';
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

// Explicit product variants outside this catalog must not collapse to a
// generic category. Unknown properties remain unresolved, not invented facts.
// Conservative on purpose: a negative or hypothetical mention may require
// clarification rather than an unsafe substitution.
const UNSUPPORTED_VARIANTS = {
  'Молоко': [/козь|козл|овеч|буйвол|кобыл|верблю|соев|миндаль|кокосов|рисов\p{L}*\s+напит|сух\p{L}*\s+молок/u],
  'Масло сливочное': [/без\s+сол|несолен|не\s+солен|солен|с\s+солью|топлен|гхи/u],
  'Мука': [/миндаль|кокосов|рисов|гречнев|кукуруз|нутов|овсян|цельнозерн|полбян/u],
  'Яйца': [/утин|гусин|страус|индюш|индей/u],
  'Курица': [/крыл|голен|окороч|печен|серд[це]|желуд|цел\p{L}*\s+туш|свинин|говядин|баранин/u],
  'Сыр': [/чеддер|пармезан|гауд|эдам|фет[ауы]|брынз|рикот|маскарпон|дорблю|камамбер|бри\b|творож|плавлен/u],
  'Рис': [/басмати|жасмин|арборио|бур\p{L}*|коричнев|дикий|черн\p{L}*|красн\p{L}*/u],
  'Масло растительное': [/кокосов|кунжут|льнян|рапсов|пальмов|кукуруз|авокад|горчич/u],
};
export function extractRequestSemantics(text) {
  const normalized = normalizeNumberWords(normalizeText(text));
  const category = detectCategory(positiveCategoryText(text)) ?? detectCategory(normalized);
  const local = requestPolarity(text, category);
  const attributes = category ? extractAttributes(local.positiveText, category, { request:true }) : {};
  for (const key of local.touched) delete attributes[key];
  Object.assign(attributes,local.attributes);
  const negativeAttributes = local.negativeAttributes;
  const allowedSubstitutions = local.allowedSubstitutions;
  const unresolvedConstraints = [...UNSUPPORTED_MARKERS.filter(pattern=>pattern.test(normalized)).map(pattern=>pattern.source),...local.unresolvedConstraints];
  for (const pattern of UNSUPPORTED_VARIANTS[category] ?? []) {
    if (pattern.test(normalized)) unresolvedConstraints.push('unsupported_product_variant:' + pattern.source);
  }
  const packConstraint = parsePackConstraint(local.positiveText);
  if (packConstraint?.ambiguous) unresolvedConstraints.push('ambiguous_pack_size');

  return { category, attributes, negativeAttributes, allowedSubstitutions, unresolvedConstraints, ...(packConstraint && !packConstraint.ambiguous ? { packConstraint } : {}) };
}

export function productAttributesForOffer(offer) {
  const category = CATEGORIES.includes(offer.category) ? offer.category : null;
  if (!category) throw new Error(`Unknown catalog category: ${offer.category}`);
  return extractAttributes(`${offer.category} ${offer.name}`, category, { request: false });
}
