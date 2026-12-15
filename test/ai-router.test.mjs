import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoutedProvider } from '../src/providers/openai-compatible-provider.mjs';
import { RoutedProvider } from '../src/providers/routed-provider.mjs';
import { RulesProvider } from '../src/providers/rules-provider.mjs';
import { loadCatalog } from '../src/catalog.mjs';
import { optimizeBasket } from '../src/service.mjs';
import { conversationTurn } from '../src/conversation.mjs';

const milk = { text: '12 л молока пастеризованного 3,2%' };
const eggs = { text: '45 шт яиц куриных С1' };
const raw = (category, quantity, unit, attributes = {}) => ({ category, quantity, unit, attributes, negativeAttributes: {}, allowedSubstitutions: {}, unresolvedConstraints: [] });
const milkRaw = raw('Молоко', 12, 'l');
const eggsRaw = raw('Яйца', 45, 'pcs');
const reply = (object, model = 'mock-model') => new Response(JSON.stringify({ model, choices: [{ message: { content: JSON.stringify(object) } }] }), { status: 200 });
const env = { GROQ_API_KEY: 'test-groq-secret', GEMINI_API_KEY: 'test-gemini-secret' };

test('router without keys really uses deterministic rules and exposes no secret', async () => {
  const router = createRoutedProvider({});
  assert.equal(router.status().configured, 0);
  const spec = await router.extract(milk);
  assert.equal(spec.source, 'rules-fallback');
  assert.equal(spec.providerError, 'no_configured_provider');
  assert.equal(spec.quantityMicros, 12_000_000n);
});

test('one multi-item upstream call, 429 failover, cached repeat and no catalog or secret leakage', async (t) => {
  const old = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body, auth: options.headers.authorization });
    if (url.includes('api.groq.com')) return new Response('', { status: 429, headers: { 'retry-after': '60' } });
    return reply({ items: [milkRaw, eggsRaw] }, 'gemini-test');
  };
  t.after(() => { globalThis.fetch = old; });
  const router = createRoutedProvider(env);
  const result = await router.extractMany([milk, eggs, milk]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].auth, 'Bearer test-groq-secret');
  assert.equal(calls[1].auth, 'Bearer test-gemini-secret');
  assert.deepEqual(JSON.parse(calls[1].body.messages[1].content), [milk.text, eggs.text]);
  assert.ok(result.every((item) => item.source === 'llm:gemini:gemini-test'));
  assert.equal(result[1].attributes.grade, 'C1');
  assert.ok(!JSON.stringify(calls.map((x) => x.body)).includes('P043'));
  assert.ok(!JSON.stringify(router.status()).includes('secret'));
  const repeat = await router.extractMany([eggs, milk]);
  assert.ok(repeat.every((item) => item.source.startsWith('llm-cache:gemini:')));
  assert.equal(calls.length, 2);
});

test('invalid semantic extraction falls back instead of changing quantity', async (t) => {
  const old = globalThis.fetch;
  globalThis.fetch = async () => reply({ ...milkRaw, quantity: 999 });
  t.after(() => { globalThis.fetch = old; });
  const spec = await createRoutedProvider(env).extract(milk);
  assert.equal(spec.source, 'rules-fallback');
  assert.equal(spec.quantityMicros, 12_000_000n);
});

test('identical concurrent requests coalesce and request caps are enforced', async () => {
  let now = 100_000, count = 0;
  const rules = new RulesProvider();
  const provider = { model: 'test-model', async extractBatch(requests) {
    count++;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return Promise.all(requests.map((r) => rules.extract(r)));
  } };
  const router = new RoutedProvider([{ name: 'groq', provider, rpm: 1, rpd: 2 }], { now: () => now, cacheTtlMs: 1 });
  await Promise.all([router.extract(milk), router.extract(milk)]);
  assert.equal(count, 1);
  assert.equal((await router.extract(eggs)).source, 'rules-fallback');
  now += 60_001;
  assert.equal((await router.extract(eggs)).source, 'llm:groq:test-model');
  now += 60_001;
  assert.equal((await router.extract(milk)).source, 'rules-fallback');
  assert.equal(count, 2);
});

test('unsupported categories are never silently selected; AI can ask for confirmation', async (t) => {
  const old = globalThis.fetch;
  globalThis.fetch = async () => reply(raw('Яйца', 30, 'pcs'));
  t.after(() => { globalThis.fetch = old; });
  const router = createRoutedProvider({ GROQ_API_KEY: 'test-secret' });
  const request = { text: 'Нужно 30 штук яичек' };
  const spec = await router.extract(request);
  assert.equal(spec.category, null);
  assert.equal(spec.suggestedCategory, 'Яйца');
  const catalog = await loadCatalog(new URL('../materials/catalog.json', import.meta.url));
  const result = await conversationTurn({ message: request.text }, catalog, router);
  assert.equal(result.status, 'clarification_required');
  assert.equal(result.context.items.length, 0);
  assert.match(result.assistant_message, /Яйца/);
  assert.match(result.provider, /^llm-cache:groq:/);
});

