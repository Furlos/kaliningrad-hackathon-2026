import type {
  ApiConfig, AssistantRequest, AssistantResponse, BatchResponse, BasketLine, BasketNeed, BasketQuote, CatalogFilters,
  CatalogOffer, CompareRequest, ComparisonOption, OfficialAnswer, OfficialRequest, SupplierInfo,
} from '../types/procurement';
import type { BasketApiResponse, BasketRequest, CompareApiResponse, HealthApiResponse, ProcurementApi, QuoteApiResponse } from './contracts';

export class HttpApiError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string, readonly retryAfter?: number) { super(message); this.name = 'HttpApiError'; }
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
    if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
      const apiUrl = new URL(`${this.config.baseUrl}${path}`, window.location.href);
      if (apiUrl.protocol !== 'https:') throw new HttpApiError('Страница открыта по HTTPS, а API задан по HTTP. Укажите HTTPS URL backend в настройках или VITE_API_BASE_URL.');
    }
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
    if (!response.ok) throw new HttpApiError(data?.message ?? `Backend вернул HTTP ${response.status}.`, response.status, data?.error, Number(response.headers.get('retry-after')) || undefined);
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
    const suppliers = await this.suppliers(signal);
    const tariffById = new Map(suppliers.map((supplier) => [supplier.supplier_id, supplier]));
    const byId = new Map(catalog.map((offer) => [offer.offer_id, offer]));
    return response.offers.slice(0, Math.min(3, request.limit ?? 3)).map((item) => {
      const offer = byId.get(item.offer_id);
      if (!offer) throw new HttpApiError(`Сравнение вернуло offer_id ${item.offer_id}, которого нет в /catalog.`);
      const tariff = tariffById.get(item.supplier_id);
      return { offer, packs: item.packs, goods_total_rub: item.total_rub, delivery_total_rub: tariff?.delivery_rub ?? 0,
        total_rub: item.total_rub + (tariff?.delivery_rub ?? 0), min_order_rub: tariff?.min_order_rub,
        allowed: true, explanation: item.substitutions.length ? item.substitutions.join('; ') : item.status === 'exact' ? 'Точное совпадение.' : 'Разрешённый аналог.' };
    });
  }

  async optimizeBasket(requests: BasketRequest[], signal?: AbortSignal): Promise<BasketApiResponse> {
    return this.request<BasketApiResponse>('/basket/optimize', { method: 'POST', body: JSON.stringify({ requests }) }, signal);
  }

  async recalculate(request: OfficialRequest & { quantity: number; unit?: CatalogOffer['base_unit'] }, signal?: AbortSignal): Promise<QuoteApiResponse> {
    return this.request<QuoteApiResponse>('/dialog/recalculate', { method: 'POST', body: JSON.stringify(request) }, signal);
  }

  async batch(requests: OfficialRequest[], signal?: AbortSignal, progress?: (done: number, total: number) => void, mode: 'rules' | 'ai' = requests.length > 24 ? 'rules' : 'ai'): Promise<BatchResponse> {
    if (!requests.length || requests.length > 12000) throw new HttpApiError('Импорт должен содержать от 1 до 12 000 строк.');
    const ids = new Set(requests.map(r => r.request_id));
    if (ids.size !== requests.length) throw new HttpApiError('В таблице повторяются ID заявок.');
    if (requests.some(r => !r.request_id.trim() || r.request_id.length > 128 || !r.text.trim() || r.text.length > 2000)) throw new HttpApiError('Проверьте ID и текст: максимум 128 и 2000 символов соответственно.');
    if (mode === 'ai') {
      if (requests.length > 24) throw new HttpApiError('Режим с ИИ поддерживает до 24 строк. Выберите массовый расчёт.');
      const answers: OfficialAnswer[]=[],errors:Array<{request_id:string;message:string}>=[],provenance:Array<{request_id:string;source:string}>=[];
      try{
        for(let i=0;i<requests.length;i+=4){
          const rows=requests.slice(i,i+4), expected=new Set(rows.map(r=>r.request_id));
          const result=await this.request<{answers:OfficialAnswer[];errors:Array<{request_id:string;message:string}>;provenance:Array<{request_id:string;source:string}>;provider:string}>('/batch/semantic',{method:'POST',body:JSON.stringify(rows)},signal);
          if(result.provider!=='semantic'||!Array.isArray(result.answers)||!Array.isArray(result.errors)||!Array.isArray(result.provenance))throw new HttpApiError('Некорректный ответ семантического API.');
          const covered=[...result.answers,...result.errors].map(r=>r.request_id);
          if(covered.length!==rows.length||new Set(covered).size!==covered.length||covered.some(id=>!expected.has(id))||result.provenance.length!==rows.length||new Set(result.provenance.map(p=>p.request_id)).size!==rows.length||result.provenance.some(p=>!expected.has(p.request_id)))throw new HttpApiError('API вернул неполное покрытие заявок.');
          answers.push(...result.answers);errors.push(...result.errors);provenance.push(...result.provenance);progress?.(Math.min(i+4,requests.length),requests.length);
        }
        return {answers,unsupported_ids:errors.map(e=>e.request_id),errors,source:'api',provider:'semantic',provenance};
      }catch(error){
        if(error instanceof HttpApiError&&error.status===429)throw new HttpApiError('Лимит режима ИИ. Используйте массовый расчёт или повторите после сброса квоты.',429,error.code,error.retryAfter);
        throw error;
      }
    }
    const chunks: OfficialRequest[][] = [];
    let chunk: OfficialRequest[] = [], bytes = 2;
    const encoder = new TextEncoder();
    for (const row of requests) {
      const size = encoder.encode(JSON.stringify(row)).length + 1;
      if (chunk.length >= 500 || bytes + size > 512 * 1024) { chunks.push(chunk); chunk = []; bytes = 2; }
      chunk.push(row); bytes += size;
    }
    if (chunk.length) chunks.push(chunk);
    const answers: OfficialAnswer[] = [], errors: Array<{request_id:string;message:string}> = [];
    let done = 0;
    for (const rows of chunks) {
      const send = () => this.request<{answers:OfficialAnswer[];errors:Array<{request_id:string;message:string}>;provider:string}>('/batch/bulk', { method:'POST', body:JSON.stringify(rows) }, signal);
      let result: Awaited<ReturnType<typeof send>>;
      try { result = await send(); }
      catch (error) {
        // Read-only deterministic calculation: retry a rate-limited chunk once.
        if (!(error instanceof HttpApiError) || error.status !== 429 || !error.retryAfter || error.retryAfter > 60) throw error;
        await new Promise<void>((resolve,reject) => {
          if (signal?.aborted) { reject(new DOMException('Запрос отменён','AbortError')); return; }
          const cancel = () => { clearTimeout(timer); reject(new DOMException('Запрос отменён','AbortError')); };
          const timer = setTimeout(() => { signal?.removeEventListener('abort',cancel); resolve(); }, (error.retryAfter! + 1) * 1000);
          signal?.addEventListener('abort',cancel,{once:true});
        });
        result = await send();
      }
      if (!Array.isArray(result.answers) || !Array.isArray(result.errors) || result.provider !== 'rules') throw new HttpApiError('Некорректный ответ массового API.');
      const covered = [...result.answers, ...result.errors].map(r=>r.request_id);
      const expected = new Set(rows.map(r=>r.request_id));
      if (covered.length !== rows.length || new Set(covered).size !== covered.length || covered.some(id=>!expected.has(id))) throw new HttpApiError('Массовый API вернул неполное или повторное покрытие строк.');
      answers.push(...result.answers); errors.push(...result.errors);
      done += rows.length; progress?.(done, requests.length);
    }
    return {answers, unsupported_ids:errors.map(e=>e.request_id), errors, source:'api', provider:'rules'};
  }

  async chat(request: AssistantRequest, signal?: AbortSignal): Promise<AssistantResponse> {
    const response = await this.request<{
      status: 'updated' | 'clarification_required' | 'no_feasible_basket';
      assistant_message: string;
      context: NonNullable<AssistantRequest['context']>;
      basket: BasketApiResponse | null;
      calculation_mode?: 'single' | 'basket' | 'empty';
      single_quote?: QuoteApiResponse;
      provider?: string;
    }>('/conversation/turn', { method: 'POST', body: JSON.stringify({ message: request.message, context: request.context, mode: request.mode === 'basket' ? 'basket' : 'auto' }) }, signal);
    const updated_needs: BasketNeed[] = response.context.items.map((item) => {
      const source = request.current_needs.find((need) => need.need_id === item.request_id);
      return source ? { ...source, original_text: item.text, quantity: item.quantity ?? source.quantity, unit: item.unit ?? source.unit }
        : { need_id: item.request_id, product: item.text, quantity: item.quantity ?? 1, unit: item.unit ?? 'pcs', original_text: item.text };
    });
    if (response.status === 'clarification_required') return { status: 'clarification', assistant_message: response.assistant_message, updated_needs, context: response.context, provider: response.provider };
    if (response.calculation_mode === 'empty') return { status: 'updated', assistant_message: response.assistant_message, updated_needs, context: response.context, provider: response.provider };
    if (response.calculation_mode === 'single' && response.single_quote && response.context.items.length === 1) {
      const item = response.context.items[0];
      const single = await this.singleResponse(response.single_quote, item.text, signal);
      if (single.status === 'ready') return { ...single, assistant_message: response.assistant_message, context: response.context };
      const retained = updated_needs.map(need => ({ ...need,
        quantity: response.single_quote!.requested_quantity ?? need.quantity,
        unit: response.single_quote!.requested_unit ?? need.unit }));
      return { ...single, updated_needs: retained, context: response.context };
    }
    // Backward compatibility with a previously deployed backend.
    if (!response.calculation_mode && request.mode === 'single' && response.context.items.length === 1) {
      const item = response.context.items[0];
      const quote = item.quantity !== undefined
        ? await this.recalculate({ request_id: item.request_id, text: item.text, quantity: item.quantity, unit: item.unit }, signal)
        : await this.quote({ request_id: item.request_id, text: item.text }, signal);
      const single = await this.singleResponse(quote, item.text, signal);
      return single.status === 'ready'
        ? { ...single, assistant_message: response.status === 'no_feasible_basket' ? `${single.assistant_message} (одиночный расчёт без корзинного MOQ)` : single.assistant_message, updated_needs: single.updated_needs, context: response.context }
        : { ...single, updated_needs, context: response.context };
    }
    if (response.status === 'no_feasible_basket' || !response.basket || response.basket.status !== 'optimal') {
      return { status: 'no_match', assistant_message: response.assistant_message, reason: response.basket?.status === 'no_feasible_basket' ? response.basket.reason : undefined, updated_needs, context: response.context, provider: response.basket?.provider ?? response.provider };
    }
    const requests: BasketRequest[] = response.context.items.map((item) => ({ request_id: item.request_id, text: item.text, quantity: item.quantity, unit: item.unit }));
    const normalized = await this.basketQuote(response.basket, requests, signal);
    const quote: BasketQuote = { ...normalized, mode: 'basket' };
    const needs = quote.lines.map((line) => line.need);
    return { status: 'ready', assistant_message: response.assistant_message, quote, updated_needs: needs, context: response.context, provider: response.basket.provider };
  }

  async basketQuote(response: Extract<BasketApiResponse, { status: 'optimal' }>, requests: BasketRequest[], signal?: AbortSignal) {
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
      const requestedQuantity = sourceRequest?.quantity ?? item.quantity - item.surplus;
      const requestedUnit = sourceRequest?.unit ?? item.unit;
      const need: BasketNeed = { need_id: item.need_id, product: offer.name, quantity: requestedQuantity,
        unit: requestedUnit, category: offer.category, allowed_offer_ids: [offer.offer_id], original_text: sourceRequest?.text };
      return { need, requested_quantity: requestedQuantity, requested_unit: requestedUnit, offer, packs: item.packs, fulfilled_quantity: item.fulfilled_quantity ?? item.quantity, surplus_quantity: item.surplus,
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
      total_rub: response.total_rub, explanation: 'Расчёт получен от backend API.', source: 'api' as const, provider: response.provider };
  }

  async singleResponse(response: QuoteApiResponse, originalText: string, signal?: AbortSignal): Promise<AssistantResponse> {
    if (response.status === 'no_match' || !response.offer_id || response.packs === null || response.quantity === null || response.total_rub === null) {
      return { status: 'no_match', reason: response.explanation, updated_needs: [],
        assistant_message: response.explanation ?? 'Backend не нашёл допустимого предложения.', provider: response.provider };
    }
    const catalog = this.catalogCache ?? await this.catalog({}, signal);
    const offer = catalog.find((item) => item.offer_id === response.offer_id);
    if (!offer) throw new HttpApiError(`Ответ /quote содержит неизвестный offer_id ${response.offer_id}.`);
    const requestedQuantity = response.requested_quantity ?? response.quantity;
    const requestedUnit = response.requested_unit ?? response.unit;
    const need: BasketNeed = { need_id: response.request_id, product: offer.name, quantity: requestedQuantity,
      unit: requestedUnit, category: offer.category, allowed_offer_ids: [offer.offer_id], original_text: originalText };
    const quote = { mode: 'single' as const, lines: [{ need, requested_quantity: requestedQuantity, requested_unit: requestedUnit, offer, packs: response.packs,
      fulfilled_quantity: response.fulfilled_quantity ?? response.quantity, surplus_quantity: response.surplus ?? Math.max(0, response.quantity - requestedQuantity), goods_total_rub: response.total_rub,
      match_status: response.status, explanation: response.explanation }], suppliers: [{ supplier_id: offer.supplier_id,
        goods_total_rub: response.total_rub, min_order_rub: 0, delivery_rub: 0, min_order_met: true, shortfall_rub: 0 }],
      goods_total_rub: response.total_rub, delivery_total_rub: 0, total_rub: response.total_rub,
      explanation: response.explanation ?? 'Подбор выполнен backend API.', source: 'api' as const, provider: response.provider,
      official_result: { request_id: response.request_id, status: response.status, offer_id: response.offer_id,
        packs: response.packs, quantity: response.quantity, unit: response.unit, total_rub: response.total_rub } };
    return { status: 'ready', quote, updated_needs: [need], provider: response.provider, assistant_message: response.explanation ?? `Выбрано ${offer.offer_id}, ${response.total_rub} ₽.` };
  }
}
