/**
 * Exact optimizer for a multi-line supplier basket.
 * The caller owns semantic matching: `allowed_offer_ids` must contain only
 * offers that satisfy each need's mandatory attributes (including any
 * explicitly authorized substitutions).
 */
import { decimalToMicros, fromMicros } from '../../src/catalog.mjs';

export const DEFAULT_TARIFFS = Object.freeze({
  S1: { min_order_rub: 600, delivery_rub: 200 },
  S2: { min_order_rub: 600, delivery_rub: 350 },
  S3: { min_order_rub: 1000, delivery_rub: 0 },
  S4: { min_order_rub: 1000, delivery_rub: 300 },
  S5: { min_order_rub: 0, delivery_rub: 0 },
});

const ceilDiv = (a, b) => (a + b - 1n) / b;
export const SEARCH_NODE_LIMIT = 1_000_000;

export class OptimizationLimitError extends Error {
  constructor(limit) {
    super(`Basket optimizer exceeded its ${limit} search-node limit; reduce the basket or narrow eligible offers.`);
    this.name = 'OptimizationLimitError';
    this.code = 'OPTIMIZATION_LIMIT';
  }
}

function validate(needs, offers, tariffs) {
  if (!Array.isArray(needs) || !Array.isArray(offers)) throw new TypeError('needs and offers must be arrays');
  const needIds = new Set(), offerById = new Map(), needQuantityMicros = new Map(), offerPackMicros = new Map();
  for (const n of needs) {
    if (!n || typeof n.need_id !== 'string' || !n.need_id) throw new TypeError('Each need requires a non-empty need_id');
    if (needIds.has(n.need_id)) throw new TypeError(`Duplicate need_id: ${n.need_id}`);
    needIds.add(n.need_id);
    if (!(Number.isFinite(n.quantity) && n.quantity > 0) || typeof n.unit !== 'string' || !n.unit) throw new TypeError(`Invalid quantity/unit for ${n.need_id}`);
    if (!Array.isArray(n.allowed_offer_ids)) throw new TypeError(`allowed_offer_ids must be an array for ${n.need_id}`);
    try { needQuantityMicros.set(n.need_id, decimalToMicros(n.quantity)); }
    catch { throw new TypeError(`Invalid quantity precision for ${n.need_id}`); }
  }
  for (const o of offers) {
    if (!o || typeof o.offer_id !== 'string' || !o.offer_id || typeof o.supplier_id !== 'string' || !o.supplier_id) throw new TypeError('Each offer requires offer_id and supplier_id');
    if (offerById.has(o.offer_id)) throw new TypeError(`Duplicate offer_id: ${o.offer_id}`);
    if (!(Number.isFinite(o.pack_quantity) && o.pack_quantity > 0) || !Number.isInteger(o.pack_price_rub) || o.pack_price_rub < 0 || !Number.isInteger(o.stock_packs) || o.stock_packs < 0 || typeof o.base_unit !== 'string') throw new TypeError(`Invalid offer data: ${o.offer_id}`);
    try { offerPackMicros.set(o.offer_id, decimalToMicros(o.pack_quantity)); }
    catch { throw new TypeError(`Invalid pack quantity precision for ${o.offer_id}`); }
    offerById.set(o.offer_id, o);
  }
  for (const [sid, t] of Object.entries(tariffs)) {
    if (!Number.isInteger(t.min_order_rub) || t.min_order_rub < 0 || !Number.isInteger(t.delivery_rub) || t.delivery_rub < 0) throw new TypeError(`Invalid tariff for ${sid}`);
  }
  return { offerById, needQuantityMicros, offerPackMicros };
}

/**
 * @param {{needs: Array, offers: Array, tariffs?: Record<string,{min_order_rub:number,delivery_rub:number}>}} input
 * Each need: {need_id, quantity, unit, allowed_offer_ids}. Each offer follows catalog.json.
 * Returns {status:'optimal'|'no_feasible_basket', ...}. It never returns a partial basket.
 */
