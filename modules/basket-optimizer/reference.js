// Deliberately simple exhaustive oracle for small test fixtures only.
import { DEFAULT_TARIFFS } from './optimizer.js';
export function exhaustiveBasket({needs, offers, tariffs=DEFAULT_TARIFFS}) {
  const byId=new Map(offers.map(o=>[o.offer_id,o])); let best=null;
  const rows=[];
  for(const n of needs){
    const cs=[];
    for(const id of n.allowed_offer_ids){const o=byId.get(id);if(!o||o.base_unit!==n.unit)continue;
      const packs=Math.ceil((n.quantity-1e-9)/o.pack_quantity);if(packs>o.stock_packs)continue;
      cs.push({offer:o,packs,fulfilled:packs*o.pack_quantity,merchandise:packs*o.pack_price_rub});}
    if(!cs.length)return {status:'no_feasible_basket',lines:[],suppliers:[],merchandise_rub:null,delivery_rub:null,total_rub:null}; rows.push(cs);
  }
  const assignment=[];
  function rec(i){if(i<needs.length){for(const c of rows[i]){assignment[i]=c;rec(i+1)}return;}
    const used=new Map(), stock=new Map();let goods=0;
    for(const c of assignment){const o=c.offer;goods+=c.merchandise;used.set(o.supplier_id,(used.get(o.supplier_id)||0)+c.merchandise);stock.set(o.offer_id,(stock.get(o.offer_id)||0)+c.packs);}
    for(const [id,p] of stock)if(p>byId.get(id).stock_packs)return;
    let delivery=0;for(const [sid,sum] of used){const t=tariffs[sid]??{min_order_rub:0,delivery_rub:0};if(sum<t.min_order_rub)return;delivery+=t.delivery_rub;}
    const total=goods+delivery;if(best&&total>=best.total_rub)return;
    const lines=needs.map((n,j)=>{const c=assignment[j];return {need_id:n.need_id,offer_id:c.offer.offer_id,supplier_id:c.offer.supplier_id,packs:c.packs,quantity:c.fulfilled,unit:n.unit,surplus:Math.max(0,c.fulfilled-n.quantity),merchandise_rub:c.merchandise};});
    const suppliers=[...used].sort(([a],[b])=>a.localeCompare(b)).map(([supplier_id,merchandise_rub])=>({supplier_id,merchandise_rub,delivery_rub:(tariffs[supplier_id]??{delivery_rub:0}).delivery_rub,total_rub:merchandise_rub+(tariffs[supplier_id]??{delivery_rub:0}).delivery_rub}));
    best={status:'optimal',lines,suppliers,merchandise_rub:goods,delivery_rub:delivery,total_rub:total};
  }
  rec(0);return best??{status:'no_feasible_basket',lines:[],suppliers:[],merchandise_rub:null,delivery_rub:null,total_rub:null};
}
