import { fromMicros } from './catalog.mjs';

export function makeResult(requestId, request, choice) {
  if (!choice.selected) {
    const reasonText = {
      unknown_category: 'Не удалось однозначно определить категорию товара.',
      insufficient_stock: 'Точные предложения есть, но доступного остатка недостаточно.',
      unknown_characteristic: 'В каталоге нет проверяемых данных для указанной характеристики.',
      no_compatible_offer: 'Нет совместимого предложения с достаточным остатком и допустимой заменой.',
    }[choice.reason] ?? 'Подходящее предложение не найдено.';
    return {
      request_id: requestId,
      status: 'no_match',
      offer_id: null,
      packs: null,
      quantity: null,
      unit: request.unit,
      total_rub: null,
      explanation: reasonText,
    };
  }
  const { offer, compatibility, calculation } = choice.selected;
  const excess = fromMicros(calculation.excessMicros);
  const status = compatibility.level;
  const substitutionText = compatibility.mismatches.length
    ? ` Аналог выбран в разрешённой категории замен: ${compatibility.mismatches.map((m) => `${m.from} → ${m.to}`).join(', ')}.`
    : '';
  return {
    request_id: requestId,
    status,
    offer_id: offer.offer_id,
    packs: calculation.packs,
    quantity: fromMicros(calculation.quantityMicros),
    unit: offer.base_unit,
    total_rub: calculation.totalRub,
    explanation: `${offer.name} от ${offer.supplier_id}: ${calculation.packs} неделимых упаковок, остаток ${offer.stock_packs}. Излишек ${excess} ${offer.base_unit}; стоимость рассчитана за все упаковки.${substitutionText}`,
  };
}
