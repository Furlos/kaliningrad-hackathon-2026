export function requiredPacks(quantityMicros, packMicros) {
  if (quantityMicros <= 0n) throw new Error('Requested quantity must be positive');
  if (packMicros <= 0n) throw new Error('Pack quantity must be positive');
  return (quantityMicros + packMicros - 1n) / packMicros;
}

export function calculateOffer(request, offer) {
  const packs = requiredPacks(request.quantityMicros, offer.pack_quantity_micros);
  if (packs > BigInt(offer.stock_packs)) return null;
  const actualMicros = packs * offer.pack_quantity_micros;
  const totalRub = Number(packs) * offer.pack_price_rub;
  if (!Number.isSafeInteger(totalRub)) throw new Error(`Total price exceeds safe integer range for ${offer.offer_id}`);
  return {
    packs: Number(packs),
    quantityMicros: actualMicros,
    excessMicros: actualMicros - request.quantityMicros,
    totalRub,
  };
}
