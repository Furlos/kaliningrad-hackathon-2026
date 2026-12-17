import type {
  ApiConfig, AssistantRequest, AssistantResponse, BatchResponse, BasketNeed, BasketQuote, CatalogFilters,
  CatalogOffer, CompareRequest, ComparisonOption, OfficialAnswer, OfficialRequest, ProcurementMode,
  SupplierInfo,
} from '../types/procurement';

export type QuoteApiResponse = {
  request_id: string;
  status: 'exact' | 'analog' | 'no_match';
  offer_id: string | null;
  packs: number | null;
  quantity: number | null;
  unit: 'kg' | 'g' | 'l' | 'ml' | 'pcs';
  requested_quantity?: number | null;
  requested_unit?: 'kg' | 'g' | 'l' | 'ml' | 'pcs' | null;
  fulfilled_quantity?: number | null;
  surplus?: number | null;
  total_rub: number | null;
  explanation?: string;
  provider?: string;
};

export type CompareApiResponse = {
  request_id: string;
  status: 'ok' | 'no_match';
  offers: Array<{
    offer_id: string;
    supplier_id: string;
    name: string;
    status: 'exact' | 'analog';
    packs: number;
    quantity: number;
    unit: CatalogOffer['base_unit'];
    surplus: number;
    pack_price_rub: number;
    total_rub: number;
    stock_packs: number;
    substitutions: string[];
  }>;
};

export type BasketApiResponse = (
  | {
      status: 'optimal';
      lines: Array<{
        need_id: string; offer_id: string; supplier_id: string; packs: number; quantity: number; requested_quantity?: number; requested_unit?: CatalogOffer['base_unit']; fulfilled_quantity?: number;
        unit: CatalogOffer['base_unit']; surplus: number; merchandise_rub: number;
        status: 'exact' | 'analog'; substitutions: string[]; explanation: string;
      }>;
      suppliers: Array<{ supplier_id: string; merchandise_rub: number; delivery_rub: number; total_rub: number }>;
      merchandise_rub: number; delivery_rub: number; total_rub: number;
    }
  | {
      status: 'no_feasible_basket'; lines: []; suppliers: []; merchandise_rub: null; delivery_rub: null;
      total_rub: null; uncovered_need_ids: string[]; reason: string;
    }
) & { provider?: string };

export type BasketRequest = OfficialRequest & { quantity?: number; unit?: CatalogOffer['base_unit'] };

export type HealthApiResponse = { status?: string; provider?: string; ai_provider?: string; mode?: string; ai?: { mode: string; configured: number; routes: Array<{ name: string; model: string; inventory?: string }> } };

export interface ProcurementApi {
  readonly config: ApiConfig;
  health(signal?: AbortSignal): Promise<HealthApiResponse>;
  catalog(filters?: CatalogFilters, signal?: AbortSignal): Promise<CatalogOffer[]>;
  suppliers(signal?: AbortSignal): Promise<SupplierInfo[]>;
  chat(request: AssistantRequest, signal?: AbortSignal): Promise<AssistantResponse>;
  quote(request: OfficialRequest, signal?: AbortSignal): Promise<QuoteApiResponse>;
  compare(request: CompareRequest, signal?: AbortSignal): Promise<ComparisonOption[]>;
  optimizeBasket(requests: BasketRequest[], signal?: AbortSignal): Promise<BasketApiResponse>;
  basketQuote(response: Extract<BasketApiResponse, { status: 'optimal' }>, requests: BasketRequest[], signal?: AbortSignal): Promise<BasketQuote>;
  recalculate(request: OfficialRequest & { quantity: number; unit?: CatalogOffer['base_unit'] }, signal?: AbortSignal): Promise<QuoteApiResponse>;
  batch(requests: OfficialRequest[], signal?: AbortSignal, progress?: (done: number, total: number) => void, mode?: 'rules' | 'ai'): Promise<BatchResponse>;
}

export type ApiFactory = (config: ApiConfig) => ProcurementApi;

export type { AssistantRequest, AssistantResponse, BatchResponse, BasketNeed, CatalogFilters, CatalogOffer,
  ComparisonOption, OfficialAnswer, OfficialRequest, ProcurementMode, SupplierInfo };
