import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationTurn, splitNaturalLanguageNeeds, positionWord } from '../src/conversation.mjs';
import { loadCatalog } from '../src/catalog.mjs';
import { RulesProvider } from '../src/providers/rules-provider.mjs';
import { extractRequestSemantics } from '../src/products.mjs';
import { parseQuantity } from '../src/units.mjs';

const catalog = await loadCatalog(new URL('../materials/catalog.json', import.meta.url));
const rules = new RulesProvider();

test('one natural-language message splits into several product needs', async () => {
  const phrase = 'Нужно 5 л молока пастеризованного 3,2% и 1 кг риса круглозерного';
  const parts = splitNaturalLanguageNeeds(phrase);
  assert.equal(parts.length, 2);
  const result = await conversationTurn({ message: phrase }, catalog, rules);
  assert.equal(result.status, 'updated');
  assert.equal(result.basket.lines.length, 2);
  assert.equal(result.context.items.length, 2);
});


test('implicit egg units split the required natural-language control request', async () => {
  const phrase = '12 л молока 3,2% пастеризованного и 45 яиц С1';
  const parts = splitNaturalLanguageNeeds(phrase);
  assert.equal(parts.length, 2);
  assert.match(parts[1], /45 шт яиц/u);
  const result = await conversationTurn({ message: phrase }, catalog, rules);
  assert.equal(result.status, 'updated');
  assert.equal(result.basket.total_rub, 1980);
  assert.equal(result.basket.lines.find((line) => line.offer_id === 'P043').quantity, 90);
  assert.equal(result.basket.lines.find((line) => line.offer_id === 'P043').surplus, 45);
});

test('dialog asks about missing item, carries context forward and preserves prior turn', async () => {
  const first = await conversationTurn({ message: 'Нужно 12 л' }, catalog, rules);
  assert.equal(first.status, 'clarification_required');
  assert.match(first.assistant_message, /Уточните товар/);
  const second = await conversationTurn({ message: 'молоко пастеризованное 3,2%', context: first.context }, catalog, rules);
  assert.equal(second.status, 'updated');
  assert.equal(second.context.items.length, 1);
  assert.equal(second.context.history.length, 4);
});

test('quantity edit keeps item identity and characteristics; clarification adds a product constraint', async () => {
  const initial = await conversationTurn({ message: '12 л молоко коровье 3,2%' }, catalog, rules);
  const itemId = initial.context.items[0].request_id;
  const originalText = initial.context.items[0].text;
  const changed = await conversationTurn({ message: 'увеличь количество до 15 л', context: initial.context }, catalog, rules);
  assert.equal(changed.context.items[0].request_id, itemId);
  assert.equal(changed.context.items[0].text, originalText);
  assert.equal(changed.context.items[0].quantity, 15);
  const clarified = await conversationTurn({ message: 'пастеризованное', context: changed.context }, catalog, rules);
  assert.equal(clarified.context.items[0].quantity, 15);
  assert.match(clarified.context.items[0].text, /пастеризованное/);
  assert.equal(clarified.status, 'updated');
});

test('quantity edit in a multi-item turn updates the item named next to the quantity', async () => {
  const initial = await conversationTurn({ message: '12 л молока 3,2% пастеризованного и 45 яиц С1' }, catalog, rules);
  const milk = initial.context.items.find((item) => extractRequestSemantics(item.text).category === 'Молоко');
  const eggs = initial.context.items.find((item) => extractRequestSemantics(item.text).category === 'Яйца');
  const changed = await conversationTurn({ message: 'измени количество яиц до 90 штук, молоко оставь как было', context: initial.context }, catalog, rules);
  assert.equal(changed.context.items.find((item) => item.request_id === milk.request_id).quantity, undefined);
  assert.equal(changed.context.items.find((item) => item.request_id === eggs.request_id).quantity, 90);
  assert.equal(changed.basket.lines.find((line) => line.offer_id === 'P043').surplus, 0);
  assert.equal(changed.context.items.find((item) => item.request_id === milk.request_id).text, milk.text);
});

test('several common list separators preserve every requested item', () => {
  const cases = [
    '2 л молока и 1 кг риса',
    '2 л молока, 1 кг риса',
    '2 л молока; 1 кг риса',
    '2 л молока\n1 кг риса',
    '- 2 л молока\n- 1 кг риса',
  ];
  for (const phrase of cases) assert.equal(splitNaturalLanguageNeeds(phrase).length, 2, phrase);
});

