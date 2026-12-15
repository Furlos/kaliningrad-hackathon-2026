import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalog} from '../src/catalog.mjs';
import {processOne} from '../src/batch.mjs';
import {RulesProvider} from '../src/providers/rules-provider.mjs';
import {parseQuantity} from '../src/units.mjs';
const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
const rules=new RulesProvider();
const scenarios=[
  [
    "Яйца куриные С1 варёные, 30 шт.",
    null,
    null
  ],
  [
    "Томаты свежие черри на ветке, 1 кг",
    null,
    null
  ],
  [
    "Масло сливочное 82,5% с чесноком, 1 кг",
    null,
    null
  ],
  [
    "Молоко пастеризованное 3,2% в стеклянной бутылке, 2 л",
    null,
    null
  ],
  [
    "Яйца С1, 2 дюжины",
    "P042",
    300
  ],
  [
    "Мука высшего сорта, 2 с половиной кг",
    "P031",
    268
  ],
  [
    "Сливочное масло 82,5%, полкило",
    "P023",
    480
  ],
  [
    "Яйца С1, 10 шт., С0 не надо",
    "P041",
    110
  ],
  [
    "Мука высшего сорта, 2 кг, первого сорта не надо",
    "P031",
    134
  ]
];
for(const [text,offer,total] of scenarios)test('final audit: '+text,async()=>{
 const actual=await processOne({request_id:'audit',text},catalog,rules);
 assert.equal(actual.offer_id,offer,JSON.stringify(actual));
 assert.equal(actual.total_rub,total);
 assert.equal(actual.status,offer===null?'no_match':'exact');
});
test('quantity colloquialisms preserve dimensions',()=>{
 assert.equal(parseQuantity('Яйца С1, две дюжины').quantityMicros,24000000n);
 assert.equal(parseQuantity('Мука 2 с половиной кг').quantityMicros,2500000n);
 assert.equal(parseQuantity('Масло полкило').quantityMicros,500000n);
 assert.equal(parseQuantity('Молоко в бутылке, 2 л').quantityMicros,2000000n);
});

test('unsupported container material does not swallow demand without punctuation',async()=>{
 const text='Молоко 3,2% пастеризованное в стеклянной бутылке 2 л';
 const quantity=parseQuantity(text);
 assert.equal(quantity.quantityMicros,2000000n);
 assert.equal(quantity.unit,'l');
 const actual=await processOne({request_id:'container',text},catalog,rules);
 assert.equal(actual.status,'no_match');assert.equal(actual.offer_id,null);
 assert.match(actual.explanation,/характеристик/);
});
