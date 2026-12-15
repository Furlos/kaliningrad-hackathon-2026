import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalog } from '../src/catalog.mjs';
import { processOne } from '../src/batch.mjs';
import { RulesProvider } from '../src/providers/rules-provider.mjs';
const catalog = await loadCatalog(new URL('../materials/catalog.json', import.meta.url));
const rules = new RulesProvider();
const scenarios = [
  [
    "Молоко стерилизованное 3,2%, 3 л",
    null
  ],
  [
    "Молоко шоколадное 2 л",
    null
  ],
  [
    "Молоко сгущенное, 2 л",
    null
  ],
  [
    "Коровье молоко без сахара 1 л",
    null
  ],
  [
    "Сливочное масло шоколадное 1 кг",
    null
  ],
  [
    "Пшеничная мука второй сорт 3 кг",
    null
  ],
  [
    "Куриные яйца С2 10 шт",
    null
  ],
  [
    "Куриные яйца высшей категории 10 шт",
    null
  ],
  [
    "Томаты вяленые 1 кг",
    null
  ],
  [
    "Томаты зеленые 1 кг",
    null
  ],
  [
    "Куриное филе копченое 2 кг",
    null
  ],
  [
    "Куриная грудка с кожей 2 кг",
    null
  ],
  [
    "Сливки сухие 1 л",
    null
  ],
  [
    "Сыр эмменталь 2 кг",
    null
  ],
  [
    "Моцарелла копченая 1 кг",
    null
  ],
  [
    "Масло тыквенное 1 л",
    null
  ],
  [
    "Рис для суши 3 кг",
    null
  ],
  [
    "Рис жасмин 3 кг",
    null
  ],
  [
    "Молоко пастеризованное 2,5%, 31 л, можно 3,2%",
    null
  ],
  [
    "Сливки 20%, 31 л, можно 33%",
    null
  ],
  [
    "Масло сливочное 82,5% 1 кг, спред нельзя",
    "P022"
  ],
  [
    "Рис круглозерный, 2 кг",
    "P101"
  ],
  [
    "Перепелиные яйца 21 шт",
    "P045"
  ],
  [
    "Моцарелла для пиццы 2 кг",
    "P082"
  ],
  [
    "Сыр тильзитер 2 кг",
    null
  ],
  [
    "Рис краснодарский 2 кг",
    null
  ]
];
for(const [text,expected] of scenarios) test('second audit: '+text,async()=>{
  const actual = await processOne({request_id:'fresh',text},catalog,rules);
  assert.equal(actual.offer_id,expected,JSON.stringify(actual));
  if(expected===null){assert.equal(actual.status,'no_match');assert.equal(actual.total_rub,null);}
  else assert.equal(actual.status,'exact');
});
