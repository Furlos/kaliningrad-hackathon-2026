import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalog } from '../src/catalog.mjs';
import { processOne, processBatch } from '../src/batch.mjs';
import { RulesProvider } from '../src/providers/rules-provider.mjs';
import { validateSemanticResponse } from '../src/providers/semantic-model.mjs';
const catalog = await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
const rules = new RulesProvider();
const scenarios=[
  [
    "Сгущённое молоко, 2 л",
    null,
    null
  ],
  [
    "Топлёное молоко, 3 л",
    null,
    null
  ],
  [
    "Пшеничная мука второго сорта, 2 кг",
    null,
    null
  ],
  [
    "Куриные яйца С2, 30 шт.",
    null,
    null
  ],
  [
    "Жёлтые свежие томаты, 3 кг",
    null,
    null
  ],
  [
    "Вяленые томаты, 1 кг",
    null,
    null
  ],
  [
    "Куриные ножки, 4 кг",
    null,
    null
  ],
  [
    "Пастеризованное молоко 3,2%, 5 л, ультрапастеризованное нельзя",
    "P011",
    475
  ],
  [
    "Мука высшего сорта, 4 кг, можно первый сорт",
    "P031",
    268
  ],
  [
    "Яйца С1, 30 шт., можно С0",
    "P042",
    300
  ],
  [
    "Яйца С1, 3 десятка",
    "P042",
    300
  ],
  [
    "Яйца С1, три десятка",
    "P042",
    300
  ],
  [
    "Яйца С1, 405 шт, можно С0",
    null,
    null
  ],
  [
    "Мука пшеничная высшего сорта, 110 кг, можно первый сорт",
    null,
    null
  ]
];
for(const [text,offer,total] of scenarios) test('third audit: '+text,async()=>{
 const result=await processOne({request_id:'audit',text},catalog,rules);
 assert.equal(result.offer_id,offer,JSON.stringify(result));
 assert.equal(result.total_rub,total);
 assert.equal(result.status,offer===null?'no_match':'exact');
});
test('explicit flour grade and egg grade replacements only after exact stock exhaustion',async()=>{
 const depleted=catalog.map(o=>['P031','P032','P033','P041','P042','P043'].includes(o.offer_id)?{...o,stock_packs:0}:o);
 for(const [text,id,total] of [['Мука пшеничная высшего сорта, 4 кг, можно первый сорт','P034',245],['Яйца С1, 30 шт., можно С0','P044',390]]){
  const result=await processOne({request_id:'analog',text},depleted,rules);
  assert.equal(result.status,'analog');
  assert.equal(result.offer_id,id);
  assert.equal(result.total_rub,total);
 }
 const denied=await processOne({request_id:'denied',text:'Яйца С1, 30 шт., С0 нельзя'},depleted,rules);
 assert.equal(denied.status,'no_match');
});
test('rules batch isolates input quantity errors and still rejects duplicates',async()=>{
 const results=await processBatch([{request_id:'a',text:'Молоко сколько-нибудь'},{request_id:'b',text:'Яйца С1, 3 десятка'},{request_id:'c',text:'Рис 2 кг'}],catalog,rules);
 assert.deepEqual(results.map(r=>[r.request_id,r.status,r.offer_id,r.unit]),[['a','no_match',null,'l'],['b','exact','P042','pcs'],['c','exact','P101','kg']]);
 await assert.rejects(()=>processBatch([{request_id:'a',text:'Молоко сколько-нибудь'},{request_id:'a',text:'Рис 2 кг'}],catalog,rules),/Duplicate request_id/);
});
test('model evidence validator accepts explicit grade alternative only',()=>{
 const text='Яйца С1, 30 шт., можно С0';
 const raw={category:'Яйца',categoryEvidence:'Яйца',quantity:30,unit:'pcs',quantityEvidence:'30 шт.',facts:[{key:'grade',value:'C1',mode:'require',evidence:'С1'},{key:'grade',value:'C0',mode:'allow',evidence:'можно С0'}],packQuantity:0,packUnit:'pcs',packEvidence:'',unresolvedConstraints:[]};
 const spec=validateSemanticResponse(raw,{text},'test-model');
 assert.equal(spec.attributes.grade,'C1');assert.deepEqual(spec.allowedSubstitutions.grade,['C0']);
});
