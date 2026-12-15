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
  'Курица': [/крыл|ножк|голен|окороч|печен|серд[це]|желуд|цел\p{L}*\s+туш|свинин|говядин|баранин/u],
  'Сыр': [/чеддер|пармезан|гауд|эдам|фет[ауы]|брынз|рикот|маскарпон|дорблю|камамбер|бри\b|творож|плавлен/u],
  'Рис': [/басмати|жасмин|арборио|бур\p{L}*|коричнев|дикий|черн\p{L}*|красн\p{L}*/u],
  'Масло растительное': [/кокосов|кунжут|льнян|рапсов|пальмов|кукуруз|авокад|горчич/u],
};

const ADDITIONAL_UNVERIFIED = [
  /без\s+(?:сахар|сол|добавок|консервант|красител|стабилизатор)/u,
  /стерилизован|шоколадн|сгущен|копчен|вялен|маринован|солен|порошков|сублимирован|вакуумн|с\s+кожей/u
];
const EXTRA_VARIANTS = {
  'Молоко': [/топлен|сухо[йе]|коз[льи]|буйвол|без\s+сахар/u],
  'Масло сливочное': [/шоколад|топлен|с\s+добавк/u],
  'Мука': [/втор\p{L}*\s+сорт|обойная|цельнозерн|самоподнимающ/u],
  'Яйца': [/(?<![\p{L}\p{N}])[cс]\s*[23вb](?![\p{L}\p{N}])|высш\p{L}*\s+категори|отборн/u],
  'Томаты': [/зелен\p{L}*|желт\p{L}*|вялен|сушен|маринован/u],
  'Курица': [/копчен|жарен|варен|маринован|с\s+кожей|на\s+кости/u],
  'Сливки': [/сух\p{L}*|сгущен|с\s+сахар/u],
  'Сыр': [/эмментал|рокфор|грана|маасдам|чечил|копчен|плавлен|терт\p{L}*|нарезк/u],
  'Масло растительное': [/тыквен|орехов|виноградн|рыжиков|кунжут|арахис|соев/u],
  'Рис': [/для\s+суши|для\s+ризотто|дроблен|нешлифован/u]
};
// A category keyword alone is not evidence that an unrecognized adjoining
// variant belongs to that category. Treat unfamiliar direct modifiers as
// unresolved rather than silently discarding them.
const PRODUCT_HEAD = {
  'Молоко': /^(?:молок|молочк|напит)/u,
  'Масло сливочное': /^масл/u, 'Мука': /^мук/u,
  'Яйца': /^(?:яйц|яиц)/u, 'Томаты': /^(?:томат|помидор)/u,
  'Курица': /^(?:куриц|грудк|бедр|филе)/u,
  'Сливки': /^слив(?:к|ок)/u, 'Сыр': /^(?:сыр|моцарелл|сулугуни)/u,
  'Масло растительное': /^масл/u, 'Рис': /^рис(?:а|у|ом|е)?$/u
};
const CATALOG_WORD = {
  'Молоко': /^(?:молок|молоч|напит|овсян|растительн|коров|ультр|пастериз|безлактоз)/u,
  'Масло сливочное': /^(?:масл|сливоч|спред|маргарин|растительн|монолит)/u,
  'Мука': /^(?:мук|пшен|ржан|высш|перв|сорт)/u,
  'Яйца': /^(?:яйц|яиц|курин|куриц|перепел|перв|нулев|категори|[cс][01]$)/u,
  'Томаты': /^(?:томат|помидор|черри|свеж|сливк|сливовид|кругл|консерв|резан)/u,
  'Курица': /^(?:курин|куриц|филе|грудк|бедр|индей|индюш|охлажд|заморож|замороз|кож)/u,
  'Сливки': /^(?:сливк|сливок|молоч|растительн|взбив|питьев)/u,
  'Сыр': /^(?:сыр|моцарелл|сулугуни|продукт|рассол|пицц|блок)/u,
  'Масло растительное': /^(?:масл|растительн|подсолнеч|оливков|раф|нераф)/u,
  'Рис': /^(?:рис|кругл|длинн|зерн|пропар)/u
};
const REQUEST_WORD = /^(?:нуж|надо|хоч|закаж|закуп|покуп|подб|возьм|привез|отмер|дай|давай|сдел|постав|пожалуй|прос|треб|ищ|необход|исключ|разреш|допуск|допуст|нельз|можно|только|строго|именно|люб|обыч|настоящ|свобод|подход|размер|фасов|пач|упаков|короб|меш|ящик|лоток|бутыл|канистр|штук|литр|килограмм|грамм|процент|жирност|категор|сорт|перв|нулев|полк|монолит|парт|блок|отдельн|мелк|крупн|замен|взамен|суммар|сумм|дешев|дорог|налич|остат|объем|вес|колич|достат|нехват|год|рассматр|предлаг|подмен|бер|брат|пицц|вариант|вчера|сегодня|завтра|еще|общ|всего)/u;
const COMMON_WORDS = new Set(['г','кг','л','мл','шт','kg','g','l','ml','pcs','в','на','для','по','с','со','без','от','до','к','у','из','и','или','а','но','не','ни','нет','да','как','если','при','это','его','ее','их','так','вот','x','c','с','вс','1','2']);
function unfamiliarRequestModifiers(text,category) {
  const head=PRODUCT_HEAD[category], word=CATALOG_WORD[category];
  if (!head || !word) return [];
  const tokens=normalizeNumberWords(normalizeText(text)).split(/\s+/u);
  const known=t=>!t||COMMON_WORDS.has(t)||/^[\d.%]/u.test(t)||word.test(t)||REQUEST_WORD.test(t);
  const unknown=[];
  for(let i=0;i<tokens.length;i++){
    if(!head.test(tokens[i]))continue;
    const prev=tokens[i-1],next=tokens[i+1];
    if(!known(prev)&&/(?:ый|ий|ая|яя|ое|ее|ые|ие|ого|его|ому|ему|ую|юю|ой|ей|ых|их|ым|им)$/u.test(prev))unknown.push(prev);
    if(!known(next)&&/^\p{L}+$/u.test(next))unknown.push(next);
  }
  // Context before the product is commonly a purpose ("на банкет").
  // After the product, check unaccounted descriptions anywhere in the
  // request, including composition, packaging and preparation phrases.
  const descriptiveStart=tokens.findIndex(t=>head.test(t)||word.test(t));
  const nonConstraints=/^(?:пожирнее|постнее|остальн|хотим|килограммов|литров|граммов|примес|десятк|дюжин|настоящ|достаточн|важн|принципиальн|услови|парт|налич|половин|отсутств)/u;
  const purpose=/^(?:банкет|крем|соус|салат|плов|хачапури|кухн|склад|смен|гарнир|закваск|дегустац|раздач|запас|подач|столов|пицц|варк|фритюр|десерт|каш|грил|тест|меню|закуск)/u;
  for(let i=descriptiveStart+1;descriptiveStart>=0&&i<tokens.length;i++){
    const t=tokens[i], prev=tokens[i-1];
    if(known(t)||nonConstraints.test(t)||purpose.test(t))continue;
    if(/^(?:[а-я]+)(?:ый|ий|ая|яя|ое|ее|ые|ие|ого|его|ому|ему|ую|юю|ой|ей|ых|их|ым|им)$/u.test(t))unknown.push(t);
    if(['с','со','без','на','в','из'].includes(prev)&&/^\p{L}+$/u.test(t))unknown.push(t);
  }
  return [...new Set(unknown)];
}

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
  for (const pattern of [...ADDITIONAL_UNVERIFIED, ...(EXTRA_VARIANTS[category] ?? [])]) {
    if (pattern.test(normalized)) unresolvedConstraints.push('unverified_attribute:' + pattern.source);
  }
  for(const token of unfamiliarRequestModifiers(local.positiveText,category)) unresolvedConstraints.push('unverified_request_modifier:'+token);
  const packConstraint = parsePackConstraint(local.positiveText);
  if (packConstraint?.ambiguous) unresolvedConstraints.push('ambiguous_pack_size');

  return { category, attributes, negativeAttributes, allowedSubstitutions, unresolvedConstraints, ...(packConstraint && !packConstraint.ambiguous ? { packConstraint } : {}) };
}

export function productAttributesForOffer(offer) {
  const category = CATEGORIES.includes(offer.category) ? offer.category : null;
  if (!category) throw new Error(`Unknown catalog category: ${offer.category}`);
  return extractAttributes(`${offer.category} ${offer.name}`, category, { request: false });
}
