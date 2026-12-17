export type Unit = 'kg' | 'g' | 'l' | 'ml' | 'pcs';
export type ProcurementMode = 'single' | 'basket';

/** Official synthetic catalog row. Do not enrich with inferred attributes. */
export type CatalogOffer = {
  offer_id: string;
  supplier_id: string;
  category: string;
  name: string;
  base_unit: Unit;
  pack_quantity: number;
  pack_price_rub: number;
  stock_packs: number;
};

export type SupplierTariff = {
  supplier_id: string;
  display_name: string;
  min_order_rub: number;
  delivery_rub: number;
  label: 'official_demo_tariff';
};

/** Structured, normalized input. Semantic extraction belongs to the backend. */
export type BasketNeed = {
  need_id: string;
  product: string;
  quantity: number;
  unit: Unit;
  category?: string;
  required_attributes?: Record<string, string | number | boolean>;
  allowed_offer_ids?: string[];
  allow_substitutions?: boolean;
  original_text?: string;
};

export type BasketLine = {
  need: BasketNeed;
  requested_quantity?: number;
  requested_unit?: Unit;
  offer: CatalogOffer;
  packs: number;
  fulfilled_quantity: number;
  surplus_quantity: number;
  goods_total_rub: number;
  match_status?: 'exact' | 'analog';
  substitutions?: string[];
  explanation?: string;
};

export type SupplierBreakdown = {
  supplier_id: string;
  goods_total_rub: number;
  min_order_rub: number;
  delivery_rub: number;
  min_order_met: boolean;
  shortfall_rub: number;
};

export type BasketQuote = {
  mode: ProcurementMode;
  lines: BasketLine[];
  suppliers: SupplierBreakdown[];
  goods_total_rub: number;
  delivery_total_rub: number;
  total_rub: number;
  explanation: string;
  source: 'mock' | 'api';
  provider?: string;
  official_result?: OfficialAnswer;
};

export type ConversationItem = { request_id: string; text: string; quantity?: number; unit?: Unit };
export type ConversationSnapshot = { items: ConversationItem[]; pending_text: string };
export type ConversationContext = { items: ConversationItem[]; pending_text: string; history: Array<{ role: 'user' | 'assistant'; content: string }>; undo_stack?: ConversationSnapshot[] };

export type AssistantResponse = (
  | { status: 'ready'; assistant_message: string; quote: BasketQuote; updated_needs: BasketNeed[]; context?: ConversationContext }
  | { status: 'clarification'; assistant_message: string; updated_needs: BasketNeed[]; context?: ConversationContext }
  | { status: 'no_match'; assistant_message: string; reason?: string; updated_needs: BasketNeed[]; context?: ConversationContext }
  | { status: 'unsupported'; assistant_message: string; updated_needs: BasketNeed[]; context?: ConversationContext }
  | { status: 'updated'; assistant_message: string; updated_needs: BasketNeed[]; context?: ConversationContext }
) & { provider?: string };

export type AssistantRequest = {
  message: string;
  mode: ProcurementMode;
  conversation_id: string;
  current_needs: BasketNeed[];
  current_quote?: BasketQuote;
  context?: ConversationContext;
};

export type ComparisonOption = {
  offer: CatalogOffer;
  packs: number;
  goods_total_rub: number;
  delivery_total_rub: number;
  total_rub: number;
  min_order_rub?: number;
  allowed: boolean;
  recommended?: boolean;
  explanation: string;
};

export type CatalogFilters = {
  search?: string;
  category?: string;
  supplier_id?: string;
  min_price_rub?: number;
  max_price_rub?: number;
  in_stock_only?: boolean;
  sort?: 'name' | 'price_asc' | 'price_desc' | 'stock_desc';
};

export type SupplierInfo = SupplierTariff & { offer_count: number; in_stock_count: number };

export type OfficialRequest = { request_id: string; text: string };
export type OfficialAnswer = {
  request_id: string;
  status: 'exact' | 'analog' | 'no_match';
  offer_id: string | null;
  packs: number | null;
  quantity: number | null;
  unit: Unit;
  total_rub: number | null;
};

export type BatchResponse = { answers: OfficialAnswer[]; unsupported_ids: string[]; source: 'mock' | 'api'; provider?: string; errors?: Array<{request_id:string;message:string}>; provenance?: Array<{request_id:string;source:string}> };

export type HistoryEntry = {
  id: string;
  kind: 'order' | 'draft';
  created_at: string;
  title: string;
  message: string;
  mode: ProcurementMode;
  quote?: BasketQuote;
  needs: BasketNeed[];
  source: 'mock' | 'api';
};

export type CompareRequest = { request_id: string; text: string; limit?: number };

export type ApiConfig = { mode: 'mock' | 'http'; baseUrl: string };
