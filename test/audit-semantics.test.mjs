import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalog } from '../src/catalog.mjs';
import { processOne } from '../src/batch.mjs';
import { RulesProvider } from '../src/providers/rules-provider.mjs';
import { extractRequestSemantics } from '../src/products.mjs';
import { validateSemanticResponse } from '../src/providers/semantic-model.mjs';
const catalog = await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
const rules = new RulesProvider();
const scenarios = [
 ['Козье молоко 3,2%, 2 л','no_match',null,null],
 ['Пастеризованное молоко 3,2%, 31 л, можно ультрапастеризованное','analog','P013',2821],
 ['Масло 82,5%, 13 кг, можно 72,5%','analog','P024',9230],
 ['Масло 82,5%, 2 кг, можно 72,5%','exact','P022',1840],
 ['Сливочное масло 82,5% без соли, 1 кг','no_match',null,null],
 ['Миндальная мука, 2 кг','no_match',null,null],
 ['Утиные яйца, 12 шт.','no_match',null,null],
 ['Куриные крылья, 4 кг','no_match',null,null],
 ['Сыр чеддер, 2 кг','no_match',null,null],
 ['Рис басмати, 2 кг','no_match',null,null],
 ['Моцарела для пиццы, 3 кг','exact','P081',2070],
 ['Масло 82,5%, 13 кг','no_match',null,null],
 ['Масло 82,5%, 13 кг, нельзя 72,5%','no_match',null,null],
 ['Пастеризованное молоко 3,2%, 31 л, нельзя ультрапастеризованное','no_match',null,null],
 ['Мука кокосовая 2 кг','no_match',null,null],
 ['Гусиные яйца 12 шт.','no_match',null,null],
 ['Сыр пармезан 2 кг','no_match',null,null],
 ['Подсолнечное масло рафинированное 1 л','exact','P091',130],
];
for (const [text,status,id,total] of scenarios) test('audit regression: '+text,async()=>{
 const actual=await processOne({request_id:'audit',text},catalog,rules);
 assert.equal(actual.status,status,JSON.stringify(actual));
 assert.equal(actual.offer_id,id);
 assert.equal(actual.total_rub,total);
});
test('explicit numeric allowance reaches semantic validator without relaxing exact requirements',()=>{
 const text='Масло 82,5%, 13 кг, можно 72,5%';
 const local=extractRequestSemantics(text);
 assert.equal(local.attributes.fatPercent,82.5);
 assert.deepEqual(local.allowedSubstitutions.fatPercent,[72.5]);
 const spec=validateSemanticResponse({category:'Масло сливочное',categoryEvidence:'Масло',quantity:13,unit:'kg',quantityEvidence:'13 кг',facts:[{key:'fatPercent',value:'82.5',mode:'require',evidence:'82,5%'},{key:'fatPercent',value:'72.5',mode:'allow',evidence:'можно 72,5%'}],packQuantity:0,packUnit:'kg',packEvidence:'',unresolvedConstraints:[]},{text},'test-model');
 assert.deepEqual(spec.allowedSubstitutions.fatPercent,[72.5]);
});
