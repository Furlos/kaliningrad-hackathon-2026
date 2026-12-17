import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { ApiConfig, AssistantResponse, BasketNeed, BasketQuote, CatalogOffer, ComparisonOption, ConversationContext, HistoryEntry, SupplierInfo, Unit } from './types/procurement';
import { createApi, initialApiConfig, readApiConfig, writeApiConfig } from './api';
import './styles.css';
import { OrderMap } from './OrderMap';
import { useAccount, type Workspace } from './accounts';

type Section = 'Закупки' | 'Каталог' | 'Поставщики' | 'Импорт' | 'История' | 'Аналитика' | 'О продукте';
type ChatMessage = { role: 'assistant' | 'user'; text: string; tone?: 'error' | 'success'; provider?: string };
function routeLabel(name: string, model: string) {
  const names: Record<string, string> = { groq: 'Groq', gemini: 'Gemini', cloudflare: 'Cloudflare', gateway: 'LLM gateway', kilo: 'Kilo Gateway', cloudru: 'Cloud.ru' };
  const display = name === 'cloudru' && model === 'qwen/qwen3.7-flash' ? 'Qwen3.7 Flash' : model;
  return (names[name] ?? name) + ' / ' + display;
}
function compactHealthLabel(value: string) {
  return value.replace(/^Основной · /u, '').replace(/^Резерв · /u, '').replace(/^Cloud.ru \/ /u, '').replace('Qwen3.7 Flash', 'Qwen 3.7 Flash');
}
function providerLabel(source?: string): string {
  if (!source) return '';
  const labels = source.split(',').map((value) => {
    const [kind, name, ...model] = value.trim().split(':');
    if (kind === 'llm' || kind === 'llm-cache') {
      return (kind === 'llm-cache' ? 'Кэш LLM' : 'LLM') + ' · ' + routeLabel(name, model.join(':'));
    }
    if (kind === 'openai-compatible') return 'LLM · ' + [name, ...model].join(':');
    if (kind === 'rules-fallback') return 'Резервный алгоритм';
    if (kind === 'rules') return 'Локальные правила';
    return '';
  }).filter(Boolean);
  return [...new Set(labels)].join(' · ');
}
const NAV: Section[] = ['Закупки', 'Каталог', 'Поставщики', 'Импорт', 'История', 'Аналитика', 'О продукте'];
const EXAMPLES = ['750 г сливочного масла 82,5%; 12 л пастеризованного молока 3,2%; 60 яиц С1.', 'Нужно 12 л пастеризованного молока 3,2% и 45 куриных яиц С1.', 'Подбери 8 кг пшеничной муки высшего сорта.', 'Нужно 20 л подсолнечного масла, замену не предлагать.'];
// Account history is stored in the database, not localStorage.
const ID = () => `need-${Math.random().toString(36).slice(2, 8)}`;
const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);
const rub = (n: number) => `${new Intl.NumberFormat('ru-RU').format(n)} ₽`;
const units: Unit[] = ['kg', 'g', 'l', 'ml', 'pcs'];
const unitNames: Record<Unit, string> = { kg: 'кг', g: 'г', l: 'л', ml: 'мл', pcs: 'шт' };
const unitScale: Record<Unit, number> = { kg: 1000, g: 1, l: 1000, ml: 1, pcs: 1 };
function convertQuantity(value: number, from: Unit, to: Unit) { return value * unitScale[from] / unitScale[to]; }
function sourceUnit(text: string | undefined, fallback: Unit): Unit {
  if (!text) return fallback;
  const match = text.match(/\d[\d\s]*(?:[.,]\d+)?\s*(кг|килограмм(?:а|ов)?|kg|г|гр|грамм(?:а|ов)?|g|л|литр(?:а|ов)?|l|мл|миллилитр(?:а|ов)?|ml|шт|штук(?:а|и)?|pcs)(?![\p{L}])/iu);
  if (!match) return fallback;
  const raw = match[1].toLowerCase();
  if (/^(г|гр|грамм|g)/u.test(raw)) return 'g';
  if (/^(мл|миллилитр|ml)/u.test(raw)) return 'ml';
  if (/^(л|литр|l)/u.test(raw)) return 'l';
  if (/^(шт|штук|pcs)/u.test(raw)) return 'pcs';
  return 'kg';
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 300);
}
function csvCell(value: unknown) { return `"${String(value ?? '').replaceAll('"', '""')}"`; }
function appendImportedQuantity(text: string, quantity: string, unit: string) {
  if (!quantity || !unit || /\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|pcs|кг|г|гр|л|мл|шт|штук(?:а|и)?)(?![\p{L}])/iu.test(text)) return text;
  const unitName: Record<string, string> = { kg: 'кг', g: 'г', l: 'л', ml: 'мл', pcs: 'шт', 'кг': 'кг', 'г': 'г', 'л': 'л', 'мл': 'мл', 'шт': 'шт' };
  return `${text} ${quantity.replace(',', '.')} ${unitName[unit.toLowerCase()] ?? unit}`;
}
function quoteCsv(quote: BasketQuote) {
  const rows = [['need_id', 'offer_id', 'supplier_id', 'packs', 'requested_quantity', 'unit', 'actual_quantity', 'surplus', 'goods_rub'],
    ...quote.lines.map((l) => [l.need.need_id, l.offer.offer_id, l.offer.supplier_id, l.packs, l.requested_quantity ?? l.need.quantity, l.requested_unit ?? l.need.unit, l.fulfilled_quantity, l.surplus_quantity, l.goods_total_rub])];
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n');
}