test('real deterministic basket with mock extraction preserves the official control total', async (t) => {
  const old = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return reply({ items: [milkRaw, eggsRaw] }); };
  t.after(() => { globalThis.fetch = old; });
  const router = createRoutedProvider({ GROQ_API_KEY: 'test-secret' });
  const catalog = await loadCatalog(new URL('../materials/catalog.json', import.meta.url));
  const basket = await optimizeBasket([{ ...milk, request_id: 'm' }, { ...eggs, request_id: 'e' }], catalog, router);
  assert.equal(calls, 1);
  assert.equal(basket.total_rub, 1980);
  assert.equal(basket.lines.find((l) => l.offer_id === 'P043').quantity, 90);
  assert.match(basket.provider, /^llm:groq:/);
});

test('native Cloudflare REST extracts a compact object and preserves deterministic attributes', async (t) => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    assert.match(url, /\/ai\/run\/@cf\/meta\/llama/);
    const payload = JSON.parse(opts.body);
    assert.ok(payload.response_format.json_schema.required.includes('facts'));
    assert.ok(payload.response_format.json_schema.required.includes('packEvidence'));
    assert.ok(!JSON.stringify(payload).includes('P012'));
    return new Response(JSON.stringify({success:true,result:{response:full('Молоко',12,'l','молока','12 л', [{key:'fatPercent',value:'3.2',mode:'require',evidence:'3,2%'}])}}), {status:200});
  };
  t.after(() => { globalThis.fetch = original; });
  const router = createRoutedProvider({AI_ROUTER_ORDER:'cloudflare',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),
    CLOUDFLARE_API_TOKEN:'test-only',CLOUDFLARE_MODEL:'@cf/meta/llama-3.3-70b-instruct-fp8-fast'});
  const spec = await router.extract(milk);
  assert.match(spec.source, /^llm:cloudflare:/);
  assert.equal(spec.attributes.fatPercent, 3.2);
  assert.equal(router.status().routes[0].last_result, 'success');
});

test('native Cloudflare errors are reported without token or response body', async (t) => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({success:false,errors:[{code:10000,message:'secret'}]}),{status:403});
  t.after(() => { globalThis.fetch = original; });
  const router = createRoutedProvider({AI_ROUTER_ORDER:'cloudflare',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),
    CLOUDFLARE_API_TOKEN:'test-only',CLOUDFLARE_MODEL:'@cf/meta/llama-3.3-70b-instruct-fp8-fast'});
  assert.equal((await router.extract(milk)).source, 'rules-fallback');
  assert.equal(router.status().routes[0].last_result, 'http_403_cf_10000');
  assert.ok(!JSON.stringify(router.status()).includes('secret'));
});

test('colloquial kilo is a supported mass unit', async () => {
  const spec = await new RulesProvider().extract({text:'10 кило курицы'});
  assert.equal(spec.quantityMicros, 10_000_000n);
  assert.equal(spec.unit, 'kg');
});


test('Cloudflare compact extraction cannot remove fat or package constraints', async (t) => {
  const original=globalThis.fetch;
  globalThis.fetch=async()=>new Response(JSON.stringify({success:true,result:{response:full('Масло сливочное',10,'kg','масло сливочноле','10 кг',[{key:'fatPercent',value:'82.5',mode:'require',evidence:'82 5'}],180,'g','пачками 180 грам')}}),{status:200});
  t.after(()=>{globalThis.fetch=original});
  const router=createRoutedProvider({AI_ROUTER_ORDER:'cloudflare',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),
    CLOUDFLARE_API_TOKEN:'test-only',CLOUDFLARE_MODEL:'@cf/meta/llama-3.3-70b-instruct-fp8-fast'});
  const text='масло сливочноле 82 5 10 кг пачками 180 грам';
  const spec=await router.extract({text});
  assert.match(spec.source,/^llm:cloudflare:/);
  assert.equal(spec.attributes.fatPercent,82.5);
  assert.equal(spec.packConstraint.quantityMicros,180_000n);
  const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
  const result=await conversationTurn({message:text},catalog,router);
  assert.equal(result.status,'no_feasible_basket');
  assert.match(result.assistant_message,/7,2 кг/);
});

