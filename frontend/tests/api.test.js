import { beforeAll, describe, expect, it } from 'vitest';
import { MockProcurementApi, makeControlQuote } from '../src/api/mockApi.ts';
import { mockCatalog } from '../src/api/mockApi.ts';

beforeAll(() => { globalThis.window = { setTimeout }; });

describe('mock API: prepared and bounded responses', () => {
  const api = new MockProcurementApi();
  it('returns the exact control basket total and P011/P043', async () => {
    const response = await api.chat({ mode: 'basket', message: 'Нужно 12 л пастеризованного молока 3,2% и 45 куриных яиц С1.', conversation_id: 'test', current_needs: [] });
    expect(response.status).toBe('ready');
    expect(response.quote.lines.map((l) => l.offer.offer_id)).toEqual(['P011', 'P043']);
    expect(response.quote.lines.map((l) => l.fulfilled_quantity)).toEqual([12, 90]);
    expect(response.quote.lines.map((l) => l.surplus_quantity)).toEqual([0, 45]);
    expect(response.quote.total_rub).toBe(1980);
    expect(response.quote.suppliers[0].delivery_rub).toBe(0);
  });
  it('retains the rest of the known basket when egg amount changes', async () => {
    const first = makeControlQuote('basket');
    const response = await api.chat({ mode: 'basket', message: 'А если нужно 90 яиц', conversation_id: 'test', current_needs: first.updated_needs, current_quote: first.quote });
    expect(response.status).toBe('ready');
    expect(response.quote.lines[0].offer.offer_id).toBe('P011');
    expect(response.quote.lines[1].need.quantity).toBe(90);
    expect(response.quote.lines[1].surplus_quantity).toBe(0);
  });
  it('does not make a partial basket when combination is not prepared', async () => {
    await expect(api.optimizeBasket([{ request_id: 'x', text: 'неизвестный товар 5 кг' }])).rejects.toThrow('непредусмотренные комбинации');
  });
  it('returns a prepared no-match answer for an official no-match case', async () => {
    const answer = await api.chat({ mode: 'single', message: 'Филе грудки куриное охлажденное 50 кг', conversation_id: 'test', current_needs: [] });
    expect(answer.status).toBe('no_match');
  });
  it('returns clarification instead of guessing when attributes are missing', async () => {
    const answer = await api.chat({ mode: 'single', message: 'молоко', conversation_id: 'test', current_needs: [] });
    expect(answer.status).toBe('clarification');
    expect(answer.assistant_message).toMatch(/объём, жирность/);
  });
  it('keeps unknown chat requests unsupported', async () => {
    const answer = await api.chat({ mode: 'single', message: 'купить экзотическую штуку', conversation_id: 'test', current_needs: [] });
    expect(answer.status).toBe('unsupported');
  });
  it('limits offer comparison to three real catalog offers', async () => {
    const offers = await api.compare({ request_id: 'milk', text: 'молоко', limit: 3 });
    expect(offers.length).toBeLessThanOrEqual(3);
    expect(offers.every((item) => mockCatalog.some((o) => o.offer_id === item.offer.offer_id))).toBe(true);
  });
  it('returns the five official supplier IDs with the tariff schedule', async () => {
    const shops = await api.suppliers();
    expect(shops.map((s) => [s.supplier_id, s.min_order_rub, s.delivery_rub])).toEqual([['S1',600,200],['S2',600,350],['S3',1000,0],['S4',1000,300],['S5',0,0]]);
  });
  it('marks unknown batch requests as unsupported rather than inventing answers', async () => {
    const result = await api.batch([{ request_id: 'made-up', text: 'особый продукт' }]);
    expect(result.answers).toEqual([]);
    expect(result.unsupported_ids).toEqual(['made-up']);
  });
  it('surfaces the explicit API error fixture for retry testing', async () => {
    await expect(api.chat({ mode: 'single', message: 'проверить ошибку API', conversation_id: 'test', current_needs: [] })).rejects.toThrow('Демонстрационная ошибка API');
  });
});
