import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpProcurementApi } from '../src/api/httpApi.ts';
import catalog from '../src/data/catalog.json';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; vi.restoreAllMocks(); });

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
  it('refuses free-form basket assistant parsing that v1 does not provide', async () => {
    const api = new HttpProcurementApi({ mode: 'http', baseUrl: 'http://localhost/api/v1' });
    const result = await api.chat({ mode: 'basket', message: 'добавь ещё два товара', conversation_id: 'x', current_needs: [] });
    expect(result.status).toBe('unsupported');
    expect(result.assistant_message).toMatch(/частичный заказ как полный/);
  });
});