test('ambiguous clarification with multiple lines asks which line to update', async () => {
  const first = await conversationTurn({ message: '2 л молока и 1 кг риса круглозерного' }, catalog, rules);
  const next = await conversationTurn({ message: 'безлактозное', context: first.context }, catalog, rules);
  assert.equal(next.status, 'clarification_required');
  assert.match(next.assistant_message, /К какой позиции/);
});

test('12 independent challenge phrases preserve category, quantity and unit across joined needs', () => {
  const cases = [
    ['4 л молока и 2 кг риса', [['Молоко','l'],['Рис','kg']]],
    ['Яйцо куриное С1 45 шт, томаты сливка свежие 3 кг', [['Яйца','pcs'],['Томаты','kg']]],
    ['Мука пшеничная в/с 8 кг; масло подсолнечное рафинированное 5 л', [['Мука','kg'],['Масло растительное','l']]],
    ['Куриная грудка охлажденная 6 кг и сливки молочные 33% 2 л', [['Курица','kg'],['Сливки','l']]],
    ['Сливки молочные 10% 3 л, сыр моцарелла для пиццы 4 кг', [['Сливки','l'],['Сыр','kg']]],
    ['Рис круглозерный 6 кг и масло сливочное 82,5% 2 кг', [['Рис','kg'],['Масло сливочное','kg']]],
    ['Яйцо куриное С0 90 штук и молоко безлактозное 2 л', [['Яйца','pcs'],['Молоко','l']]],
    ['Томаты черри свежие 4 кг плюс мука ржаная 3 кг', [['Томаты','kg'],['Мука','kg']]],
    ['Куриное бедро замороженное 5 кг и растительные сливки 2 л', [['Курица','kg'],['Сливки','l']]],
    ['Сыр сулугуни 2 кг и рис длиннозерный пропаренный 3 кг', [['Сыр','kg'],['Рис','kg']]],
    ['Масло сливочное монолит 82,5% 1 кг и яйцо перепелиное 30 штук', [['Масло сливочное','kg'],['Яйца','pcs']]],
    ['Оливковое нерафинированное масло 1 л, помидоры круглые свежие 2 кг', [['Масло растительное','l'],['Томаты','kg']]],
  ];
  for (const [phrase, expected] of cases) {
    const parts = splitNaturalLanguageNeeds(phrase);
    assert.equal(parts.length, expected.length, phrase);
    assert.deepEqual(parts.map((part) => [extractRequestSemantics(part).category, parseQuantity(part).unit]), expected, phrase);
  }
});

test('default conversation uses mandatory single-item rules, not supplier minimums', async () => {
  for (const [message,id,total] of [
    ['Масло 82,5%, 181 г','P021',378],
    ['Яйца С1, 5 шт.','P041',110],
    ['Томаты черри, 250 г','P054',99],
    ['Масло 82,5%, 750 г','P022',920],
  ]) {
    const turn=await conversationTurn({message},catalog,rules);
    assert.equal(turn.calculation_mode,'single');
    assert.equal(turn.status,'updated');
    assert.equal(turn.single_quote.offer_id,id);
    assert.equal(turn.single_quote.total_rub,total);
    assert.equal(turn.basket.total_rub,total);
    assert.equal(turn.basket.delivery_rub,0);
  }
});
test('explicit one-line basket retains supplier tariff constraints',async()=>{
  const result=await conversationTurn({message:'Яйца С1, 5 шт.',mode:'basket'},catalog,rules);
  assert.equal(result.calculation_mode,'basket');
  assert.equal(result.status,'no_feasible_basket');
  assert.equal(result.single_quote,undefined);
});
test('single-mode quantity edit reuses validated requirements',async()=>{
  let calls=0;
  const provider={extract:async request=>{calls++;return rules.extract(request)}};
  const first=await conversationTurn({message:'Масло 82,5%, 181 г'},catalog,provider);
  const next=await conversationTurn({message:'давай 750 г',context:first.context},catalog,provider);
  assert.equal(calls,1);
  assert.equal(next.calculation_mode,'single');
  assert.equal(next.single_quote.offer_id,'P022');
  assert.equal(next.single_quote.total_rub,920);
});

test('Russian position count inflection', () => {
  for (const [count, word] of [[1,'позиция'],[2,'позиции'],[4,'позиции'],[5,'позиций'],
    [11,'позиций'],[21,'позиция'],[22,'позиции'],[111,'позиций']]) {
    assert.equal(positionWord(count), word, String(count));
  }
});

