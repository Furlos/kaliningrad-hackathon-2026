import catalogData from '../data/catalog.json';
import exampleData from '../data/examples.json';
import answerData from '../data/example_answers.json';
import type {
  ApiConfig, AssistantRequest, AssistantResponse, BatchResponse, BasketNeed, BasketQuote, CatalogFilters,
  CatalogOffer, CompareRequest, ComparisonOption, OfficialAnswer, OfficialRequest, SupplierInfo,
} from '../types/procurement';
import type { BasketApiResponse, HealthApiResponse, ProcurementApi, QuoteApiResponse } from './contracts';

const offers = catalogData as CatalogOffer[];
const examples = exampleData as OfficialRequest[];
const answers = answerData as OfficialAnswer[];
const answerById = new Map(answers.map((answer) => [answer.request_id, answer]));
const offerById = new Map(offers.map((offer) => [offer.offer_id, offer]));

export const officialSuppliers = [
  { supplier_id: 'S1', display_name: 'Поставщик S1 · демо', min_order_rub: 600, delivery_rub: 200, label: 'official_demo_tariff' as const },
  { supplier_id: 'S2', display_name: 'Поставщик S2 · демо', min_order_rub: 600, delivery_rub: 350, label: 'official_demo_tariff' as const },
  { supplier_id: 'S3', display_name: 'Поставщик S3 · демо', min_order_rub: 1000, delivery_rub: 0, label: 'official_demo_tariff' as const },
  { supplier_id: 'S4', display_name: 'Поставщик S4 · демо', min_order_rub: 1000, delivery_rub: 300, label: 'official_demo_tariff' as const },
  { supplier_id: 'S5', display_name: 'Поставщик S5 · демо', min_order_rub: 0, delivery_rub: 0, label: 'official_demo_tariff' as const },
];

