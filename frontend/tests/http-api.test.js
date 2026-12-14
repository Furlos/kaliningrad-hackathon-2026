import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpProcurementApi } from '../src/api/httpApi.ts';
import catalog from '../src/data/catalog.json';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function installHttpFixtures() {
  globalThis.fetch = vi.fn(async (url) => new Response(JSON.stringify(String(url).endsWith('/catalog')
    ? { offers: catalog }
    : { suppliers: [{ supplier_id: 'S3', min_order_rub: 1000, delivery_rub: 0, offer_count: 10 }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
}

describe('HTTP adapter contract checks', () => {
  it('rejects the supplied P043 response that conflicts with the official pack size', async () => {
    installHttpFixtures(); const api = new HttpProcurementApi({ mode: 'http', baseUrl: 'http://localhost/api/v1' });
    await api.catalog();
    const response = { status: 'optimal', lines: [
      { need_id: 'milk', offer_id: 'P011', supplier_id: 'S3', packs: 12, quantity: 12, unit: 'l', surplus: 0, merchandise_rub: 1140, status: 'exact', substitutions: [], explanation: 'exact' },
      { need_id: 'eggs', offer_id: 'P043', supplier_id: 'S3', packs: 1, quantity: 60, unit: 'pcs', surplus: 15, merchandise_rub: 840, status: 'exact', substitutions: [], explanation: 'exact' },
    ], suppliers: [{ supplier_id: 'S3', merchandise_rub: 1980, delivery_rub: 0, total_rub: 1980 }], merchandise_rub: 1980, delivery_rub: 0, total_rub: 1980 };
    await expect(api.basketQuote(response, [{ request_id: 'milk', text: '12 л молока 3,2%' }, { request_id: 'eggs', text: '45 яиц С1' }])).rejects.toThrow(/P043.*дают 90.*вернул 60/);
  });
  it('normalizes a consistent complete basket and loads the official MOQ tariff', async () => {
    installHttpFixtures(); const api = new HttpProcurementApi({ mode: 'http', baseUrl: 'http://localhost/api/v1' });
    await api.catalog();
    const response = { status: 'optimal', lines: [
      { need_id: 'milk', offer_id: 'P011', supplier_id: 'S3', packs: 12, quantity: 12, unit: 'l', surplus: 0, merchandise_rub: 1140, status: 'exact', substitutions: [], explanation: 'exact' },
      { need_id: 'eggs', offer_id: 'P043', supplier_id: 'S3', packs: 1, quantity: 90, unit: 'pcs', surplus: 45, merchandise_rub: 840, status: 'exact', substitutions: [], explanation: 'exact' },
    ], suppliers: [{ supplier_id: 'S3', merchandise_rub: 1980, delivery_rub: 0, total_rub: 1980 }], merchandise_rub: 1980, delivery_rub: 0, total_rub: 1980 };
    const quote = await api.basketQuote(response, [{ request_id: 'milk', text: '12 л молока 3,2%' }, { request_id: 'eggs', text: '45 яиц С1' }]);
    expect(quote.total_rub).toBe(1980);
    expect(quote.lines[1].surplus_quantity).toBe(45);
    expect(quote.suppliers[0].min_order_rub).toBe(1000);
    expect(quote.suppliers[0].delivery_rub).toBe(0);
  });
  it('sends free-form basket chat to conversation/turn without mock fallback', async () => {
    const api = new HttpProcurementApi({ mode: 'http', baseUrl: 'http://localhost/api/v1' });
    const fetch = vi.fn(async () => new Response(JSON.stringify({ status: 'clarification_required', assistant_message: 'Уточните количество.', context: { items: [], pending_text: 'молоко', history: [] }, basket: null }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    globalThis.fetch = fetch;
    const result = await api.chat({ mode: 'basket', message: 'молоко', conversation_id: 'x', current_needs: [], context: { items: [], pending_text: '', history: [] } });
    expect(result.status).toBe('clarification');
    expect(fetch.mock.calls[0][0]).toMatch(/\/conversation\/turn$/);
    expect(JSON.parse(fetch.mock.calls[0][1].body).context).toBeDefined();
  });

  it('preserves actual backend AI provenance without inventing a model', async () => {
    const api = new HttpProcurementApi({ mode: 'http', baseUrl: 'http://localhost/api/v1' });
    const context = { items: [], pending_text: '30 штук яичек', history: [] };
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      status: 'clarification_required', assistant_message: 'Вы имеете в виду «Яйца»?', context,
      basket: null, provider: 'llm:gemini:gemini-test',
    }), { status: 200 }));
    const response = await api.chat({ mode: 'basket', message: '30 штук яичек', conversation_id: 'provenance', current_needs: [] });
    expect(response.status).toBe('clarification');
    expect(response.provider).toBe('llm:gemini:gemini-test');
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      status: 'no_feasible_basket', assistant_message: 'Нет полного заказа.', context,
      basket: { status: 'no_feasible_basket', reason: 'no_compatible_in_stock_offer', provider: 'rules-fallback' },
    }), { status: 200 }));
    const fallback = await api.chat({ mode: 'basket', message: 'нет в наличии', conversation_id: 'fallback', current_needs: [] });
    expect(fallback.provider).toBe('rules-fallback');
  });

  it('blocks an insecure HTTP API from an HTTPS product page', async () => {
    const fetch = vi.fn(); globalThis.fetch = fetch;
    vi.stubGlobal('window', { location: { protocol: 'https:', href: 'https://autosnab.example/' } });
    const api = new HttpProcurementApi({ mode: 'http', baseUrl: 'http://api.example/api/v1' });
    await expect(api.health()).rejects.toThrow(/Страница открыта по HTTPS/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('splits 12000 independent imports into 500-row chunks and preserves coverage', async () => {
  const api=new HttpProcurementApi({mode:'http',baseUrl:'http://localhost/api/v1'});
  const calls=[];
  globalThis.fetch=vi.fn(async (url,options)=>{
    expect(url).toMatch(/\/batch\/bulk$/);
    const requests=JSON.parse(options.body);calls.push(requests.length);
    return new Response(JSON.stringify({provider:'rules',errors:[],answers:requests.map(r=>({request_id:r.request_id,status:'no_match',offer_id:null,packs:null,quantity:null,unit:'kg',total_rub:null}))}),{status:200});
  });
  const requests=Array.from({length:12000},(_,i)=>({request_id:'test-'+i,text:'750 г масла сливочного 82,5%'}));
  const progress=vi.fn();
  const result=await api.batch(requests,undefined,progress,'rules');
  expect(calls).toEqual(Array(24).fill(500));
  expect(result.answers).toHaveLength(12000);
  expect(result.unsupported_ids).toEqual([]);
  expect(progress).toHaveBeenLastCalledWith(12000,12000);
});