test('delete and undo replay authenticated specifications without another inference', async () => {
  let calls = 0;
  const provider = {
    async extractMany(requests) {
      calls++;
      return Promise.all(requests.map(async request => ({ ...await rules.extract(request), source: 'llm:cloudru:qwen/qwen3.7-flash' })));
    },
    async extract(request) { return (await this.extractMany([request]))[0]; },
  };
  let result = await conversationTurn({ message: '12 л молока 3,2% пастеризованного и 45 яиц С1' }, catalog, provider);
  const original = result.basket.total_rub;
  assert.equal(calls, 1);
  assert.equal(result.context.resolved_specs.length, 2);
  for (const message of ['Удали яйца','Отмени последнее действие','Удали яйца','Отмени последнее действие']) {
    const context = JSON.parse(JSON.stringify(result.context));
    result = await conversationTurn({ message, context }, catalog, provider);
    assert.equal(result.status, 'updated');
    assert.equal(calls, 1, message);
    if (message.startsWith('Отмени')) assert.equal(result.basket.total_rub, original);
  }
});

test('tampered replay tokens cannot change validated requirements or trigger an inference', async () => {
  const first = await conversationTurn({ message: '12 л молока 3,2% и 45 яиц С1' }, catalog, rules);
  const removed = await conversationTurn({ message: 'Удали яйца', context: first.context }, catalog, rules);
  const context = structuredClone(removed.context);
  context.resolved_specs = context.resolved_specs.map(token => 'A' + token.slice(1));
  const forbidden = { async extract() { throw new Error('external inference forbidden'); },
    async extractMany() { throw new Error('external inference forbidden'); } };
  const restored = await conversationTurn({ message: 'Отмени', context }, catalog, forbidden);
  assert.equal(restored.context.items.length, 2);
  assert.match(restored.assistant_message, /резервный разбор/);
  assert.equal(restored.basket.total_rub, first.basket.total_rub);
});
test('single-mode unavailable variant returns no_match, not generic product',async()=>{
  const result=await conversationTurn({message:'Сыр чеддер, 2 кг'},catalog,rules);
  assert.equal(result.calculation_mode,'single');
  assert.equal(result.single_quote.status,'no_match');
  assert.equal(result.single_quote.offer_id,null);
  assert.equal(result.single_quote.requested_quantity,2);
});


test('chat removes a named basket item and undo restores the exact previous basket', async () => {
  const initial = await conversationTurn({ message: '12 л молока 3,2% пастеризованного и 45 яиц С1' }, catalog, rules);
  const milk = initial.context.items.find((item) => extractRequestSemantics(item.text).category === 'Молоко');
  const removed = await conversationTurn({ message: 'удали яйца из корзины', context: initial.context }, catalog, rules);
  assert.equal(removed.status, 'updated');
  assert.equal(removed.context.items.length, 1);
  assert.equal(removed.context.items[0].request_id, milk.request_id);
  assert.match(removed.assistant_message, /Удалил .* из корзины/);
  const restored = await conversationTurn({ message: 'отмени последнее действие', context: removed.context }, catalog, rules);
  assert.equal(restored.status, 'updated');
  assert.equal(restored.context.items.length, 2);
  assert.deepEqual(restored.context.items.map((item) => item.request_id), initial.context.items.map((item) => item.request_id));
  assert.equal(restored.basket.lines.length, 2);
});

test('undo reverses a new item and empty deletion returns an empty-state result', async () => {
  const initial = await conversationTurn({ message: '1 л пастеризованного молока 3,2%' }, catalog, rules);
  const removed = await conversationTurn({ message: 'убери молоко', context: initial.context }, catalog, rules);
  assert.equal(removed.calculation_mode, 'empty');
  assert.equal(removed.context.items.length, 0);
  const restored = await conversationTurn({ message: 'отмени', context: removed.context }, catalog, rules);
  assert.equal(restored.calculation_mode, 'single');
  assert.equal(restored.context.items.length, 1);
  assert.equal(restored.single_quote.status, 'exact');
  assert.equal(restored.single_quote.total_rub, 95);
});

test('delete asks which item when multiple needs share a category', async () => {
  const initial = await conversationTurn({ message: '1 кг риса круглозерного и 2 кг риса длиннозерного' }, catalog, rules);
  const result = await conversationTurn({ message: 'удали рис', context: initial.context }, catalog, rules);
  assert.equal(result.status, 'clarification_required');
  assert.match(result.assistant_message, /какую именно позицию удалить/i);
  assert.equal(result.context.items.length, 2);
});

test('undo without a prior action keeps the current context and explains there is nothing to undo', async () => {
  const result = await conversationTurn({ message: 'отмени последнее действие' }, catalog, rules);
  assert.equal(result.status, 'updated');
  assert.equal(result.calculation_mode, 'empty');
  assert.match(result.assistant_message, /Нечего отменять/);
});