function App() {
  const [section, setSection] = useState<Section>('Закупки');
  const [config, setConfig] = useState<ApiConfig>(() => readApiConfig());
  const api = useMemo(() => createApi(config), [config]);
  const [health, setHealth] = useState('');
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [mode, setMode] = useState<'single' | 'basket'>('single');
  const [quote, setQuote] = useState<BasketQuote | null>(null);
  const [orderView, setOrderView] = useState<'list' | 'map'>('map');
  const [needs, setNeeds] = useState<BasketNeed[]>([]);
  const [conversationContext, setConversationContext] = useState<ConversationContext>({ items: [], pending_text: '', history: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [lastMessage, setLastMessage] = useState('');
  const [chat, setChat] = useState<ChatMessage[]>([{ role: 'assistant', text: 'Опишите потребность: товар, количество и важные характеристики. Я покажу фасовки, остатки и полную стоимость.' }]);
  const [clarification, setClarification] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  const [catalog, setCatalog] = useState<CatalogOffer[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [suppliers, setSuppliers] = useState<SupplierInfo[]>([]);
  const [catalogError, setCatalogError] = useState('');
  const [search, setSearch] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sort, setSort] = useState<'name' | 'price_asc' | 'price_desc' | 'stock_desc'>('name');
  const [stockOnly, setStockOnly] = useState(false);
  const [detail, setDetail] = useState<CatalogOffer | null>(null);
  const [whyLine, setWhyLine] = useState<BasketQuote['lines'][number] | null>(null);
  const [compare, setCompare] = useState<ComparisonOption[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [period, setPeriod] = useState('all');
  const [importRows, setImportRows] = useState<Array<{ request_id: string; text: string; valid: boolean; issue: string }>>([]);
  const [importError, setImportError] = useState('');
  const [importPage, setImportPage] = useState(0);
  const [importProgress, setImportProgress] = useState(0);
  const [importing, setImporting] = useState(false);
  const [importAi, setImportAi] = useState(false);
  const importController = useRef<AbortController | null>(null);
  const importPageSize = 100;
  const currentImportPage = Math.min(importPage, Math.max(0, Math.ceil(importRows.length / importPageSize) - 1));
  const [batchAnswers, setBatchAnswers] = useState<Awaited<ReturnType<typeof api.batch>> | null>(null);
  const [profileTab, setProfileTab] = useState<'profile' | 'settings' | null>(() => ['login','register'].includes(new URLSearchParams(location.search).get('auth')??'') ? 'profile' : null);
  const [draftText, setDraftText] = useState('');
  const [draftQty, setDraftQty] = useState('1');
  const [draftUnit, setDraftUnit] = useState<Unit>('pcs');
  const [draftOpen, setDraftOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [mobileAssistantOpen, setMobileAssistantOpen] = useState(false);
  const [historyDraftFilter, setHistoryDraftFilter] = useState<'all' | 'order' | 'draft'>('all');
  const [presentationOpen, setPresentationOpen] = useState(false);
  const [pastedImport, setPastedImport] = useState('');

  useEffect(() => { writeApiConfig(config); }, [config]);
  const [historyPeriod,setHistoryPeriod]=useState<'all'|'5'|'30'>('all');
  const [historyClock,setHistoryClock]=useState(Date.now);
  const [authMode,setAuthMode]=useState<'login'|'register'>(()=>new URLSearchParams(location.search).get('auth')==='register'?'register':'login');
  const [username,setUsername]=useState('');
  const [password,setPassword]=useState('');
  const workspace:Workspace={mode,quote,needs,conversationContext,chat:chat.slice(-200),history:history.slice(0,200),message,lastMessage,clarification};
  const account=useAccount(workspace,w=>{
    setMode(!w.needs.length && !w.quote ? 'single' : w.mode);setQuote(w.quote);setNeeds(w.needs);setConversationContext(w.conversationContext);setChat(w.chat);setHistory(w.history);
    setMessage(w.message);setLastMessage(w.lastMessage);setClarification(w.clarification);setError('');
    setImportRows([]);setBatchAnswers(null);setPastedImport('');setImportError('');setCompareOpen(false);setDetail(null);setDraftOpen(false);
  });
  useEffect(()=>{const timer=setInterval(()=>setHistoryClock(Date.now()),15000);return()=>clearInterval(timer);},[]);
  const accountLocked=!account.ready||account.busy;
  const canSwitch=!loading&&!importing&&!compareLoading&&!account.busy;
  async function submitAccount(e:FormEvent){
    e.preventDefault();if(!canSwitch)return;
    await account.auth(authMode,username,password);setPassword('');
  }
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [chat, loading]);
  useEffect(() => {
    const controller = new AbortController(); setCatalogError(''); setCatalogLoading(true); setHealth('подключение');
    // Read-only startup checks may be retried while a free-tier service wakes up.
    // Never automatically replay a conversational POST.
    async function connect() {
      let lastError: unknown;
      for (let attempt = 0; attempt < 6 && !controller.signal.aborted; attempt++) {
        const timeout = new AbortController();
        const abortAttempt = () => timeout.abort();
        controller.signal.addEventListener('abort', abortAttempt, { once: true });
        const timer = setTimeout(abortAttempt, 12_000);
        try {
          const h = await api.health(timeout.signal);
          const offers = await api.catalog({}, timeout.signal);
          const shops = await api.suppliers(timeout.signal);
          if (controller.signal.aborted) return;
          setCatalog(offers); setSuppliers(shops); const primary = h.ai?.routes?.find(r => !r.inventory || r.inventory === 'available');
          setHealth(h.ai?.mode === 'router'
            ? primary ? (primary === h.ai.routes[0] ? 'Основной · ' : 'Резерв · ') + (primary.name === 'kilo' ? 'Kilo Free' : routeLabel(primary.name, primary.model)) : 'AI-маршрутизатор · резерв'
            : `${h.provider ?? h.mode ?? config.mode}`); setCatalogLoading(false); return;
        } catch (e) {
          lastError = e;
          if (controller.signal.aborted) return;
          setHealth('запуск backend…');
        } finally {
          clearTimeout(timer);
          controller.signal.removeEventListener('abort', abortAttempt);
        }
        if (attempt < 5) await new Promise<void>((resolve) => setTimeout(resolve, 2000));
      }
      if (!controller.signal.aborted) {
        setCatalogError(lastError instanceof Error ? lastError.message : 'Не удалось загрузить каталог.');
        setHealth('нет связи'); setCatalogLoading(false);
      }
    }
    void connect();
    return () => controller.abort();
  }, [api, config.mode, connectionAttempt]);

  const shownOffers = useMemo(() => catalog.filter((offer) => {
    const q = search.toLocaleLowerCase('ru').trim();
    return (!q || `${offer.offer_id} ${offer.name} ${offer.category} ${offer.supplier_id}`.toLocaleLowerCase('ru').includes(q))
      && (!supplierFilter || offer.supplier_id === supplierFilter) && (!categoryFilter || offer.category === categoryFilter)
      && (!stockOnly || offer.stock_packs > 0);
  }).sort((a, b) => sort === 'price_asc' ? a.pack_price_rub - b.pack_price_rub : sort === 'price_desc' ? b.pack_price_rub - a.pack_price_rub : sort === 'stock_desc' ? b.stock_packs - a.stock_packs : a.name.localeCompare(b.name, 'ru')), [catalog, search, supplierFilter, categoryFilter, stockOnly, sort]);

  const visibleHistory = useMemo(() => history.filter((h) => (historyDraftFilter === 'all' || h.kind === historyDraftFilter)
    && (historyPeriod==='all'||new Date(h.created_at).getTime()>=historyClock-Number(historyPeriod)*60000)
    && (!historyQuery || `${h.title} ${h.message} ${h.id}`.toLocaleLowerCase('ru').includes(historyQuery.toLocaleLowerCase('ru')))), [history, historyDraftFilter, historyQuery, historyPeriod, historyClock]);
  const dateThreshold = period === '30' ? Date.now() - 30 * 86400000 : period === '90' ? Date.now() - 90 * 86400000 : period === 'year' ? Date.now() - 365 * 86400000 : 0;
  const analytics = useMemo(() => history.filter((h) => h.kind === 'order' && h.quote && new Date(h.created_at).getTime() >= dateThreshold), [history, dateThreshold]);
  const spend = analytics.reduce((s, h) => s + (h.quote?.total_rub ?? 0), 0);
  const supplierSpend = useMemo(() => {
    const sums = new Map<string, number>(); analytics.forEach((h) => h.quote?.suppliers.forEach((s) => sums.set(s.supplier_id, (sums.get(s.supplier_id) ?? 0) + s.goods_total_rub + s.delivery_rub)));
    return [...sums].sort((a, b) => b[1] - a[1]);
  }, [analytics]);
  const categorySpend = useMemo(() => {
    const sums = new Map<string, number>(); analytics.forEach((h) => h.quote?.lines.forEach((l) => sums.set(l.offer.category, (sums.get(l.offer.category) ?? 0) + l.goods_total_rub)));
    return [...sums].sort((a, b) => b[1] - a[1]);
  }, [analytics]);

  function addHistory(result: BasketQuote, title: string, text: string, needsSnapshot: BasketNeed[]) {
    const entry: HistoryEntry = { id: `ord-${crypto.randomUUID()}`, kind: 'order', created_at: new Date().toISOString(), title, message: text,
      mode: result.mode, quote: result, needs: needsSnapshot, source: result.source };
    setHistory((h) => [entry, ...h].slice(0,200));
  }
  function abort() { activeRequest.current?.abort(); activeRequest.current = null; setLoading(false); setError('Запрос отменён.'); }
  async function send(textOverride?: string) {
    const text = (textOverride ?? message).trim(); if (!text || loading || accountLocked) return;
    setLastMessage(text); setMessage(''); setError(''); setClarification(false); setLoading(true);
    setQuote(null);
    const context: ConversationContext = { ...conversationContext, items: needs.map((need) => ({ request_id: need.need_id, text: need.original_text ?? need.product, quantity: need.quantity, unit: need.unit })) };
    const controller = new AbortController(); activeRequest.current = controller;
    setChat((h) => [...h, { role: 'user', text }]);
    try {
      const response: AssistantResponse = await api.chat({ message: text, mode, conversation_id: `web-${Date.now()}`, current_needs: needs, current_quote: quote ?? undefined, context }, controller.signal);
      if (controller.signal.aborted || activeRequest.current !== controller) return;
      if (response.context) setConversationContext(response.context);
      setNeeds(response.updated_needs);
      setChat((h) => [...h, { role: 'assistant', text: response.assistant_message, tone: response.status === 'ready' || response.status === 'updated' ? 'success' : undefined, provider: response.provider }]);
      if (response.status === 'ready') {
        setQuote(response.quote); setMode(response.quote.mode); setNeeds(response.updated_needs); setError('');
        addHistory(response.quote, response.quote.lines.map((l) => l.offer.name).slice(0, 2).join(', '), text, response.updated_needs);
      } else if (response.status === 'updated') { setQuote(null); setError(''); if (!response.updated_needs.length) setMode('single'); }
      else if (response.status === 'clarification') setClarification(true);
      else if (response.status === 'no_match') { setQuote(null); setError(response.reason ?? 'Подходящего полного заказа нет.'); }
      else setError('Ответ не подготовлен для этого сценария. Результат не рассчитан.');
    } catch (e) {
      if (controller.signal.aborted) return;
      const msg = e instanceof Error ? e.message : 'Ошибка API'; setError(msg); setChat((h) => [...h, { role: 'assistant', text: msg, tone: 'error' }]);
    } finally { if (activeRequest.current === controller) { activeRequest.current = null; setLoading(false); } }
  }
  function onComposerKey(e: KeyboardEvent<HTMLTextAreaElement>) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }
  async function calculateBasket(list: BasketNeed[]) {
    if (!list.length) return;
    if (mode === 'single' && list.length === 1) { await recalcSingle({ need: list[0] }, list[0].quantity, list[0].unit); return; }
    setLoading(true); setError(''); const controller = new AbortController(); activeRequest.current = controller;
    try {
      const reqs = list.map((n) => ({ request_id: n.need_id, text: n.original_text ?? n.product, quantity: n.quantity, unit: n.unit }));
      const result = await api.optimizeBasket(reqs, controller.signal);
      if (controller.signal.aborted || activeRequest.current !== controller) return;
      if (result.status === 'no_feasible_basket') { setQuote(null); setError(`Полную корзину собрать нельзя: ${result.reason} (${result.uncovered_need_ids.join(', ')}).`); setChat((h) => [...h, { role: 'assistant', text: 'Не удалось собрать полный заказ. Частичная корзина не показана.', tone: 'error' }]); return; }
      const normalized = await api.basketQuote(result, reqs, controller.signal); if (controller.signal.aborted || activeRequest.current !== controller) return; setQuote(normalized); setMode('basket'); setNeeds(list);
      addHistory(normalized, list.map((n) => n.product).slice(0, 2).join(', '), list.map((n) => n.original_text ?? n.product).join('; '), list);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Ошибка расчёта корзины.'); }
    finally { if (activeRequest.current === controller) { setLoading(false); activeRequest.current = null; } }
  }
  function saveDraft() {
    const text = draftText.trim(); const q = Number(draftQty);
    if (!text || !Number.isFinite(q) || q <= 0) { setImportError('Введите описание товара и количество больше нуля.'); return; }
    const need: BasketNeed = { need_id: ID(), product: text, quantity: q, unit: draftUnit, original_text: `${text} ${q} ${unitNames[draftUnit]}` };
    const next = [...needs, need]; setNeeds(next); setMode('basket'); setQuote(null); setSection('Закупки'); setDraftOpen(false); setDraftText(''); setError('Позиция добавлена в черновик. Пересчитайте корзину через API.');
  }
  async function compareLine(line: BasketQuote['lines'][number]) {
    setCompareOpen(true); setCompareLoading(true); setCompare([]);
    try { setCompare(await api.compare({ request_id: line.need.need_id, text: line.need.original_text ?? line.need.product, limit: 3 })); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось сравнить предложения.'); }
    finally { setCompareLoading(false); }
  }
  async function addOffer(offer: CatalogOffer) {
    setDraftText(offer.name); setDraftQty('1'); setDraftUnit(offer.base_unit); setDraftOpen(true); setDetail(null);
  }
  function editNeed(index: number, patch: Partial<Pick<BasketNeed, 'quantity' | 'unit' | 'product'>>) {
    setNeeds((list) => list.map((n, i) => i === index ? { ...n, ...patch, original_text: patch.product === undefined ? n.original_text : `${patch.product} ${n.quantity} ${unitNames[n.unit]}` } : n)); setQuote(null); setError('Потребность изменена. Нажмите «Пересчитать», чтобы получить новый результат API.');
  }
  async function recalcSingle(line: Pick<BasketQuote['lines'][number], 'need'>, quantity: number, unit: Unit) {
    if (quantity <= 0) return;
    setLoading(true); const controller = new AbortController(); activeRequest.current = controller;
    try {
      const response = await api.recalculate({ request_id: line.need.need_id, text: line.need.original_text ?? line.need.product,
        quantity, unit }, controller.signal);
      if (controller.signal.aborted || activeRequest.current !== controller) return;
      if (response.status === 'no_match') { setQuote(null); setNeeds([{...line.need, quantity, unit}]); setMode('single'); setError(response.explanation ?? 'После изменения количества нет полного предложения.'); return; }
      const offers = await api.catalog({}, controller.signal); if (controller.signal.aborted || activeRequest.current !== controller) return; const offer = offers.find((o) => o.offer_id === response.offer_id);
      if (!offer || response.packs === null || response.quantity === null || response.total_rub === null) throw new Error('Ответ пересчёта содержит неизвестный offer_id или неполные данные.');
      const updatedNeed: BasketNeed = { ...line.need, quantity, unit, original_text: line.need.original_text };
      const updatedQuote: BasketQuote = { mode: 'single', lines: [{ need: updatedNeed, requested_quantity: quantity, requested_unit: unit,
        offer, packs: response.packs, fulfilled_quantity: response.quantity, surplus_quantity: Math.max(0, response.quantity - convertQuantity(quantity, unit, offer.base_unit)),
        goods_total_rub: response.total_rub, match_status: response.status }], suppliers: [{ supplier_id: offer.supplier_id,
        goods_total_rub: response.total_rub, min_order_rub: 0, delivery_rub: 0, min_order_met: true, shortfall_rub: 0 }],
        goods_total_rub: response.total_rub, delivery_total_rub: 0, total_rub: response.total_rub,
        explanation: response.explanation ?? 'Количество пересчитано backend API.', source: config.mode === 'mock' ? 'mock' : 'api' };
      setQuote(updatedQuote); setMode('single'); setError(''); setNeeds([updatedNeed]); addHistory(updatedQuote, line.need.product, `Изменено количество: ${quantity} ${unitNames[unit]}`, [updatedNeed]);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Ошибка API.'); }
    finally { if (activeRequest.current === controller) { activeRequest.current = null; setLoading(false); } }
  }
  function importFile(file?: File) {
    if (!file || importing) return; setImportPage(0); setImportProgress(0); setImportError(''); setBatchAnswers(null); setImportRows([]);
    const reader = new FileReader(); reader.onload = async () => {
      try {
        if (file.name.toLowerCase().endsWith('.json')) {
          const parsed = JSON.parse(new TextDecoder().decode(reader.result as ArrayBuffer));
          if (!Array.isArray(parsed)) throw new Error('Ожидается официальный JSON-массив {request_id,text}.');
          const jsonRows = parsed.map((item, i) => ({ request_id: String(item.request_id ?? `import-${i + 1}`), text: String(item.text ?? ''), valid: Boolean(String(item.text ?? '').trim()), issue: item.text ? '' : 'Не заполнен text' }));
          setImportRows(jsonRows); if (!jsonRows.length) setImportError('JSON-массив пуст.'); return;
        }
        const XLSX = await import('xlsx');
        const workbook = file.name.toLowerCase().endsWith('.csv')
          ? XLSX.read(new TextDecoder('utf-8', { fatal: true }).decode(reader.result as ArrayBuffer), { type: 'string', raw: true })
          : XLSX.read(reader.result, { type: 'array' });
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[workbook.SheetNames[0]], { defval: '' });
        const parsed = rows.map((row, i) => {
          const norm = new Map(Object.entries(row).map(([k, v]) => [k.toLocaleLowerCase('ru').trim(), String(v).trim()]));
          const text = norm.get('text') ?? norm.get('текст') ?? norm.get('товар') ?? norm.get('наименование') ?? '';
          const reqId = norm.get('request_id') ?? norm.get('id') ?? `import-${i + 1}`;
          const unit = norm.get('unit') ?? norm.get('единица') ?? norm.get('ед.изм.') ?? '';
          const qty = norm.get('quantity') ?? norm.get('количество') ?? '';
          const completeText = appendImportedQuantity(text, qty, unit);
          const supported = !unit || /^(kg|g|l|ml|pcs|кг|г|л|мл|шт|штук(а|и)?)$/i.test(unit);
          const issue = !text ? 'Не заполнен текст товара' : !supported ? `Некорректная единица: ${unit}` : qty && !unit ? 'Не указана единица измерения' : qty && (!Number.isFinite(Number(qty.replace(',', '.'))) || Number(qty.replace(',', '.')) <= 0) ? 'Некорректное количество' : '';
          return { request_id: reqId, text: completeText, valid: !issue, issue };
        });
        setImportRows(parsed); if (!parsed.length) setImportError('В файле нет строк с заголовками.');
      } catch (e) { setImportError(e instanceof Error ? e.message : 'Не удалось прочитать файл.'); }
    }; reader.onerror = () => setImportError('Браузер не смог прочитать файл.'); reader.readAsArrayBuffer(file);
  }
  function importPasted(text: string) {
    if (importing) return;
    setImportPage(0); setImportProgress(0);
    const rows = text.trim().split(/\r?\n/).map((line) => line.split(/[\t;]/));
    const data = rows[0]?.[0]?.toLocaleLowerCase('ru').includes('товар') || rows[0]?.[0]?.toLowerCase().includes('text') ? rows.slice(1) : rows;
    setImportRows(data.filter((r) => r.some((c) => c.trim())).map((r, i) => {
      const content = r.map((c) => c.trim());
      const quantity = content[1] ?? ''; const unit = content[2] ?? '';
      const value = appendImportedQuantity(content[0] ?? '', quantity, unit);
      const validUnit = !unit || /^(kg|g|l|ml|pcs|кг|г|л|мл|шт|штук(а|и)?)$/i.test(unit);
      const issue = !value ? 'Не указан текст товара' : quantity && (!Number.isFinite(Number(quantity.replace(',', '.'))) || Number(quantity.replace(',', '.')) <= 0) ? 'Некорректное количество' : !validUnit ? `Некорректная единица: ${unit}` : quantity && !unit ? 'Не указана единица измерения' : '';
      return { request_id: `paste-${i + 1}`, text: value, valid: !issue, issue };
    }));
    setBatchAnswers(null); setImportError('');
  }
  async function runImport() {
    if (importController.current || loading) return;
    const requests = importRows.map(({request_id,text}) => ({request_id,text}));
    setBatchAnswers(null); setImportProgress(0); setImportError('');
    if (!requests.length || importRows.some(r => !r.valid)) { setImportError('Исправьте строки с ошибками перед отправкой.'); return; }
    if (requests.length > 12000) { setImportError('Максимум 12 000 строк за импорт.'); return; }
    if (config.mode === 'mock' && requests.length > 24) { setImportError('Для массового импорта подключите backend API.'); return; }
    const controller = new AbortController(); importController.current = controller;
    setImporting(true);
    try {
      const result = await api.batch(requests,controller.signal,(done)=>setImportProgress(done),importAi && requests.length <= 24 ? 'ai' : 'rules');
      if (controller.signal.aborted) return;
      setBatchAnswers(result); setImportProgress(requests.length);
      if (result.unsupported_ids.length) setImportError('Не обработано строк: ' + result.unsupported_ids.length + '. Исправьте указанные ID и повторите расчёт.');
    } catch (e) { setImportError(controller.signal.aborted ? 'Импорт отменён. Таблица сохранена.' : e instanceof Error ? e.message : 'Ошибка пакетной обработки.'); }
    finally { if (importController.current === controller) {importController.current=null;setImporting(false);} }
  }
  function exportDiagnosticBatch() {
    if (!batchAnswers) return;
    download('autosnab-benchmark-report.json',JSON.stringify({requests:importRows.map(({request_id,text})=>({request_id,text})),...batchAnswers},null,2),'application/json');
  }
  function exportBatch() {
    if (!batchAnswers || batchAnswers.unsupported_ids.length) return;
    const official = batchAnswers.answers.map(({request_id,status,offer_id,packs,quantity,unit,total_rub}) => ({request_id,status,offer_id,packs,quantity,unit,total_rub}));
    download('autosnab-submission.json', JSON.stringify(official, null, 2), 'application/json');
  }
  function repeatHistory(item: HistoryEntry) { setMode(item.mode); setNeeds(item.needs); setConversationContext({ items: [], pending_text: '', history: [] }); setQuote(null); setSection('Закупки'); if (item.message) { setMessage(item.message); setError('Заявка восстановлена. Нажмите «Отправить» для повторного расчёта.'); } }
  function persistDraft() { if (!needs.length) return; setHistory((h) => [{ id: `draft-${crypto.randomUUID()}`, kind: 'draft' as const, created_at: new Date().toISOString(), title: needs.map((n) => n.product).slice(0, 2).join(', '), message: needs.map((n) => n.original_text ?? n.product).join('; '), mode, needs: structuredClone(needs), source: config.mode === 'mock' ? 'mock' as const : 'api' as const }, ...h].slice(0,200)); setError('Черновик добавлен в историю. Проверьте статус сохранения в базе.'); }

  if(!account.ready) return <main className="account-loading"><h1>АвтоСнаб AI</h1><p>{account.status}</p>{account.error&&<><p role="alert">{account.error}</p><button className="button button-primary" onClick={account.retry}>Подключить снова</button></>}</main>;
  return <div className={`app-shell functional-shell neural-preview-shell${section === 'Закупки' && quote ? ' has-calculated-order' : ''}${mobileAssistantOpen ? ' assistant-is-open' : ''}`}>
    <aside className={`sidebar ${mobileNav ? 'mobile-nav-open' : ''}`}>
      <div className="brand"><a className="studio-brand-link" href="/" aria-label="На главную АвтоСнаб"><span className="brand-mark">А</span><span className="studio-wordmark">АвтоСнаб<span>.</span></span></a><button className="mobile-only icon-button" onClick={() => setMobileNav(false)} aria-label="Закрыть меню">×</button></div>
      <div className="workspace-switch"><span className="workspace-avatar">А</span><span className="workspace-copy"><b>АвтоСнаб AI</b><small>{config.mode === 'mock' ? 'Демо-пространство' : 'Backend API'}</small></span></div>
      <div className="nav-caption">РАБОЧАЯ ОБЛАСТЬ</div>
      <nav className="side-nav" aria-label="Разделы">{NAV.map((item, i) => <button key={item} type="button" aria-label={item} aria-current={section === item ? 'page' : undefined} className={`nav-item ${section === item ? 'active' : ''}`} onClick={() => { setSection(item); setMobileNav(false); }}><span className="nav-number">0{i + 1}</span><span>{item}</span></button>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-rule"/><button aria-label="Личный кабинет" className="guest-profile" onClick={() => { setMobileNav(false); setProfileTab('profile'); }} type="button"><span className="guest-avatar">{account.user?.username?.slice(0,1).toUpperCase()??"Г"}</span><span className="guest-copy"><b>{account.user?.username??"Гость"}</b><small>{account.user?.kind==="demo"?"Демо-аккаунт":account.user?.kind==="registered"?"Личный кабинет":"Без регистрации"}</small></span><span>⚙</span></button></div>
    </aside>
    <main className="workspace">
      <header className="topbar"><button className="mobile-only icon-button" onClick={() => setMobileNav(true)} aria-label="Открыть меню">☰</button><div className="breadcrumb"><a href="/" className="studio-home">АвтоСнаб AI</a><span className="crumb-sep">/</span><span>{section}</span></div><div className="topbar-right"><span className="save-status" role="status">{account.status}</span>{account.error&&<button className="text-button danger" title={account.error} onClick={account.retry}>Повторить сохранение</button>}<span className={`api-chip ${config.mode}`} title={`${config.baseUrl} · ${health || 'подключение'}`} aria-label={`Backend API: ${health || 'подключение'}`}><span className="api-chip-prefix">{config.mode === 'mock' ? 'Демо · ' : 'Backend API · '}</span><span className="api-chip-status">{compactHealthLabel(health) || 'подключение'}</span></span>{health === 'нет связи' && <button className="text-button" type="button" onClick={() => setConnectionAttempt((n) => n + 1)}>Подключить снова</button>}<button className="text-button settings-trigger" onClick={() => setProfileTab('settings')} type="button" aria-label="Настройки"><span className="settings-text">Настройки</span><span className="settings-gear" aria-hidden="true">⚙</span></button><button className="mobile-chat-trigger" style={mobileAssistantOpen ? { visibility: "hidden" } : undefined} onClick={() => setMobileAssistantOpen(true)} type="button" aria-label="Открыть помощника"><span aria-hidden="true">✦</span> Помощник</button></div></header>
      <div className="main-scroll"><div className="content-wrap">
        <div className="page-heading"><div><div className="eyebrow">АВТОСНАБ AI · {section === 'Закупки' ? 'ЗАКУПКИ РЕСТОРАНА' : 'РАБОЧАЯ ОБЛАСТЬ'}</div><h1>{section === 'Закупки' ? 'Рабочая область закупки' : section}</h1><p>{section === 'Закупки' ? 'Опишите заказ обычным языком. Система подберёт предложения и посчитает полную стоимость.' : section === 'Каталог' ? 'Предложения, фасовки, цены и остатки из подключённого каталога.' : section === 'Поставщики' ? 'Условия минимального заказа и доставки из API.' : section === 'Импорт' ? 'Загрузите таблицу или официальный JSON для пакетного расчёта.' : section === 'История' ? 'Заказы и черновики, сохранённые в базе данных.' : section === 'Аналитика' ? 'Сводка строится только по сохранённым расчётам.' : 'Как работает подбор и где посмотреть материалы проекта.'}</p></div>{section !== 'О продукте' && <button className="button button-secondary new-request" onClick={() => { activeRequest.current?.abort(); activeRequest.current = null; setLoading(false); setSection('Закупки'); setMode('single'); setQuote(null); setNeeds([]); setConversationContext({ items: [], pending_text: '', history: [] }); setMessage(''); setLastMessage(''); setClarification(false); setError(''); setChat([{ role: 'assistant', text: 'Новая заявка готова. Опишите потребность.' }]); }} aria-label="Новая заявка" type="button"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg><span>Новая заявка</span></button>}</div>

        {section === 'Закупки' && <>
          <div className="mode-tabs"><button className={mode === 'single' ? 'tab-active' : 'tab-inactive'} onClick={() => { if (mode !== 'single') { setMode('single'); setQuote(null); } }} type="button">Одна позиция</button><button className={mode === 'basket' ? 'tab-active' : 'tab-inactive'} onClick={() => { if (mode !== 'basket') { setMode('basket'); setQuote(null); } }} type="button">Общая корзина</button><button className="tab-inactive" onClick={() => setDraftOpen(true)} type="button">＋ Добавить вручную</button></div>
          <section className="summary" aria-label="Итог закупки"><div className="metric metric-total"><span>К оплате</span><b>{quote ? rub(quote.total_rub) : '—'}</b><small>{quote ? `Товары ${rub(quote.goods_total_rub)} · доставка ${rub(quote.delivery_total_rub)}` : 'Появится после расчёта'}</small></div><div className="metric"><span>Позиции</span><b>{quote?.lines.length ?? needs.length}</b><small>Товарных позиций</small></div><div className="metric"><span>Поставщики</span><b>{quote?.suppliers.length ?? '—'}</b><small>{quote ? 'После оптимизации' : 'Определятся при расчёте'}</small></div></section>
          {needs.length > 0 && !quote && <section className="order-section"><div className="section-title"><h2>Потребности · черновик</h2><div className="footer-actions"><button className="button button-secondary" onClick={persistDraft} type="button">Сохранить</button><button className="button button-primary" disabled={loading} onClick={() => void calculateBasket(needs)} type="button">{loading ? 'Считаем…' : 'Пересчитать через API'}</button></div></div><div className="draft-lines">{needs.map((n, i) => <div className="draft-line" key={n.need_id}><input aria-label="Товар" value={n.product} onChange={(e) => editNeed(i, { product: e.target.value })}/><input aria-label="Количество" type="number" min="0.01" value={n.quantity} onChange={(e) => editNeed(i, { quantity: Number(e.target.value) })}/><select aria-label="Единица" value={n.unit} onChange={(e) => editNeed(i, { unit: e.target.value as Unit })}>{units.map((u) => <option value={u} key={u}>{unitNames[u]}</option>)}</select><button className="text-button danger" type="button" onClick={() => { setNeeds((v) => v.filter((_, j) => i !== j)); setQuote(null); }}>Удалить</button></div>)}</div>{config.mode === 'http' && <p className="muted">Backend получает исходный текст и редактируемые количество/единицу отдельно; контекст сохраняет характеристики позиции.</p>}</section>}
          <section className="order-section"><div className="section-title"><h2>Состав заказа</h2><div className="om-view-switch" role="group" aria-label="Вид заказа"><button type="button" aria-pressed={orderView === 'list'} onClick={() => setOrderView('list')}>Список</button><button type="button" aria-pressed={orderView === 'map'} onClick={() => setOrderView('map')}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 12L5 5M12 12L19 5M12 12L12 21"/><circle cx="12" cy="12" r="3"/><circle cx="5" cy="5" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="12" cy="21" r="2"/></svg>Карта заказа</button></div><span className={`order-status ${quote ? 'is-ready' : error ? 'is-error' : ''}`}>{loading ? 'Расчёт…' : quote ? 'Полный заказ рассчитан' : error ? 'Требует внимания' : 'Черновик'}</span></div>
            {quote && orderView === 'map' ? <OrderMap quote={quote} suppliers={suppliers} onCompare={line => void compareLine(line)} onExplain={line => setWhyLine(line)} onList={() => setOrderView('list')} /> : quote ? <div className="order-card">{quote.suppliers.map((supplier) => <div className="supplier-strip" key={supplier.supplier_id}><div><b>Поставщик {supplier.supplier_id}</b><small>Товары {rub(supplier.goods_total_rub)} · минимум {rub(supplier.min_order_rub)} · доставка {rub(supplier.delivery_rub)}</small></div><span className={`condition-chip ${supplier.min_order_met ? '' : 'warning'}`}>{supplier.min_order_met ? 'Условия выполнены' : `До минимума ${rub(supplier.shortfall_rub)}`}</span></div>)}
              <div className="table-scroll"><table className="order-table"><thead><tr><th>Товар / offer_id</th><th>Нужно</th><th>Упаковки</th><th>Факт / излишек</th><th>Остаток</th><th>Товары</th><th>Действия</th></tr></thead><tbody>{quote.lines.map((l, i) => { const displayUnit = sourceUnit(l.need.original_text, l.requested_unit ?? l.need.unit); return <tr key={l.need.need_id}><td className="long-name"><b>{l.offer.name}</b><small>{l.offer.offer_id} · {l.offer.supplier_id} · {l.offer.pack_quantity} {unitNames[l.offer.base_unit]} в упаковке</small>{l.match_status && <small>{l.match_status === 'analog' ? 'Разрешённый аналог' : 'Точное совпадение'}</small>}{l.explanation && <small>{l.explanation}</small>}</td><td>{fmt(convertQuantity(l.requested_quantity ?? l.need.quantity, l.requested_unit ?? l.need.unit, displayUnit))} {unitNames[displayUnit]}</td><td>{l.packs} × {fmt(l.offer.pack_quantity)} {unitNames[l.offer.base_unit]}</td><td><b>{fmt(l.fulfilled_quantity)} {unitNames[l.offer.base_unit]}</b><small className="surplus">излишек {fmt(convertQuantity(l.surplus_quantity, l.offer.base_unit, displayUnit))} {unitNames[displayUnit]}</small></td><td>{l.offer.stock_packs} уп.</td><td><b>{rub(l.goods_total_rub)}</b></td><td><div className="row-actions"><button className="text-button" type="button" onClick={() => void compareLine(l)}>Сравнить</button><button className="text-button" type="button" onClick={() => setWhyLine(l)}>Почему?</button></div>{mode === 'single' && <div className="inline-edit"><input aria-label="Новое количество" type="number" min="0.01" defaultValue={l.need.quantity} id={`qty-${i}`}/><select aria-label="Единица количества" defaultValue={l.need.unit} id={`unit-${i}`}>{units.map((u) => <option value={u} key={u}>{unitNames[u]}</option>)}</select><button className="text-button" onClick={() => { const q = Number((document.getElementById(`qty-${i}`) as HTMLInputElement).value); const u = (document.getElementById(`unit-${i}`) as HTMLSelectElement).value as Unit; void recalcSingle(l, q, u); }} type="button">Обновить</button></div>}</td></tr>; })}</tbody></table></div>
              <div className="explanation"><div className="explanation-bar"/><div>{quote.mode === 'single' && <p className="notice">Расчёт одной позиции не включает минимальный заказ и доставку поставщика. Для полной стоимости переключитесь на «Общая корзина».</p>}<h3>Объяснение выбора</h3><p>{quote.explanation}</p></div></div></div> : <div className="empty-state status-state"><div className="empty-mark">—</div><h3>{loading ? 'Подбираем предложения…' : error ? 'Результат не рассчитан' : 'Пока нет рассчитанных товаров'}</h3><p>{loading ? 'Запрос можно отменить в панели помощника.' : error || 'Опишите заказ помощнику или выберите пример выше.'}</p>{error && <button className="button button-secondary" onClick={() => lastMessage && void send(lastMessage)} type="button">Повторить запрос</button>}</div>}
          </section>
        </>}

        {section === 'Каталог' && <section className="section-panel"><div className="filter-bar"><input placeholder="Название или offer_id" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Поиск по каталогу"/><select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option value="">Все категории</option>{[...new Set(catalog.map((o) => o.category))].sort().map((c) => <option key={c}>{c}</option>)}</select><select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)}><option value="">Все поставщики</option>{suppliers.map((s) => <option key={s.supplier_id}>{s.supplier_id}</option>)}</select><select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="name">Название</option><option value="price_asc">Сначала дешевле</option><option value="price_desc">Сначала дороже</option><option value="stock_desc">Больше остаток</option></select><label className="check-filter"><input type="checkbox" checked={stockOnly} onChange={(e) => setStockOnly(e.target.checked)}/> В наличии</label></div>{catalogError && <p className="error-banner">{catalogError}</p>}{catalogLoading ? <div className="empty-state"><h3>Загружаем официальный каталог…</h3></div> : shownOffers.length ? <div className="catalog-list">{shownOffers.map((o) => <article key={o.offer_id} className="catalog-row"><button className="catalog-name" onClick={() => setDetail(o)} type="button"><b>{o.name}</b><small>{o.offer_id} · {o.category} · Поставщик {o.supplier_id}</small><small>Упаковка: {fmt(o.pack_quantity)} {unitNames[o.base_unit]} · остаток {o.stock_packs} уп.</small></button><strong>{rub(o.pack_price_rub)}</strong><button className="button button-secondary" type="button" onClick={() => void addOffer(o)}>В закупку</button></article>)}</div> : <div className="empty-state"><h3>{catalogError ? 'Каталог недоступен' : 'Предложений не найдено'}</h3><p>Измените фильтры или режим подключения.</p><button className="text-button" onClick={() => { setSearch(''); setSupplierFilter(''); setCategoryFilter(''); setStockOnly(false); }}>Сбросить фильтры</button></div>}</section>}

        {section === 'Поставщики' && <section className="supplier-grid">{suppliers.map((s) => <article key={s.supplier_id} className="supplier-card"><div className="supplier-card-head"><b>{s.supplier_id}</b><span className="demo-chip">{config.mode === 'mock' ? 'демо-тариф' : 'тариф API'}</span></div><p>Минимальный заказ <strong>{rub(s.min_order_rub)}</strong></p><p>Доставка <strong>{rub(s.delivery_rub)}</strong></p><p>Предложений <strong>{s.offer_count}</strong> · в наличии <strong>{s.in_stock_count}</strong></p><button className="text-button" type="button" onClick={() => { setSupplierFilter(s.supplier_id); setSection('Каталог'); }}>Предложения поставщика →</button></article>)}</section>}

        {section === 'Импорт' && <section className="section-panel import-panel">
          <div className="notice"><b>Массовый расчёт до 12 000 строк.</b> Каждая строка — независимая заявка. Быстрый режим использует проверенные правила без расхода квоты нейросети. Режим с ИИ доступен для таблиц до 24 строк.</div>
          <label className="file-drop">Загрузить CSV, XLSX или официальный JSON<input type="file" accept=".csv,.xlsx,.xls,.json" disabled={importing} onChange={(e) => importFile(e.target.files?.[0])}/><small>Таблицы: столбец text / товар. JSON: массив объектов request_id + text</small></label>
          <label className="paste-label">Или вставьте табличный текст<textarea rows={4} disabled={importing} value={pastedImport} onChange={(e) => setPastedImport(e.target.value)} placeholder="Товар · Количество · Единица"/></label>
          <button className="button button-secondary" type="button" disabled={importing || !pastedImport.trim()} onClick={() => importPasted(pastedImport)}>Подготовить строки</button>
          {importError && <p className="error-banner" role="alert">{importError}</p>}
          {importRows.length > 0 && <>
            <div className="section-title"><h2>Предварительный просмотр · {importRows.length}</h2><div className="footer-actions">
              {importing && <button className="button button-secondary" onClick={()=>importController.current?.abort()} type="button">Отменить импорт</button>}
              <button className="button button-primary" disabled={loading || importing || importRows.length > 12000 || importRows.some(r=>!r.valid)} onClick={()=>void runImport()} type="button">{importing ? 'Обработка…' : 'Отправить на расчёт'}</button>
            </div></div>
            {importRows.length <= 24 && config.mode === 'http' && <label className="import-mode"><input type="checkbox" checked={importAi} disabled={importing} onChange={e=>{setImportAi(e.target.checked);setBatchAnswers(null);setImportError('');setImportProgress(0);}}/> Использовать ИИ (пакеты по 4 строки; при исчерпании квоты — резерв)</label>}
            {importRows.length > 12000 && <p className="error-banner">Максимум 12 000 строк. Разделите файл.</p>}
            {importing && <div className="import-progress" role="status"><progress max={importRows.length} value={importProgress}/><span>Обработано {importProgress} из {importRows.length} · {Math.floor(importProgress/importRows.length*100)}%</span></div>}
            {importRows.length > importPageSize && <div className="import-pagination"><button className="button button-secondary" disabled={currentImportPage===0} onClick={()=>setImportPage(currentImportPage-1)}>Назад</button><span>Строки {currentImportPage*importPageSize+1}–{Math.min((currentImportPage+1)*importPageSize,importRows.length)} из {importRows.length}</span><button className="button button-secondary" disabled={(currentImportPage+1)*importPageSize>=importRows.length} onClick={()=>setImportPage(currentImportPage+1)}>Далее</button></div>}
            <div className="table-scroll"><table className="order-table import-table"><thead><tr><th>ID</th><th>Текст потребности</th><th>Проверка</th><th></th></tr></thead><tbody>
              {importRows.slice(currentImportPage*importPageSize,(currentImportPage+1)*importPageSize).map((row, i) => {const index=currentImportPage*importPageSize+i;return <tr key={row.request_id+'-'+index}><td>{row.request_id}</td><td><input disabled={importing} value={row.text} onChange={(e)=>{setBatchAnswers(null);setImportError('');setImportProgress(0);setImportRows(rows=>rows.map((r,j)=>j===index?{...r,text:e.target.value,valid:Boolean(e.target.value.trim()),issue:e.target.value.trim()?'':'Не указан текст товара'}:r));}}/></td><td className={row.valid?'valid-text':'invalid-text'}>{row.valid?'Готово':row.issue}</td><td><button className="text-button danger" disabled={importing} onClick={()=>{setBatchAnswers(null);setImportError('');setImportProgress(0);setImportRows(r=>r.filter((_,j)=>j!==index));}} type="button">Удалить</button></td></tr>;})}
            </tbody></table></div>
          </>}
          {batchAnswers && <div className="batch-results"><div className="section-title"><h2>Ответ пакетного API</h2><div className="footer-actions"><button className="button button-secondary" onClick={exportDiagnosticBatch} disabled={importing} type="button">Отчёт тестирования JSON</button><button className="button button-secondary" onClick={exportBatch} disabled={batchAnswers.unsupported_ids.length>0 || importing} type="button">Экспорт конкурсного JSON</button></div></div>
            <p>{batchAnswers.source==='mock'?'Подготовленные ответы mock API':'Ответ backend API'}{batchAnswers.provider==='rules'?' · Правила (без LLM)':''} · {batchAnswers.answers.length} строк</p>
            <div className="import-summary"><span>Точно: <b>{batchAnswers.answers.filter(a=>a.status==='exact').length}</b></span><span>Аналоги: <b>{batchAnswers.answers.filter(a=>a.status==='analog').length}</b></span><span>Нет предложения: <b>{batchAnswers.answers.filter(a=>a.status==='no_match').length}</b></span><span>Ошибки: <b>{batchAnswers.unsupported_ids.length}</b></span></div>
            {batchAnswers.provenance && <div className="import-summary"><span>LLM: <b>{batchAnswers.provenance.filter(p=>p.source.startsWith('llm:')).length}</b></span><span>Кэш LLM: <b>{batchAnswers.provenance.filter(p=>p.source.startsWith('llm-cache:')).length}</b></span><span>Резерв / правила: <b>{batchAnswers.provenance.filter(p=>!p.source.startsWith('llm:')&&!p.source.startsWith('llm-cache:')).length}</b></span></div>}
            {batchAnswers.unsupported_ids.length>0 && <p>Первые ID с ошибками: {batchAnswers.unsupported_ids.slice(0,20).join(', ')}</p>}
            <p className="muted">Предпросмотр первых {Math.min(24,batchAnswers.answers.length)} ответов. Экспорт содержит весь результат.</p><pre>{JSON.stringify(batchAnswers.answers.slice(0,24),null,2)}</pre>
          </div>}
        </section>}

        {section === 'История' && <section className="section-panel"><div className="filter-bar"><select aria-label="Период истории" value={historyPeriod} onChange={e=>{setHistoryPeriod(e.target.value as typeof historyPeriod);setHistoryClock(Date.now());}}><option value="all">Вся история</option><option value="5">Последние 5 минут</option><option value="30">Последние 30 минут</option></select><input placeholder="Поиск заявок" value={historyQuery} onChange={(e) => setHistoryQuery(e.target.value)}/><select value={historyDraftFilter} onChange={(e) => setHistoryDraftFilter(e.target.value as typeof historyDraftFilter)}><option value="all">Все типы</option><option value="order">Рассчитанные</option><option value="draft">Черновики</option></select></div>{visibleHistory.length ? <div className="history-list">{visibleHistory.map((h) => <article className="history-row" key={h.id}><div><b>{h.title || 'Заявка'}</b><small>{new Date(h.created_at).toLocaleString('ru-RU')} · {h.source === 'mock' ? 'демо' : providerLabel(h.quote?.provider) || 'API'} · {h.kind === 'draft' ? 'черновик' : `${rub(h.quote?.total_rub ?? 0)} · ${h.quote?.lines.length ?? 0} поз.`}</small><p>{h.message}</p></div><div><button className="text-button" onClick={() => repeatHistory(h)} type="button">Повторить</button><button className="text-button danger" onClick={() => setHistory((all) => all.filter((x) => x.id !== h.id))} type="button">Удалить</button></div></article>)}</div> : <div className="empty-state"><h3>История пока пуста</h3><p>Рассчитанные заявки и черновики сохраняются в базе данных (до 200 записей). Проверьте выбранный период.</p><button className="text-button" onClick={() => setSection('Закупки')}>Перейти к закупкам →</button></div>}</section>}

        {section === 'Аналитика' && <section className="section-panel"><div className="filter-bar"><span>Период</span><select value={period} onChange={(e) => setPeriod(e.target.value)}><option value="all">Всё время</option><option value="30">30 дней</option><option value="90">90 дней</option><option value="year">12 месяцев</option></select></div><div className="summary analytics-summary"><div className="metric metric-total"><span>Расходы</span><b>{rub(spend)}</b><small>По сохранённым полным заказам</small></div><div className="metric"><span>Закупки</span><b>{analytics.length}</b><small>В выбранном периоде</small></div><div className="metric"><span>Средний заказ</span><b>{analytics.length ? rub(Math.round(spend / analytics.length)) : '—'}</b><small>Рассчитано из истории</small></div></div><div className="analytics-grid"><article className="chart-panel"><h2>Расходы по поставщикам</h2>{supplierSpend.length ? supplierSpend.map(([name, value]) => <Bar key={name} name={name} value={value} max={Math.max(...supplierSpend.map((x) => x[1]))}/>) : <p className="muted">Нет данных за период.</p>}</article><article className="chart-panel"><h2>Расходы по категориям</h2>{categorySpend.length ? categorySpend.map(([name, value]) => <Bar key={name} name={name} value={value} max={Math.max(...categorySpend.map((x) => x[1]))}/>) : <p className="muted">Нет данных за период.</p>}</article><article className="chart-panel trend-panel"><h2>Динамика закупок</h2>{analytics.length ? <div className="trend-list">{[...analytics].reverse().map((h) => <div key={h.id}><time>{new Date(h.created_at).toLocaleDateString('ru-RU')}</time><span>{h.title}</span><b>{rub(h.quote?.total_rub ?? 0)}</b></div>)}</div> : <p className="muted">Нет сохранённых заказов. Экономия не рассчитывается и не показывается.</p>}</article></div></section>}

        {section === 'О продукте' && <section className="about-grid"><article className="section-panel about-intro"><span className="eyebrow">АВТОСНАБ AI</span><h2>Расчёт закупки — в одном диалоге</h2><p>Сформулируйте потребность своими словами. Backend учитывает фасовки, доступный остаток и условия поставщиков, затем показывает полный расчёт и объяснение выбора.</p><p className="muted">Это помощник для планирования закупки. Он не размещает заказ и не отправляет оплату.</p><button className="button button-primary" type="button" onClick={() => setSection('Закупки')}>Перейти к закупке</button></article><article className="section-panel about-media"><h2>Материалы проекта</h2>{import.meta.env.VITE_VIDEO_URL ? <div className="video-frame"><iframe src={import.meta.env.VITE_VIDEO_URL} title="Презентационное видео АвтоСнаб AI" allow="fullscreen; picture-in-picture" loading="lazy"/></div> : <p className="muted">Презентационное видео появится здесь после подготовки материалов.</p>}{import.meta.env.VITE_PRESENTATION_URL ? <button className="button button-secondary" type="button" onClick={() => setPresentationOpen(true)}>Открыть интерактивную презентацию</button> : <p className="muted">Интерактивная презентация пока не подключена.</p>}{import.meta.env.VITE_TEST_RESULTS_URL && <a className="text-button" href={import.meta.env.VITE_TEST_RESULTS_URL} target="_blank" rel="noreferrer">Результаты тестирования ↗</a>}<a className="text-button" href="https://github.com/Furlos/kaliningrad-hackathon-2026/blob/integration/API.md" target="_blank" rel="noreferrer">Контракт API ↗</a><a className="text-button" href="https://github.com/Furlos/kaliningrad-hackathon-2026/blob/integration/README.md" target="_blank" rel="noreferrer">Документация проекта ↗</a></article></section>}
      </div></div>
      {section === 'Закупки' && <footer className="workspace-footer"><span>{quote ? `Источник: ${quote.source === 'mock' ? 'подготовленный demo API' : 'backend API'}${quote.provider ? ' · ' + providerLabel(quote.provider) : ''}` : 'Гостевой режим · заказ не отправляется поставщикам'}</span><div className="footer-actions"><button className="button button-secondary" disabled={!quote} onClick={() => quote && download('autosnab-zakupka.csv', quoteCsv(quote), 'text/csv;charset=utf-8')} type="button">Экспорт CSV</button><button className="button button-secondary" disabled={!quote?.official_result} onClick={() => quote?.official_result && download('autosnab-submission.json', JSON.stringify([quote.official_result], null, 2), 'application/json')} type="button">Официальный JSON</button></div></footer>}
    </main>
    <aside className={`assistant ${mobileAssistantOpen ? 'mobile-open' : ''}`}><header className="assistant-header"><button className="assistant-close icon-button" type="button" onClick={() => setMobileAssistantOpen(false)} aria-label="Закрыть помощника">×</button><div className="assistant-title"><span className="assistant-icon" aria-hidden="true">✦</span><b>Помощник по закупке</b></div><span className="assistant-mode"><span/>{config.mode === 'mock' ? 'Демо-сборка' : 'Backend'}</span></header><div className="assistant-status">{config.mode === 'mock' ? 'Локальная demo-сборка' : `Соединение с backend · ${health || 'проверяем…'}`}</div><div className="chat-messages" aria-live="polite">{chat.map((m, i) => <div key={`${i}-${m.role}`} className={`chat-message ${m.role === 'user' ? 'user-message' : 'assistant-message'} ${m.tone ?? ''}`}><small>{m.role === 'user' ? 'Вы' : 'АвтоСнаб AI'}</small><p>{m.text}</p>{m.role === 'assistant' && providerLabel(m.provider) && <span className="chat-provider">{providerLabel(m.provider)}</span>}</div>)}{loading && <div className="typing-indicator"><span/><span/><span/><small>Обрабатываю запрос…</small></div>}<div ref={chatEnd}/></div>{clarification && <div className="quick-prompts"><span>Уточните параметры:</span><button onClick={() => setMessage('12 л пастеризованного молока 3,2%')} type="button">Количество и характеристики</button></div>}{error && <div className="assistant-error"><span>{error}</span>{lastMessage && !loading && <button onClick={() => void send(lastMessage)} type="button">Повторить</button>}</div>}<details className="assistant-examples"><summary>Примеры запросов <span>4</span></summary><div className="quick-prompts">{EXAMPLES.map((example, i) => <button key={example} title={example} disabled={loading || config.mode === 'mock' || !health || health === 'нет связи'} onClick={() => setMessage(example)} type="button">{['Масло, молоко и яйца', 'Молоко и яйца', 'Мука · 8 кг', 'Масло без замены'][i]}</button>)}</div></details><form className="chat-composer" onSubmit={(e: FormEvent) => { e.preventDefault(); void send(); }}><textarea value={message} onChange={(e) => setMessage(e.target.value)} onKeyDown={onComposerKey} rows={3} placeholder="Опишите потребность…" aria-label="Сообщение для помощника"/><div className="composer-bottom"><span>Enter — отправить · Shift+Enter — новая строка</span>{loading ? <button className="button button-secondary" type="button" onClick={abort}>Отменить</button> : <button className="button button-primary" type="submit" disabled={!message.trim()}>Отправить ↑</button>}</div></form><div className="assistant-footnote">{config.mode === 'mock' ? 'В этой сборке включён локальный demo-режим.' : health.includes('Kilo Free') ? 'Бесплатная LLM может сохранять запросы. Не вводите персональные или конфиденциальные данные.' : 'Запросы отправляются в backend. Ключи провайдера остаются на сервере.'}</div></aside>
    {draftOpen && <Modal title="Добавить потребность" close={() => setDraftOpen(false)}><p className="muted">Введите исходное описание и количество. Товар и характеристики проверит backend.</p><label>Описание товара<textarea value={draftText} onChange={(e) => setDraftText(e.target.value)} placeholder="Например: 12 л пастеризованного молока 3,2%"/></label><div className="draft-fields"><label>Количество<input type="number" min="0.01" value={draftQty} onChange={(e) => setDraftQty(e.target.value)}/></label><label>Единица<select value={draftUnit} onChange={(e) => setDraftUnit(e.target.value as Unit)}>{units.map((u) => <option key={u} value={u}>{unitNames[u]}</option>)}</select></label></div><div className="dialog-foot"><button className="button button-secondary" onClick={() => setDraftOpen(false)}>Отмена</button><button className="button button-primary" onClick={saveDraft}>Добавить в черновик</button></div></Modal>}
    {whyLine && <Modal title="Почему выбрано это предложение?" close={() => setWhyLine(null)}><div className="why-explanation"><h3>{whyLine.offer.name}</h3><p><b>Ваш запрос:</b> {whyLine.need.original_text ?? whyLine.need.product}</p><p className="why-match">{whyLine.match_status === 'analog' ? 'Выбран разрешённый аналог: исходная характеристика не совпала полностью.' : 'Точное совпадение по проверяемым характеристикам запроса.'}</p><div className="why-metrics"><div><small>Нужно</small><b>{fmt(whyLine.requested_quantity ?? whyLine.need.quantity)} {unitNames[whyLine.requested_unit ?? whyLine.need.unit]}</b></div><div><small>Фасовка</small><b>{whyLine.packs} × {fmt(whyLine.offer.pack_quantity)} {unitNames[whyLine.offer.base_unit]}</b></div><div><small>Остаток</small><b>{whyLine.offer.stock_packs} уп.</b></div><div><small>Стоимость</small><b>{rub(whyLine.goods_total_rub)}</b></div></div><p>{whyLine.explanation || 'Предложение прошло проверку совместимости, доступного остатка и целого числа упаковок.'}</p>{whyLine.substitutions?.length ? <p><b>Допущенные замены:</b> {whyLine.substitutions.join('; ')}</p> : <p className="muted">Замены не применялись.</p>}<p className="muted">Стоимость рассчитана за целые упаковки. Остаток товара не включается в стоимость повторно.</p></div></Modal>}
    {detail && <Modal title={detail.name} close={() => setDetail(null)}><div className="detail-facts"><p><b>offer_id:</b> {detail.offer_id}</p><p><b>Поставщик:</b> {detail.supplier_id}</p><p><b>Категория:</b> {detail.category}</p><p><b>Упаковка:</b> {fmt(detail.pack_quantity)} {unitNames[detail.base_unit]}</p><p><b>Цена:</b> {rub(detail.pack_price_rub)}</p><p><b>Остаток:</b> {detail.stock_packs} уп.</p><p className="muted">Только поля официального синтетического каталога.</p></div><button className="button button-primary" onClick={() => void addOffer(detail)}>Добавить потребность</button></Modal>}
    {compareOpen && <Modal title="Сравнение допустимых предложений" close={() => setCompareOpen(false)}><p className="muted">Стоимость товара и тарифы поставщика. Минимальный заказ может зависеть от остальных позиций корзины.</p>{compareLoading ? <p>Загружаем варианты…</p> : compare.length ? <div className="compare-list">{compare.slice(0, 3).map((c) => <article className="compare-option" key={c.offer.offer_id}><b>{c.offer.name}</b><small>{c.offer.offer_id} · {c.offer.supplier_id} · {c.packs} уп. · остаток {c.offer.stock_packs}</small><p>Товар {rub(c.goods_total_rub)} · доставка по тарифу {rub(c.delivery_total_rub)}</p><small>Минимальный заказ поставщика: {rub(c.min_order_rub ?? 0)}. Итоговую доставку и минимальный заказ считайте для полной корзины.</small><small>{c.explanation}</small></article>)}</div> : <div className="empty-state"><h3>Нет сравнимых предложений</h3><p>Для этого запроса API не вернул допустимые варианты.</p></div>}</Modal>}
    {profileTab && <Modal title={profileTab === 'settings' ? 'Подключение backend' : 'Личный кабинет'} close={() => {if(!account.busy){setPassword("");setProfileTab(null);}}}>{profileTab === 'settings' ? <div className="settings-form"><p>Приложение обращается к настоящему backend API. Для публикации укажите HTTPS URL API в переменной <code>VITE_API_BASE_URL</code>; если переменная не задана, используется адрес сайта с путём <code>/api/v1</code>.</p><label>Base URL<input value={config.baseUrl} onChange={(e) => setConfig((c) => ({ ...c, baseUrl: e.target.value }))} placeholder="https://api.example.org/api/v1"/></label><button className="button button-secondary" onClick={() => { setConfig({ ...initialApiConfig }); setHealth('подключаемся…'); }}>Сбросить настройки</button><p className="muted">Статус: {health || 'проверяем…'}. Ключи провайдера остаются на сервере.</p></div> : <div className="account-form">
      <p className="account-state"><b>{account.user?.username??'Гость'}</b><span>{account.status}</span></p>
      {account.user?.kind==='guest'?<>
       <p>Пользуйтесь без регистрации: история и текущая закупка хранятся в базе и доступны по cookie этого браузера. Регистрация сохранит текущую рабочую область.</p>
       <div className="account-tabs"><button type="button" className={'button '+(authMode==='login'?'button-primary':'button-secondary')} onClick={()=>setAuthMode('login')}>Вход</button><button type="button" className={'button '+(authMode==='register'?'button-primary':'button-secondary')} onClick={()=>setAuthMode('register')}>Регистрация</button></div>
       <form onSubmit={submitAccount} className="settings-form"><label>Логин<input required autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} maxLength={32}/></label><label>Пароль<input required type="password" autoComplete={authMode==='register'?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)} maxLength={128} minLength={authMode==='register'?8:1}/></label>
       <button className="button button-primary" disabled={!canSwitch} type="submit">{account.busy?'Обработка…':authMode==='login'?'Войти':'Создать аккаунт'}</button></form>
       <p className="muted">Демо: admin / admin. У каждого браузера отдельная демо-история; это не административная учётная запись.</p>
      </>:<><p>{account.user?.kind==='demo'?'Демо-кабинет изолирован для этого браузера.':'Ваши заявки доступны после входа с другого устройства.'}</p><button className="button button-secondary" disabled={!canSwitch} onClick={()=>{void account.auth('logout');setPassword('');}}>Выйти</button></>}
      {account.error&&<p role="alert" className="error-banner">{account.error}</p>}
      <p className="muted">Приложение рассчитывает закупки, но не отправляет реальные заказы.</p>
    </div>}</Modal>}
    {presentationOpen && import.meta.env.VITE_PRESENTATION_URL && <Modal title="Презентация АвтоСнаб AI" close={() => setPresentationOpen(false)}><div className="presentation-frame"><iframe src={import.meta.env.VITE_PRESENTATION_URL} title="Интерактивная презентация АвтоСнаб AI" allow="fullscreen" loading="lazy"/></div></Modal>}
  </div>;
}

function Bar({ name, value, max }: { name: string; value: number; max: number }) { return <div className="bar-row"><div><span>{name}</span><b>{rub(value)}</b></div><div className="bar-track"><span style={{ width: `${max ? Math.max(3, value / max * 100) : 0}%` }}/></div></div>; }
function Modal({ title, children, close }: { title: string; children: React.ReactNode; close: () => void }) { return <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}><section role="dialog" aria-modal="true" aria-label={title} className="compare-dialog"><div className="dialog-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Закрыть">×</button></div><div className="modal-body">{children}</div></section></div>; }

export default App;
