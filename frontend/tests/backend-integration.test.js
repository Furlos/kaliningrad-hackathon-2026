import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiServer } from '../../src/server.mjs';
import { loadCatalog } from '../../src/catalog.mjs';
import { RulesProvider } from '../../src/providers/rules-provider.mjs';
import { HttpProcurementApi } from '../src/api/httpApi.ts';

let server;
let api;

beforeAll(async () => {
  const catalog = await loadCatalog(new URL('../../materials/catalog.json', import.meta.url));
  server = createApiServer({ catalog, provider: new RulesProvider() });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  api = new HttpProcurementApi({ mode: 'http', baseUrl: `http://127.0.0.1:${server.address().port}/api/v1` });
});
afterAll(async () => { if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });

describe('real frontend adapter ↔ backend integration', () => {
  it('uses the real conversation route for the 750 g butter control case', async () => {
    const response = await api.chat({ mode: 'single', conversation_id: 'butter', message: '750 г сливочное масло 82,5%', current_needs: [] });
    expect(response.status).toBe('ready');
    expect(response.quote.source).toBe('api');
    expect(response.quote.lines[0].offer.offer_id).toBe('P022');
    expect(response.quote.lines[0].fulfilled_quantity).toBe(1);
    expect(response.quote.lines[0].surplus_quantity).toBe(0.25);
    expect(response.quote.total_rub).toBe(920);
  });


  it('keeps standalone single purchases independent of basket minimums', async () => {
    const response = await api.chat({ mode: 'single', conversation_id: 'milk-single', message: '1 л молоко пастеризованное 3,2%', current_needs: [] });
    expect(response.status).toBe('ready');
    expect(response.quote.lines).toHaveLength(1);
    expect(response.quote.lines[0].offer.offer_id).toBe('P011');
    expect(response.quote.total_rub).toBe(95);
  });

  it('carries context across turns and preserves the other line after an egg quantity edit', async () => {
    const first = await api.chat({ mode: 'basket', conversation_id: 'basket', message: '12 л молока 3,2% пастеризованного и 45 яиц С1', current_needs: [] });
    expect(first.status).toBe('ready');
    expect(first.quote.lines.map((line) => line.offer.offer_id).sort()).toEqual(['P011', 'P043']);
    expect(first.quote.total_rub).toBe(1980);
    const second = await api.chat({ mode: 'basket', conversation_id: 'basket', message: 'измени количество яиц до 90 шт', current_needs: first.updated_needs, context: first.context });
    expect(second.status).toBe('ready');
    expect(second.quote.lines.map((line) => line.offer.offer_id).sort()).toEqual(['P011', 'P043']);
    expect(second.quote.lines.find((line) => line.offer.offer_id === 'P043').requested_quantity).toBe(90);
    expect(second.quote.lines.find((line) => line.offer.offer_id === 'P043').surplus_quantity).toBe(0);
    expect(second.quote.lines.find((line) => line.offer.offer_id === 'P011').requested_quantity).toBe(12);
  });


  it('does not present a partial order when stock cannot cover every line', async () => {
    const response = await api.chat({ mode: 'basket', conversation_id: 'short-stock', message: '1000 л молока пастеризованного 3,2% и 45 яиц С1', current_needs: [] });
    expect(response.status).toBe('no_match');
    expect(response.quote).toBeUndefined();
  });

  it('honors client context after manually removing a line', async () => {
    const first = await api.chat({ mode: 'basket', conversation_id: 'removed-line', message: '12 л молока 3,2% и 45 яиц С1', current_needs: [] });
    expect(first.status).toBe('ready');
    const keptItems = first.context.items.filter((item) => !/яиц/u.test(item.text));
    const currentNeeds = first.updated_needs.filter((need) => !/яиц/u.test(need.original_text ?? need.product));
    const next = await api.chat({ mode: 'basket', conversation_id: 'removed-line', message: 'добавь ещё 3 кг риса длиннозерного', current_needs: currentNeeds,
      context: { ...first.context, items: keptItems } });
    expect(next.status).toBe('ready');
    expect(next.updated_needs).toHaveLength(2);
    expect(next.updated_needs.some((need) => /яиц/u.test(need.original_text ?? need.product))).toBe(false);
  });

  it('starts a new procurement without prior conversation items', async () => {
    const response = await api.chat({ mode: 'basket', conversation_id: 'new-order', message: '5 кг риса длиннозерного', current_needs: [], context: { items: [], pending_text: '', history: [] } });
    expect(response.status).toBe('ready');
    expect(response.updated_needs).toHaveLength(1);
    expect(response.updated_needs[0].original_text).toMatch(/рис/u);
  });

  it('preserves independent quantities and units in a hand-edited basket request', async () => {
    const requests = [{ request_id: 'butter', text: '750 г сливочное масло 82,5%', quantity: 750, unit: 'g' }];
    const response = await api.optimizeBasket(requests);
    expect(response.status).toBe('optimal');
    const quote = await api.basketQuote(response, requests);
    expect(quote.lines[0].need.quantity).toBe(750);
    expect(quote.lines[0].need.unit).toBe('g');
    expect(quote.lines[0].fulfilled_quantity).toBe(1);
    expect(quote.lines[0].surplus_quantity).toBe(0.25);
  });
});