const DEMO_CONTROL_TEXT = 'Нужно 12 л пастеризованного молока 3,2% и 45 куриных яиц С1.';
export const CONTROL_MILK = '12 л молока пастеризованного 3,2%';
export const CONTROL_EGGS = 'Яйцо куриное С1 45 шт';
const normalize = (text: string) => text.toLocaleLowerCase('ru').replace(/[ё]/g, 'е').replace(/[.,!?;:]/g, ' ').replace(/\s+/g, ' ').trim();
const abortError = () => new DOMException('Запрос отменён', 'AbortError');

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = window.setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { window.clearTimeout(timer); reject(abortError()); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function officialRequest(text: string): OfficialRequest | undefined {
  const key = normalize(text);
  return examples.find((request) => normalize(request.text) === key);
}

function makeOfficialQuote(answer: OfficialAnswer, mode: 'single' | 'basket'): AssistantResponse {
  if (answer.status === 'no_match' || !answer.offer_id || answer.packs === null || answer.quantity === null || answer.total_rub === null) {
    const reason = answer.request_id === 'D022' ? 'Не хватает остатка в предложениях каталога для полного количества.' : 'Точного допустимого предложения с достаточным остатком не найдено.';
    return { status: 'no_match', assistant_message: reason, reason, updated_needs: [] };
  }
  const offer = offerById.get(answer.offer_id);
  if (!offer) throw new Error(`В официальном каталоге отсутствует ${answer.offer_id}`);
  const need = { need_id: answer.request_id, product: offer.name, quantity: answer.quantity, unit: answer.unit,
    category: offer.category, allowed_offer_ids: [offer.offer_id], original_text: examples.find((request) => request.request_id === answer.request_id)?.text };
  const quote = { mode, lines: [{ need, offer, packs: answer.packs, fulfilled_quantity: answer.quantity,
    surplus_quantity: 0, goods_total_rub: answer.total_rub, match_status: answer.status }],
    suppliers: [{ supplier_id: offer.supplier_id, goods_total_rub: answer.total_rub, min_order_rub: 0,
      delivery_rub: 0, min_order_met: true, shortfall_rub: 0 }],
    goods_total_rub: answer.total_rub, delivery_total_rub: 0, total_rub: answer.total_rub,
    explanation: answer.status === 'analog' ? 'Разрешённая замена указана в официальном примере.' : `Подготовленный официальный пример ${answer.request_id}.`,
    source: 'mock' as const, official_result: answer };
  return { status: 'ready', quote, updated_needs: [need], assistant_message: `${answer.request_id}: ${offer.offer_id}, ${answer.packs} уп., ${answer.total_rub} ₽.` };
}

export function makeControlQuote(mode: 'basket' | 'single', eggQuantity = 45): AssistantResponse {
  const milk = offerById.get('P011')!; const eggs = offerById.get('P043')!;
  const lines = [
    { need: { need_id: 'milk', product: milk.name, quantity: 12, unit: 'l' as const, category: milk.category, allowed_offer_ids: ['P011'], original_text: CONTROL_MILK }, requested_quantity: 12, requested_unit: 'l' as const, offer: milk, packs: 12, fulfilled_quantity: 12, surplus_quantity: 0, goods_total_rub: 1140, match_status: 'exact' as const },
    { need: { need_id: 'eggs', product: eggs.name, quantity: eggQuantity, unit: 'pcs' as const, category: eggs.category, allowed_offer_ids: ['P043'], original_text: CONTROL_EGGS }, requested_quantity: eggQuantity, requested_unit: 'pcs' as const, offer: eggs, packs: 1, fulfilled_quantity: 90, surplus_quantity: Math.max(0, 90 - eggQuantity), goods_total_rub: 840, match_status: 'exact' as const },
  ];
  const quote = { mode, lines, suppliers: [{ supplier_id: 'S3', goods_total_rub: 1980, min_order_rub: 1000,
    delivery_rub: 0, min_order_met: true, shortfall_rub: 0 }], goods_total_rub: 1980,
    delivery_total_rub: 0, total_rub: 1980, explanation: 'Подготовленный контрольный пример: общий заказ S3 выполняет минимальную сумму; доставка 0 ₽.', source: 'mock' as const };
  return { status: 'ready', quote, updated_needs: lines.map((line) => line.need),
    assistant_message: eggQuantity === 90 ? 'Количество яиц изменено на 90; требование по молоку сохранено.' : 'Обе позиции входят в контрольную корзину поставщика S3.' };
}

function toBasketApi(response: AssistantResponse): BasketApiResponse {
  if (response.status !== 'ready') throw new Error(response.assistant_message);
  const quote = response.quote;
  return { status: 'optimal', lines: quote.lines.map((line) => ({ need_id: line.need.need_id,
    offer_id: line.offer.offer_id, supplier_id: line.offer.supplier_id, packs: line.packs,
    quantity: line.fulfilled_quantity, unit: line.offer.base_unit, surplus: line.surplus_quantity,
    merchandise_rub: line.goods_total_rub, status: line.match_status ?? 'exact', substitutions: line.substitutions ?? [],
    explanation: line.explanation ?? 'Подготовленный ответ.' })),
    suppliers: quote.suppliers.map((supplier) => ({ supplier_id: supplier.supplier_id,
      merchandise_rub: supplier.goods_total_rub, delivery_rub: supplier.delivery_rub,
      total_rub: supplier.goods_total_rub + supplier.delivery_rub })),
    merchandise_rub: quote.goods_total_rub, delivery_rub: quote.delivery_total_rub, total_rub: quote.total_rub };
}

export class MockProcurementApi implements ProcurementApi {
  readonly config: ApiConfig = { mode: 'mock', baseUrl: '' };
  async health(signal?: AbortSignal): Promise<HealthApiResponse> { await delay(120, signal); return { status: 'ok', provider: 'mock', mode: 'demo' }; }

  async catalog(filters: CatalogFilters = {}, signal?: AbortSignal): Promise<CatalogOffer[]> {
    await delay(100, signal);
    const search = normalize(filters.search ?? '');
    const result = offers.filter((offer) => {
      const bySearch = !search || normalize(`${offer.offer_id} ${offer.name} ${offer.category} ${offer.supplier_id}`).includes(search);
      return bySearch && (!filters.category || offer.category === filters.category)
        && (!filters.supplier_id || offer.supplier_id === filters.supplier_id)
        && (filters.min_price_rub === undefined || offer.pack_price_rub >= filters.min_price_rub)
        && (filters.max_price_rub === undefined || offer.pack_price_rub <= filters.max_price_rub)
        && (!filters.in_stock_only || offer.stock_packs > 0);
    });
    switch (filters.sort) {
      case 'price_asc': result.sort((a,b) => a.pack_price_rub - b.pack_price_rub || a.offer_id.localeCompare(b.offer_id)); break;
      case 'price_desc': result.sort((a,b) => b.pack_price_rub - a.pack_price_rub || a.offer_id.localeCompare(b.offer_id)); break;
      case 'stock_desc': result.sort((a,b) => b.stock_packs - a.stock_packs || a.offer_id.localeCompare(b.offer_id)); break;
      default: result.sort((a,b) => a.name.localeCompare(b.name, 'ru'));
    }
    return result;
  }

  async suppliers(signal?: AbortSignal): Promise<SupplierInfo[]> {
    await delay(100, signal);
    return officialSuppliers.map((tariff) => ({ ...tariff,
      offer_count: offers.filter((offer) => offer.supplier_id === tariff.supplier_id).length,
      in_stock_count: offers.filter((offer) => offer.supplier_id === tariff.supplier_id && offer.stock_packs > 0).length }));
  }

  async quote(request: OfficialRequest, signal?: AbortSignal): Promise<QuoteApiResponse> {
    await delay(550, signal);
    if (/проверить ошибку api/i.test(request.text)) throw new Error('Демонстрационная ошибка API: запрос для проверки повтора.');
    const example = officialRequest(request.text);
    if (!example) throw new Error('Для этого текста нет подготовленного single-item ответа в mock API.');
    const answer = answerById.get(example.request_id)!;
    return { ...answer, request_id: request.request_id,
      explanation: answer.status === 'no_match' ? 'Подготовленный официальный no_match.' : `Подготовленный официальный пример ${example.request_id}.`, provider: 'mock-fixture' };
  }

  async chat(request: AssistantRequest, signal?: AbortSignal): Promise<AssistantResponse> {
    await delay(650, signal);
    const text = normalize(request.message);
    if (text === 'проверить ошибку api') throw new Error('Демонстрационная ошибка API: запрос для проверки повтора.');
    if (request.mode === 'basket' && text === normalize(DEMO_CONTROL_TEXT)) return makeControlQuote('basket');
    if (request.mode === 'basket' && /^(а если )?нужно 90 яиц$/.test(text) && request.current_quote?.source === 'mock') return makeControlQuote('basket', 90);
    const example = officialRequest(request.message);
    if (example) return makeOfficialQuote(answerById.get(example.request_id)!, request.mode);
    if (text === 'молоко') return { status: 'clarification', updated_needs: request.current_needs,
      assistant_message: 'Уточните объём, жирность и способ обработки. Например: «12 л пастеризованного молока 3,2%».' };
    if (text === 'масло') return { status: 'clarification', updated_needs: request.current_needs,
      assistant_message: 'Уточните вид, жирность и количество. Например: «Масло сливочное 82,5%, 750 г».' };
    if (text === 'яйца' || text === 'яйцо') return { status: 'clarification', updated_needs: request.current_needs,
      assistant_message: 'Укажите категорию и количество. Например: «Яйцо куриное С1, 45 штук».' };
    return { status: 'unsupported', updated_needs: request.current_needs,
      assistant_message: 'Для этого текста нет подготовленного ответа в демо API. Результат не рассчитан; переключитесь на backend API или используйте один из 24 официальных примеров.' };
  }

  async compare(request: CompareRequest, signal?: AbortSignal): Promise<ComparisonOption[]> {
    await delay(180, signal);
    const example = officialRequest(request.text);
    const need = /яйц/i.test(request.text) || example?.request_id === 'D007' || example?.request_id === 'D024' ? 'eggs' : 'milk';
    const ids = need === 'eggs' ? ['P043', 'P042', 'P041'] : ['P011', 'P012'];
    return ids.slice(0, Math.min(3, request.limit ?? 3)).map((id, index) => {
      const offer = offerById.get(id)!;
      const packs = need === 'eggs' ? (id === 'P043' ? 1 : id === 'P042' ? 2 : 5) : (id === 'P012' ? 2 : 12);
      const goods = packs * offer.pack_price_rub;
      const delivery = id === 'P012' ? 300 : id === 'P042' ? 350 : id === 'P041' ? 200 : 0;
      const minOrder = officialSuppliers.find((supplier) => supplier.supplier_id === offer.supplier_id)!.min_order_rub;
      const allowed = goods >= minOrder || id === 'P011' || id === 'P043';
      return { offer, packs, goods_total_rub: goods, delivery_total_rub: delivery, total_rub: goods + delivery,
        allowed, recommended: index === 0, explanation: allowed ? 'Подготовленный вариант из официального каталога.' : `Не проходит минимальную сумму ${minOrder} ₽ в заказе этого поставщика.` };
    });
  }

  async optimizeBasket(requests: OfficialRequest[], signal?: AbortSignal): Promise<BasketApiResponse> {
    await delay(480, signal);
    const milk = requests.some((request) => normalize(request.text) === normalize(CONTROL_MILK));
    const eggs = requests.some((request) => normalize(request.text) === normalize(CONTROL_EGGS));
    if (milk && eggs && requests.length === 2) return toBasketApi(makeControlQuote('basket'));
    throw new Error('Mock API не рассчитывает непредусмотренные комбинации. Переключитесь на backend API для точной оптимизации.');
  }

  async basketQuote(response: Extract<BasketApiResponse, { status: 'optimal' }>, requests: OfficialRequest[]): Promise<BasketQuote> {
    const requestById = new Map(requests.map((request) => [request.request_id, request]));
    const ids = response.lines.map((line) => line.need_id);
    if (ids.length !== requestById.size || new Set(ids).size !== ids.length || ids.some((id) => !requestById.has(id))) {
      throw new Error('Mock API вернул неполное покрытие корзины.');
    }
    const lines = response.lines.map((item) => {
      const offer = offerById.get(item.offer_id);
      if (!offer || item.quantity !== item.packs * offer.pack_quantity) throw new Error(`Несогласованное предложение ${item.offer_id} в demo API.`);
      const request = requestById.get(item.need_id)!;
      const need: BasketNeed = { need_id: item.need_id, product: offer.name, quantity: item.quantity - item.surplus,
        unit: item.unit, category: offer.category, allowed_offer_ids: [offer.offer_id], original_text: request.text };
      return { need, requested_quantity: need.quantity, requested_unit: need.unit, offer, packs: item.packs,
        fulfilled_quantity: item.quantity, surplus_quantity: item.surplus, goods_total_rub: item.merchandise_rub,
        match_status: item.status, substitutions: item.substitutions, explanation: item.explanation };
    });
    return { mode: 'basket', lines, suppliers: response.suppliers.map((supplier) => {
      const tariff = officialSuppliers.find((item) => item.supplier_id === supplier.supplier_id);
      if (!tariff) throw new Error(`Не найден тариф demo-поставщика ${supplier.supplier_id}.`);
      return { supplier_id: supplier.supplier_id, goods_total_rub: supplier.merchandise_rub, min_order_rub: tariff.min_order_rub,
        delivery_rub: supplier.delivery_rub, min_order_met: supplier.merchandise_rub >= tariff.min_order_rub,
        shortfall_rub: Math.max(0, tariff.min_order_rub - supplier.merchandise_rub) };
    }), goods_total_rub: response.merchandise_rub, delivery_total_rub: response.delivery_rub,
      total_rub: response.total_rub, explanation: 'Подготовленный контрольный результат mock API.', source: 'mock' };
  }

  async recalculate(request: OfficialRequest & { quantity: number; unit?: CatalogOffer['base_unit'] }, signal?: AbortSignal): Promise<QuoteApiResponse> {
    await delay(350, signal);
    if (/молоко пастеризованное 3[,.]2/i.test(request.text) && request.quantity === 12 && (request.unit === 'l' || request.unit === undefined)) {
      return { request_id: request.request_id, status: 'exact', offer_id: 'P011', packs: 12, quantity: 12, unit: 'l', total_rub: 1140, explanation: 'Подготовленный ответ для 12 л молока.', provider: 'mock-fixture' };
    }
    const example = officialRequest(request.text);
    if (example && answerById.get(example.request_id)?.quantity === request.quantity) return this.quote(request, signal);
    throw new Error('Для изменённого количества нет заранее подготовленного mock-ответа.');
  }

  async batch(requests: OfficialRequest[], signal?: AbortSignal): Promise<BatchResponse> {
    await delay(400, signal);
    const answers: OfficialAnswer[] = []; const unsupported_ids: string[] = [];
    for (const request of requests) {
      const example = examples.find((item) => item.request_id === request.request_id && normalize(item.text) === normalize(request.text));
      const answer = example && answerById.get(request.request_id);
      if (answer) answers.push(answer); else unsupported_ids.push(request.request_id);
    }
    return { answers, unsupported_ids, source: 'mock' };
  }
}

export const mockCatalog = offers;
export const mockExamples = examples;
