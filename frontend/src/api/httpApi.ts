import type {
  ApiConfig, AssistantRequest, AssistantResponse, BatchResponse, BasketLine, BasketNeed, CatalogFilters,
  CatalogOffer, CompareRequest, ComparisonOption, OfficialAnswer, OfficialRequest, SupplierInfo,
} from '../types/procurement';
import type { BasketApiResponse, CompareApiResponse, HealthApiResponse, ProcurementApi, QuoteApiResponse } from './contracts';

export class HttpApiError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string) { super(message); this.name = 'HttpApiError'; }
}

function makeSearchParams(filters: CatalogFilters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '' && value !== false) params.set(key, String(value));
  return params.toString();
}

export class HttpProcurementApi implements ProcurementApi {
  readonly config: ApiConfig;
  private catalogCache: CatalogOffer[] | undefined;

  constructor(config: ApiConfig) {
    this.config = { ...config, baseUrl: config.baseUrl.replace(/\/+$/, '') };
  }

  private async request<T>(path: string, options: RequestInit = {}, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) throw new DOMException('Запрос отменён', 'AbortError');
    let response: Response;
    try {
      response = await fetch(`${this.config.baseUrl}${path}`, {
        ...options,
        signal,
        headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
      });
    } catch (error) {
      if (signal?.aborted) throw new DOMException('Запрос отменён', 'AbortError');
      throw new HttpApiError(error instanceof Error ? `Не удалось связаться с backend: ${error.message}` : 'Не удалось связаться с backend.');
    }
    const data = await response.json().catch(() => null) as { error?: string; message?: string } | null;
    if (!response.ok) throw new HttpApiError(data?.message ?? `Backend вернул HTTP ${response.status}.`, response.status, data?.error);
    if (data === null) throw new HttpApiError('Backend вернул пустой или некорректный JSON.', response.status);
    return data as T;
  }

  health(signal?: AbortSignal) { return this.request<HealthApiResponse>('/health', {}, signal); }

  async catalog(filters: CatalogFilters = {}, signal?: AbortSignal): Promise<CatalogOffer[]> {
    const query = makeSearchParams(filters);
    const response = await this.request<{ offers: CatalogOffer[] }>(`/catalog${query ? `?${query}` : ''}`, {}, signal);
    if (!Array.isArray(response.offers)) throw new HttpApiError('Ответ /catalog не содержит массив offers.');
    this.catalogCache = response.offers;
    return response.offers;
  }

  async suppliers(signal?: AbortSignal): Promise<SupplierInfo[]> {
    const response = await this.request<{ suppliers: Array<{ supplier_id: string; min_order_rub: number; delivery_rub: number; offer_count: number }> }>('/suppliers', {}, signal);
    if (!Array.isArray(response.suppliers)) throw new HttpApiError('Ответ /suppliers не содержит массив suppliers.');
    let currentOffers = this.catalogCache;
    if (!currentOffers) currentOffers = await this.catalog({}, signal);
    return response.suppliers.map((supplier) => ({
      ...supplier,
      display_name: supplier.supplier_id,
      label: 'official_demo_tariff',
      in_stock_count: currentOffers!.filter((offer) => offer.supplier_id === supplier.supplier_id && offer.stock_packs > 0).length,
    }));
  }

  async quote(request: OfficialRequest, signal?: AbortSignal): Promise<QuoteApiResponse> {
    return this.request<QuoteApiResponse>('/quote', { method: 'POST', body: JSON.stringify(request) }, signal);
  }

  async compare(request: CompareRequest, signal?: AbortSignal): Promise<ComparisonOption[]> {
    const response = await this.request<CompareApiResponse>('/compare', { method: 'POST', body: JSON.stringify({ request_id: request.request_id, text: request.text }) }, signal);
    if (response.status !== 'ok') return [];
    const catalog = this.catalogCache ?? await this.catalog({}, signal);
    const byId = new Map(catalog.map((offer) => [offer.offer_id, offer]));
    return response.offers.slice(0, Math.min(3, request.limit ?? 3)).map((item) => {
      const offer = byId.get(item.offer_id);
      if (!offer) throw new HttpApiError(`Сравнение вернуло offer_id ${item.offer_id}, которого нет в /catalog.`);
      return { offer, packs: item.packs, goods_total_rub: item.total_rub, delivery_total_rub: 0,
        total_rub: item.total_rub, allowed: true, explanation: item.substitutions.length ? item.substitutions.join('; ') : item.status === 'exact' ? 'Точное совпадение.' : 'Разрешённый аналог.' };
    });
  }

  async optimizeBasket(requests: OfficialRequest[], signal?: AbortSignal): Promise<BasketApiResponse> {
    return this.request<BasketApiResponse>('/basket/optimize', { method: 'POST', body: JSON.stringify({ requests }) }, signal);
  }

  async recalculate(request: OfficialRequest & { quantity: number; unit?: CatalogOffer['base_unit'] }, signal?: AbortSignal): Promise<QuoteApiResponse> {
    return this.request<QuoteApiResponse>('/dialog/recalculate', { method: 'POST', body: JSON.stringify(request) }, signal);
  }

  async batch(requests: OfficialRequest[], signal?: AbortSignal): Promise<BatchResponse> {
    const answers = await this.request<OfficialAnswer[]>('/batch', { method: 'POST', body: JSON.stringify(requests) }, signal);
    if (!Array.isArray(answers)) throw new HttpApiError('Ответ /batch должен быть массивом официальных результатов.');
    const returned = new Set(answers.map((answer) => answer.request_id));
    return { answers, unsupported_ids: requests.filter((request) => !returned.has(request.request_id)).map((request) => request.request_id), source: 'api' };
  }

  async chat(request: AssistantRequest, signal?: AbortSignal): Promise<AssistantResponse> {
    if (request.mode === 'single') {
      const response = await this.quote({ request_id: request.conversation_id, text: request.message }, signal);
      return this.singleResponse(response, request.message, signal);
    }
    return { status: 'unsupported', updated_needs: request.current_needs,
      assistant_message: 'В API v1 нет метода разбора свободного сообщения в отдельные потребности корзины. Чтобы не показать частичный заказ как полный, добавьте каждую позицию отдельной строкой и нажмите «Пересчитать через API». Для диалога с изменением количества используйте режим «Одна позиция».' };
  }

  async basketQuote(response: Extract<BasketApiResponse, { status: 'optimal' }>, requests: OfficialRequest[], signal?: AbortSignal) {
    const catalog = this.catalogCache ?? await this.catalog({}, signal);
    const tariffs = await this.suppliers(signal);
    const tariffById = new Map(tariffs.map((item) => [item.supplier_id, item]));
    const offerById = new Map(catalog.map((offer) => [offer.offer_id, offer]));
    const requestById = new Map(requests.map((request) => [request.request_id, request]));
    const returnedIds = response.lines.map((line) => line.need_id);
    if (returnedIds.length !== requestById.size || new Set(returnedIds).size !== returnedIds.length
      || returnedIds.some((id) => !requestById.has(id))) {
      throw new HttpApiError('API вернул неполное или повторяющееся покрытие потребностей. Частичный результат отклонён.');
    }
    const lines: BasketLine[] = response.lines.map((item) => {
      const offer = offerById.get(item.offer_id);
      if (!offer) throw new HttpApiError(`Корзина вернула offer_id ${item.offer_id}, которого нет в /catalog.`);
      const expectedQuantity = item.packs * offer.pack_quantity;
      if (Math.abs(expectedQuantity - item.quantity) > 1e-8) {
        throw new HttpApiError(`Несогласованный ответ /basket/optimize для ${item.offer_id}: ${item.packs} упаковок каталога дают ${expectedQuantity} ${offer.base_unit}, API вернул ${item.quantity}.`);
      }
      const sourceRequest = requestById.get(item.need_id);
      const need: BasketNeed = { need_id: item.need_id, product: offer.name, quantity: item.quantity - item.surplus,
        unit: item.unit, category: offer.category, allowed_offer_ids: [offer.offer_id], original_text: sourceRequest?.text };
      return { need, offer, packs: item.packs, fulfilled_quantity: item.quantity, surplus_quantity: item.surplus,
        goods_total_rub: item.merchandise_rub, match_status: item.status, substitutions: item.substitutions, explanation: item.explanation };
    });
    return { mode: 'basket' as const, lines,
      suppliers: response.suppliers.map((supplier) => {
        const min = tariffById.get(supplier.supplier_id)?.min_order_rub;
        if (min === undefined) throw new HttpApiError(`Не найден официальный тариф поставщика ${supplier.supplier_id}.`);
        return { supplier_id: supplier.supplier_id, goods_total_rub: supplier.merchandise_rub,
          min_order_rub: min, delivery_rub: supplier.delivery_rub, min_order_met: supplier.merchandise_rub >= min,
          shortfall_rub: Math.max(0, min - supplier.merchandise_rub) };
      }),
      goods_total_rub: response.merchandise_rub, delivery_total_rub: response.delivery_rub,
      total_rub: response.total_rub, explanation: 'Расчёт получен от backend API.', source: 'api' as const };
  }

  async singleResponse(response: QuoteApiResponse, originalText: string, signal?: AbortSignal): Promise<AssistantResponse> {
    if (response.status === 'no_match' || !response.offer_id || response.packs === null || response.quantity === null || response.total_rub === null) {
      return { status: 'no_match', reason: response.explanation, updated_needs: [],
        assistant_message: response.explanation ?? 'Backend не нашёл допустимого предложения.' };
    }
    const catalog = this.catalogCache ?? await this.catalog({}, signal);
    const offer = catalog.find((item) => item.offer_id === response.offer_id);
    if (!offer) throw new HttpApiError(`Ответ /quote содержит неизвестный offer_id ${response.offer_id}.`);
    const need: BasketNeed = { need_id: response.request_id, product: offer.name, quantity: response.quantity,
      unit: response.unit, category: offer.category, allowed_offer_ids: [offer.offer_id], original_text: originalText };
    const quote = { mode: 'single' as const, lines: [{ need, offer, packs: response.packs,
      fulfilled_quantity: response.quantity, surplus_quantity: 0, goods_total_rub: response.total_rub,
      match_status: response.status }], suppliers: [{ supplier_id: offer.supplier_id,
        goods_total_rub: response.total_rub, min_order_rub: 0, delivery_rub: 0, min_order_met: true, shortfall_rub: 0 }],
      goods_total_rub: response.total_rub, delivery_total_rub: 0, total_rub: response.total_rub,
      explanation: response.explanation ?? 'Подбор выполнен backend API.', source: 'api' as const,
      official_result: { request_id: response.request_id, status: response.status, offer_id: response.offer_id,
        packs: response.packs, quantity: response.quantity, unit: response.unit, total_rub: response.total_rub } };
    return { status: 'ready', quote, updated_needs: [need], assistant_message: response.explanation ?? `Выбрано ${offer.offer_id}, ${response.total_rub} ₽.` };
  }
}