function full(category,quantity,unit,categoryEvidence,quantityEvidence,facts=[],packQuantity=0,packUnit='kg',packEvidence=''){
 return {category,quantity,unit,categoryEvidence,quantityEvidence,facts,packQuantity,packUnit,packEvidence,unresolvedConstraints:[]};
}
test('Cloudflare full extraction understands spoken quantities and preserves explicit exclusions',async t=>{
 const old=globalThis.fetch;
 globalThis.fetch=async()=>new Response(JSON.stringify({success:true,result:{response:full('Курица',3.5,'kg','филе куриной грудки','три с половиной килограмма',[
  {key:'cut',value:'breast',mode:'require',evidence:'грудки'},
  {key:'cut',value:'thigh',mode:'exclude',evidence:'бедро не подходит'},
  {key:'state',value:'chilled',mode:'require',evidence:'охлажденного'}
 ])}}),{status:200});
 t.after(()=>globalThis.fetch=old);
 const router=createRoutedProvider({AI_ROUTER_ORDER:'cloudflare',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'test-only',CLOUDFLARE_MODEL:'@cf/meta/llama-3.3-70b-instruct-fp8-fast'});
 const spec=await router.extract({text:'Три с половиной килограмма охлажденного филе куриной грудки; бедро не подходит.'});
 assert.match(spec.source,/^llm:cloudflare:/);
 assert.equal(spec.quantityMicros,3500000n);
 assert.equal(spec.attributes.cut,'breast');
 assert.deepEqual(spec.negativeAttributes.cut,['thigh']);
});

test('semantic batch distinguishes actual LLM, fallback and malformed quantity',async t=>{
 const old=globalThis.fetch;
 globalThis.fetch=async()=>new Response(JSON.stringify({success:true,result:{response:{items:[
  full('Молоко',12,'l','молока','12 л',[{key:'fatPercent',value:'3.2',mode:'require',evidence:'3,2%'}]),
  full('Курица',1,'kg','грудка','1 кг',[]),
  full('Масло сливочное',3,'kg','масло','3 кг',[])
 ]}}}),{status:200});
 t.after(()=>globalThis.fetch=old);
 const router=createRoutedProvider({AI_ROUTER_ORDER:'cloudflare',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'test-only',CLOUDFLARE_MODEL:'@cf/meta/llama-3.3-70b-instruct-fp8-fast'});
 const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
 const {semanticBatch}=await import('../src/service.mjs');
 const result=await semanticBatch([{request_id:'a',text:milk.text},{request_id:'b',text:'1 кг грудка, без заморозки'},{request_id:'c',text:'масло без количества'}],catalog,router);
 assert.equal(result.answers.length,2);
 assert.equal(result.errors[0].request_id,'c');
 assert.match(result.provenance[0].source,/^llm:cloudflare:/);
 assert.equal(result.provenance[2].source,'rules-fallback');
});
test('chat preserves a semicolon introducing an exclusion instead of treating it as another line',async()=>{
 const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
 const result=await conversationTurn({message:'5 кг сливочного масла 82,5%; спред не нужен'},catalog,new RulesProvider());
 assert.equal(result.status,'updated');
 assert.equal(result.context.items.length,1);
 assert.ok(['P022','P023','P021'].includes(result.basket.lines[0].offer_id));
});

test('negative compound object phrase cannot turn turkey into chicken or require breast',async()=>{
 const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
 const {quoteOne}=await import('../src/service.mjs');
 const quote=await quoteOne({request_id:'turkey',text:'3,2 кг охлажденного филе индейки, куриную грудку не брать.'},catalog,new RulesProvider());
 assert.equal(quote.offer_id,'P065');
 assert.equal(quote.total_rub,1960);
});


