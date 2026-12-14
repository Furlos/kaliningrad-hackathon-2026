import { readFile } from 'node:fs/promises';

export const MICRO = 1_000_000n;
export const BASE_UNITS = new Set(['kg', 'l', 'pcs']);

export function decimalToMicros(value) {
  const raw = String(value).trim().replace(',', '.');
  const match = raw.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) throw new Error(`Invalid decimal value: ${raw}`);
  const [, sign, whole, fraction = ''] = match;
  if (fraction.length > 6 && /[1-9]/.test(fraction.slice(6))) {
    throw new Error(`Precision exceeds 6 decimal places: ${raw}`);
  }
  const scaled = BigInt(whole) * MICRO + BigInt((fraction.slice(0, 6) + '000000').slice(0, 6));
  return sign === '-' ? -scaled : scaled;
}

export function fromMicros(value) {
  return Number(value) / Number(MICRO);
}

export function validateCatalog(catalog) {
  if (!Array.isArray(catalog)) throw new Error('Catalog must be a JSON array');
  const ids = new Set();
  for (const [index, offer] of catalog.entries()) {
    const prefix = `catalog[${index}]`;
    if (!offer || typeof offer !== 'object') throw new Error(`${prefix} must be an object`);
    for (const key of ['offer_id', 'supplier_id', 'category', 'name', 'base_unit']) {
      if (typeof offer[key] !== 'string' || !offer[key].trim()) throw new Error(`${prefix}.${key} must be a non-empty string`);
    }
    if (!BASE_UNITS.has(offer.base_unit)) throw new Error(`${prefix}.base_unit is unsupported`);
    if (ids.has(offer.offer_id)) throw new Error(`Duplicate offer_id: ${offer.offer_id}`);
    ids.add(offer.offer_id);
    const quantity = decimalToMicros(offer.pack_quantity);
    if (quantity <= 0n) throw new Error(`${prefix}.pack_quantity must be positive`);
    if (!Number.isSafeInteger(offer.pack_price_rub) || offer.pack_price_rub < 0) {
      throw new Error(`${prefix}.pack_price_rub must be a non-negative integer`);
    }
    if (!Number.isSafeInteger(offer.stock_packs) || offer.stock_packs < 0) {
      throw new Error(`${prefix}.stock_packs must be a non-negative integer`);
    }
    offer.pack_quantity_micros = quantity;
  }
  return catalog;
}

export async function loadCatalog(path) {
  const parsed = JSON.parse(await readFile(path, 'utf8'));
  return validateCatalog(parsed);
}