export function optimizeBasket({ needs, offers, tariffs = DEFAULT_TARIFFS, searchNodeLimit = SEARCH_NODE_LIMIT }) {
  if (!Number.isSafeInteger(searchNodeLimit) || searchNodeLimit < 1) throw new TypeError('searchNodeLimit must be a positive safe integer');
  const { offerById, needQuantityMicros, offerPackMicros } = validate(needs, offers, tariffs);
  if (needs.length === 0) return { status: 'optimal', lines: [], suppliers: [], merchandise_rub: 0, delivery_rub: 0, total_rub: 0 };

  const options = needs.map(n => {
    const seen = new Set();
    return n.allowed_offer_ids.map(id => {
      if (seen.has(id)) return null;
      seen.add(id);
      const o = offerById.get(id);
      if (!o || o.base_unit !== n.unit) return null;
      const packCount = ceilDiv(needQuantityMicros.get(n.need_id), offerPackMicros.get(o.offer_id));
      if (packCount > BigInt(o.stock_packs)) return null;
      const packs = Number(packCount);
      const fulfilledMicros = packCount * offerPackMicros.get(o.offer_id);
      return { offer: o, packs, merchandise: packs * o.pack_price_rub,
        fulfilled: fromMicros(fulfilledMicros), fulfilledMicros };
    }).filter(Boolean).sort((a,b) => a.merchandise-b.merchandise || a.offer.offer_id.localeCompare(b.offer.offer_id));
  });
  if (options.some(x => x.length === 0)) return noBasket(needs, options);

  // Constrained/high-impact rows first; bounds remain based on per-row minima.
  const order = needs.map((_,i)=>i).sort((a,b)=>options[a].length-options[b].length || b-a);
  const suffixMin = Array(order.length + 1).fill(0);
  for (let k=order.length-1;k>=0;k--) suffixMin[k]=suffixMin[k+1]+options[order[k]][0].merchandise;
  let best = null;
  let bestSignature = null;
  let visitedNodes = 0;
  const chosen = Array(needs.length);
  const supplierGoods = new Map(), offerPacks = new Map(), usedSuppliers = new Set();

  function optimisticSignature() {
    return needs.map((need, index) => {
      const candidates = chosen[index] ? [chosen[index]] : options[index];
      let candidate = candidates[0];
      for (let i = 1; i < candidates.length; i++) {
        const next = candidates[i];
        if (`${next.offer.offer_id}:${next.packs}` < `${candidate.offer.offer_id}:${candidate.packs}`) candidate = next;
      }
      return `${need.need_id}:${candidate.offer.offer_id}:${candidate.packs}`;
    }).join('|');
  }

  function visit(depth, merchandiseSoFar) {
    visitedNodes++;
    if (visitedNodes > searchNodeLimit) throw new OptimizationLimitError(searchNodeLimit);
    const lowerBound = merchandiseSoFar + suffixMin[depth];
    if (best && lowerBound > best.total_rub) return;
    // Ignore stock/MOQ constraints for a safe lexical lower bound on this branch.
    if (best && lowerBound === best.total_rub && optimisticSignature() >= bestSignature) return;
    if (depth === order.length) {
      let delivery = 0;
      for (const sid of usedSuppliers) {
        const tariff = tariffs[sid] ?? { min_order_rub: 0, delivery_rub: 0 };
        if ((supplierGoods.get(sid) || 0) < tariff.min_order_rub) return;
        delivery += tariff.delivery_rub;
      }
      const total = merchandiseSoFar + delivery;
      const lines = needs.map((n,i) => {
        const c=chosen[i];
      return { need_id:n.need_id, offer_id:c.offer.offer_id, supplier_id:c.offer.supplier_id,
          packs:c.packs, quantity:c.fulfilled, unit:n.unit,
          surplus:fromMicros(c.fulfilledMicros-needQuantityMicros.get(n.need_id)),
          merchandise_rub:c.merchandise };
      });
      const suppliers=[...usedSuppliers].sort().map(sid=>({supplier_id:sid,
        merchandise_rub:supplierGoods.get(sid), delivery_rub:(tariffs[sid]??{delivery_rub:0}).delivery_rub,
        total_rub:supplierGoods.get(sid)+(tariffs[sid]??{delivery_rub:0}).delivery_rub}));
      const candidate={status:'optimal',lines,suppliers,merchandise_rub:merchandiseSoFar,delivery_rub:delivery,total_rub:total};
      const candidateSignature = signature(lines);
      if (!best || total < best.total_rub || (total === best.total_rub && candidateSignature < bestSignature)) {
        best = candidate;
        bestSignature = candidateSignature;
      }
      return;
    }
    const i=order[depth];
    for (const c of options[i]) {
      const {offer:o,packs,merchandise}=c, sid=o.supplier_id;
      const nextPacks=(offerPacks.get(o.offer_id)||0)+packs;
      if (nextPacks>o.stock_packs) continue;
      const oldGoods=supplierGoods.get(sid)||0;
      offerPacks.set(o.offer_id,nextPacks); supplierGoods.set(sid,oldGoods+merchandise);
      const wasUsed=usedSuppliers.has(sid); usedSuppliers.add(sid); chosen[i]=c;
      visit(depth+1,merchandiseSoFar+merchandise);
      chosen[i]=undefined;
      if (!wasUsed) usedSuppliers.delete(sid);
      if (oldGoods===0) supplierGoods.delete(sid); else supplierGoods.set(sid,oldGoods);
      if(nextPacks===packs) offerPacks.delete(o.offer_id); else offerPacks.set(o.offer_id,nextPacks-packs);
    }
  }
  visit(0,0);
  return best ?? noBasket(needs, options);
}

function signature(lines) { return lines.map(x=>`${x.need_id}:${x.offer_id}:${x.packs}`).join('|'); }
function noBasket(needs, options) {
  return {status:'no_feasible_basket',lines:[],suppliers:[],merchandise_rub:null,delivery_rub:null,total_rub:null,
    uncovered_need_ids:needs.filter((_,i)=>!options[i]?.length).map(n=>n.need_id),
    reason:options.some(x=>!x.length)?'no_compatible_in_stock_offer':'supplier_minimum_or_shared_stock_constraints'};
}
