import { decimalToMicros } from './catalog.mjs';
import { normalizeText } from './normalize.mjs';

const unitToBase = new Map([
  ['кг', ['kg', 1n]], ['кило', ['kg', 1n]], ['килограмм', ['kg', 1n]], ['килограмма', ['kg', 1n]], ['килограммов', ['kg', 1n]], ['kg', ['kg', 1n]],
  ['г', ['kg', 1_000n]], ['гр', ['kg', 1_000n]], ['грамм', ['kg', 1_000n]], ['грамма', ['kg', 1_000n]], ['граммов', ['kg', 1_000n]], ['g', ['kg', 1_000n]],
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

export function parseQuantity(text) {
  const normalized = normalizeText(text);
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
