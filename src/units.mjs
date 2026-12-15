import { decimalToMicros } from './catalog.mjs';
import { normalizeText } from './normalize.mjs';
import { normalizeNumberWords } from './number-words.mjs';

const unitToBase = new Map([
  ['кг', ['kg', 1n]], ['кило', ['kg', 1n]], ['килограмм', ['kg', 1n]], ['килограмма', ['kg', 1n]], ['килограммов', ['kg', 1n]], ['kg', ['kg', 1n]],
  ['г', ['kg', 1_000n]], ['гр', ['kg', 1_000n]], ['грамм', ['kg', 1_000n]], ['грам', ['kg', 1_000n]], ['грамма', ['kg', 1_000n]], ['граммов', ['kg', 1_000n]], ['g', ['kg', 1_000n]],
  ['л', ['l', 1n]], ['литр', ['l', 1n]], ['литра', ['l', 1n]], ['литров', ['l', 1n]], ['l', ['l', 1n]],
  ['мл', ['l', 1_000n]], ['миллилитр', ['l', 1_000n]], ['миллилитра', ['l', 1_000n]], ['миллилитров', ['l', 1_000n]], ['ml', ['l', 1_000n]],
  ['шт', ['pcs', 1n]], ['штука', ['pcs', 1n]], ['штуки', ['pcs', 1n]], ['штук', ['pcs', 1n]], ['единица', ['pcs', 1n]], ['единицы', ['pcs', 1n]], ['pcs', ['pcs', 1n]],
]);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const unitAlternation = [...unitToBase.keys()].sort((a, b) => b.length - a.length).map(escapeRegex).join('|');
const amount = '(\\d{1,3}(?:\\s\\d{3})*(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
const afterNumber = new RegExp(`(?<![\\p{L}\\p{N}])${amount}\\s*(${unitAlternation})(?![\\p{L}])`, 'iu');
const beforeNumber = new RegExp(`(?<![\\p{L}\\p{N}])(${unitAlternation})\\s*${amount}(?![\\p{L}\\p{N}])`, 'iu');

export function normalizeUnitAmount(value, rawUnit) {
  const key = normalizeText(rawUnit).replaceAll(' ', '');
  const entry = unitToBase.get(key);
  if (!entry) throw new Error(`Unsupported unit: ${rawUnit}`);
  const [unit, divisor] = entry;
  const sourceMicros = decimalToMicros(String(value).replaceAll(' ', ''));
  return { unit, quantityMicros: sourceMicros / divisor };
}


/** A per-pack size is not the total demand. Only explicit packaging wording
 * (or "по N grams/litres") creates this mandatory constraint. */
function packagingMatches(normalized) {
  const marker = '(?:пачк[\\p{L}]*|мешк[\\p{L}]*|лотк[\\p{L}]*|ящик[\\p{L}]*|канистр[\\p{L}]*|монолит[\\p{L}]*|блок[\\p{L}]*|короб[\\p{L}]*|упаковк[\\p{L}]*|фасовк[\\p{L}]*|пакет[\\p{L}]*|бутылк[\\p{L}]*|коробк[\\p{L}]*)';
  const prefix = new RegExp('(?<![\\p{L}\\p{N}])(?:' + marker + '\\s*(?:по\\s+|весом\\s+|объемом\\s+)?|по\\s+)' + amount + '\\s*(' + unitAlternation + ')(?![\\p{L}])', 'giu');
  const suffix = new RegExp('(?<![\\p{L}\\p{N}])' + amount + '\\s*(' + unitAlternation + ')(?![\\p{L}])\\s+в\\s+' + marker + '(?![\\p{L}])', 'giu');
  const forward = [...normalized.matchAll(prefix)].filter(m => {
    // A bare amount following a described container in the locative is
    // ambiguous ("в стеклянной бутылке 2 л"). Do not consume the demand
    // as a pack size unless an explicit per-package marker is present.
    const before = normalized.slice(0,m.index);
    const describedContainer = /(?:^|\s)в\s+\p{L}+\s*$/u.test(before);
    const bareAmount = /^(?:бутылке|упаковке|пачке|коробке|канистре|пакете|мешке|ящике|лотке)\s+\d/u.test(m[0]);
    return !(describedContainer && bareAmount);
  });
  // "5 кг в пачках по 180 г": the forward expression owns the pack
  // marker. The preceding 5 kg is the total, not a second pack size.
  const reverse = [...normalized.matchAll(suffix)].filter(m => !forward.some(p => p.index < m.index + m[0].length && m.index < p.index + p[0].length));
  return [...forward, ...reverse];
}
export function parsePackConstraint(text) {
  const matches = packagingMatches(normalizeText(text));
  if (!matches.length) return null;
  const values = matches.map(m => normalizeUnitAmount(m[1], m[2]));
  const first = values[0];
  if (first.quantityMicros <= 0n || values.some(v => v.quantityMicros !== first.quantityMicros || v.unit !== first.unit)) {
    return { ambiguous: true };
  }
  return first;
}
export function stripPackSizes(text) {
  const normalized = normalizeText(text);
  let stripped = normalized;
  for (const match of packagingMatches(normalized).sort((a,b) => b.index-a.index)) {
    stripped = stripped.slice(0,match.index) + ' ' + stripped.slice(match.index+match[0].length);
  }
  return stripped.replace(/\s+/gu,' ').trim();
}

export function parseQuantity(text) {
  // Keep clause boundaries: "в бутылке, 2 л" is a demand, not a 2 l pack.
  const separated=text.replace(/(?<!\d)[,;:]|[,;:](?!\d)/gu,' . ');
  const normalized = stripPackSizes(normalizeNumberWords(normalizeText(separated)));
  const after = normalized.match(afterNumber);
  const before = after ? null : normalized.match(beforeNumber);
  if (!after && !before) return null;
  const rawAmount = after ? after[1] : before[2];
  const rawUnit = after ? after[2] : before[1];
  return { ...normalizeUnitAmount(rawAmount, rawUnit), rawAmount, rawUnit };
}

export function toBaseUnit(unit, quantity) {
  if (!unitToBase.has(normalizeText(unit).replaceAll(' ', ''))) throw new Error(`Unsupported unit: ${unit}`);
  return normalizeUnitAmount(quantity, unit);
}