test('conditional replacement verbs and prohibitions are interpreted consistently',async()=>{
 const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
 const {quoteOne}=await import('../src/service.mjs');
 const rules=new RulesProvider();
 const positive=[
  '33 кг охлажденного филе грудки курицы; если охлажденного не хватает, допускается замороженное филе грудки. Бедро исключить.',
  '33 кг охлажденной куриной грудки; замороженная допустима при нехватке охлажденной.',
  '33 кг охлажденной куриной грудки; при недостатке разрешается замороженная.',
  '33 кг охлажденной куриной грудки; замороженное допускается только при нехватке.'
 ];
 for(const [i,text] of positive.entries()){
  const spec=await rules.extract({text});assert.equal(spec.attributes.state,'chilled',text);assert.deepEqual(spec.allowedSubstitutions.state,['frozen'],text);
  const a=await quoteOne({request_id:'permission-'+i,text},catalog,rules);assert.equal(a.status,'analog',text);assert.equal(a.offer_id,'P063',text);assert.equal(a.total_rub,10500,text);
 }
 for(const [i,text] of [
  '33 кг охлажденной куриной грудки; замороженная не допускается.',
  '33 кг охлажденной куриной грудки; не допускается замороженная.',
  '33 кг охлажденной куриной грудки; замороженная запрещена.',
  '33 кг охлажденной куриной грудки; замороженная не разрешается.'
 ].entries()){
  const a=await quoteOne({request_id:'prohibition-'+i,text},catalog,rules);
  assert.equal(a.status,'no_match',text);
 }
 const tomatoes=await quoteOne({request_id:'tomatoes',text:'38 кг свежих сливовидных томатов; если не хватает, допускаются свежие круглые.'},catalog,rules);
 assert.equal(tomatoes.status,'analog');assert.equal(tomatoes.offer_id,'P053');assert.equal(tomatoes.total_rub,5520);
});
test('full Cloudflare evidence accepts explicit conditional replacement and reports invalid extraction safely',async t=>{
 const old=globalThis.fetch;
 const text='33 кг охлажденного филе грудки курицы; если охлажденного не хватает, допускается замороженное филе грудки. Бедро исключить.';
 let malformed=false;
 globalThis.fetch=async()=>new Response(JSON.stringify({success:true,result:{response:full('Курица',malformed?99:33,'kg','грудки курицы','33 кг',[
  {key:'cut',value:'breast',mode:'require',evidence:'грудки'},
  {key:'state',value:'chilled',mode:'require',evidence:'охлажденного'},
  {key:'state',value:'frozen',mode:'allow',evidence:'допускается замороженное'},
  {key:'cut',value:'thigh',mode:'exclude',evidence:'Бедро исключить'}
 ])}}),{status:200});
 t.after(()=>globalThis.fetch=old);
 const env={AI_ROUTER_ORDER:'cloudflare',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'test-only',CLOUDFLARE_MODEL:'@cf/meta/llama-3.3-70b-instruct-fp8-fast'};
 const router=createRoutedProvider(env);
 const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
 const {quoteOne}=await import('../src/service.mjs');
 const a=await quoteOne({request_id:'a',text},catalog,router);assert.match(a.provider,/^llm:cloudflare:/);assert.equal(a.status,'analog');assert.equal(a.total_rub,10500);
 malformed=true;const badRouter=createRoutedProvider(env);
 const b=await quoteOne({request_id:'b',text},catalog,badRouter);assert.equal(b.provider,'rules-fallback');assert.equal(b.status,'analog');
 assert.deepEqual(badRouter.status().routes[0].last_rejections,{quantity_or_unit:1});
 assert.ok(!JSON.stringify(badRouter.status()).includes('test-only'));
});

test('Cloudflare safely canonicalizes numeric strings and Russian unit aliases, but rejects mismatches',async t=>{
 const old=globalThis.fetch;
 t.after(()=>{globalThis.fetch=old});
 const text='750 г сливочного масла 82,5%';
 const sample=full('Масло сливочное','750','г','сливочного масла','750 г',[{key:'fatPercent',value:'82.5',mode:'require',evidence:'82,5%'}],'0','кг','');
 globalThis.fetch=async()=>new Response(JSON.stringify({success:true,result:{response:sample}}),{status:200});
 const router=createRoutedProvider({AI_ROUTER_ORDER:'cloudflare',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'test-only',CLOUDFLARE_MODEL:'@cf/meta/llama-3.3-70b-instruct-fp8-fast'});
 const spec=await router.extract({text});
 assert.match(spec.source,/^llm:cloudflare:/);
 assert.equal(spec.quantityMicros,750000n);
 assert.equal(spec.unit,'kg');
 globalThis.fetch=async()=>new Response(JSON.stringify({success:true,result:{response:{...sample,quantity:'751'}}}),{status:200});
 const bad=createRoutedProvider({AI_ROUTER_ORDER:'cloudflare',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'test-only',CLOUDFLARE_MODEL:'@cf/meta/llama-3.3-70b-instruct-fp8-fast'});
 const fallback=await bad.extract({text});
 assert.equal(fallback.source,'rules-fallback');
 assert.equal(fallback.quantityMicros,750000n);
});

test('model cannot turn total demand into mandatory packaging',async()=>{
 const {validateSemanticResponse}=await import('../src/providers/semantic-model.mjs');
 const text='750 г сливочного масла 82,5%';
 const sample=full('Масло сливочное',750,'g','сливочного масла','750 г',[{key:'fatPercent',value:'82.5',mode:'require',evidence:'82,5%'}],750,'g','750 г');
 assert.throws(()=>validateSemanticResponse(sample,{text},'test-model'),/Packaging/);
 const explicit=text+' в пачках по 180 г';
 const valid={...sample,packQuantity:180,packEvidence:'в пачках по 180 г'};
 assert.equal(validateSemanticResponse(valid,{text:explicit},'test-model').packConstraint.quantityMicros,180000n);
 assert.throws(()=>validateSemanticResponse({...valid,packEvidence:'180 г'},{text:explicit},'test-model'),/Packaging/);
 assert.equal(validateSemanticResponse({...valid,packQuantity:0,packEvidence:''},{text:explicit},'test-model').packConstraint.quantityMicros,180000n);
});
