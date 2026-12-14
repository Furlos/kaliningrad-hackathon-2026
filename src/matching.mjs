import { productAttributesForOffer } from './products.mjs';
import { calculateOffer } from './math.mjs';

function valueEqual(left, right) {
  return typeof left === 'number' && typeof right === 'number' ? left === right : left === right;
}

export function classifyCompatibility(request, offer) {
  if (!request.category || request.category !== offer.category) return { accepted: false, reason: 'category' };
  if (request.unit !== offer.base_unit) return { accepted: false, reason: 'unit' };
  if (request.unresolvedConstraints?.length) return { accepted: false, reason: 'unresolved_constraints' };
  if (request.packConstraint && (request.packConstraint.unit !== offer.base_unit || request.packConstraint.quantityMicros !== offer.pack_quantity_micros)) return { accepted: false, reason: 'pack_size' };
  const offerAttributes = productAttributesForOffer(offer);
  for (const [key, excluded] of Object.entries(request.negativeAttributes ?? {})) {
    if (excluded.includes(offerAttributes[key])) return { accepted: false, reason: `prohibited_${key}` };
  }
  const mismatches = [];
  for (const [key, requested] of Object.entries(request.attributes ?? {})) {
    if (valueEqual(offerAttributes[key], requested)) continue;
    const allowed = request.allowedSubstitutions?.[key] ?? [];
    if (allowed.includes(offerAttributes[key])) mismatches.push({ key, from: requested, to: offerAttributes[key] });
    else return { accepted: false, reason: `attribute_${key}` };
  }
  return { accepted: true, level: mismatches.length ? 'analog' : 'exact', mismatches, offerAttributes };
}

function better(left, right) {
  if (left.calculation.totalRub !== right.calculation.totalRub) return left.calculation.totalRub < right.calculation.totalRub;
  return left.offer.offer_id < right.offer.offer_id;
}

export function chooseOffer(request, catalog) {
  let exact = null;
  let analog = null;
  let hasExactWithoutStock = false;
  if (!request.category) return { selected: null, reason: 'unknown_category' };
  for (const candidate of compatibleCandidates(request, catalog, { trackOutOfStock: () => { hasExactWithoutStock = true; } })) {
    if (candidate.compatibility.level === 'exact') {
      if (!exact || better(candidate, exact)) exact = candidate;
    } else if (!analog || better(candidate, analog)) {
      analog = candidate;
    }
  }
  if (exact) return { selected: exact, reason: null };
  if (analog) return { selected: analog, reason: null };
  return { selected: null, reason: hasExactWithoutStock ? 'insufficient_stock' : request.unresolvedConstraints?.length ? 'unknown_characteristic' : 'no_compatible_offer' };
}

export function findCandidates(request, catalog) {
  if (!request.category) return [];
  const all = compatibleCandidates(request, catalog);
  const exact = all.filter((candidate) => candidate.compatibility.level === 'exact');
  const selectedTier = exact.length ? exact : all.filter((candidate) => candidate.compatibility.level === 'analog');
  return selectedTier.sort((a, b) => a.calculation.totalRub - b.calculation.totalRub || (a.offer.offer_id < b.offer.offer_id ? -1 : a.offer.offer_id > b.offer.offer_id ? 1 : 0));
}

function compatibleCandidates(request, catalog, { trackOutOfStock } = {}) {
  const candidates = [];
  for (const offer of catalog) {
    const compatibility = classifyCompatibility(request, offer);
    if (!compatibility.accepted) continue;
    const calculation = calculateOffer(request, offer);
    if (!calculation) {
      if (compatibility.level === 'exact') trackOutOfStock?.(true);
      continue;
    }
    candidates.push({ offer, compatibility, calculation });
  }
  return candidates;
}
