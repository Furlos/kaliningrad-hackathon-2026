import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalog } from '../src/catalog.mjs';
import { createApiServer } from '../src/server.mjs';
import { bulkBatch } from '../src/service.mjs';
const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
test('massive deterministic import: 12000 rows, all expected results, no external inference', async ()=>{
  const templates=[
    ['масло сливочноле 82 5 10 кг пачками 180 грам',null,null,'no_match'],
    ['масло сливочное 82 5 5 кг в пачках по 180 г','P021',5292,'exact'],
    ['750 г сливочного масла 82,5%','P022',920,'exact'],
    ['12 л молока 3,2% пастеризованного','P012',1056,'exact'],
    ['Филе куриной грудки охлажденное 25 кг, можно замороженное','P063',7500,'analog'],
    ['2 л молока коровьего безлактозного 3,2%',null,null,'no_match'],
  ];
  const started=performance.now();const ids=new Set();
  for(let offset=0;offset<12000;offset+=500){
    const rows=Array.from({length:500},(_,i)=>({request_id:'bulk-'+(offset+i),text:templates[(offset+i)%templates.length][0]}));
    const result=await bulkBatch(rows,catalog);
    assert.equal(result.errors.length,0);
    assert.equal(result.provider,'rules');
    assert.equal(result.answers.length,500);
    for(let i=0;i<500;i++){
      const expected=templates[(offset+i)%templates.length];const actual=result.answers[i];
      assert.equal(actual.request_id,rows[i].request_id);assert.ok(!ids.has(actual.request_id));ids.add(actual.request_id);
      assert.equal(actual.offer_id,expected[1]);assert.equal(actual.total_rub,expected[2]);assert.equal(actual.status,expected[3]);
    }
  }
  assert.equal(ids.size,12000);
  console.log('Bulk deterministic 12000/12000 verified; elapsed_ms='+Math.round(performance.now()-started));
});
test('bulk route preserves chat quota, per-row errors and 500-row maximum',async t=>{
  const server=createApiServer({catalog,provider:{extract(){throw Error('LLM must not be used by bulk');}},rateLimits:{aiUnitsPerMinute:1,globalAiUnitsPerMinute:1}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port+'/api/v1';
  const post=rows=>fetch(base+'/batch/bulk',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(rows)});
  for(let n=0;n<2;n++){
    const response=await post([{request_id:'ok',text:'750 г сливочного масла 82,5%'},{request_id:'bad',text:'молоко без количества'}]);
    assert.equal(response.status,200);const result=await response.json();assert.equal(result.answers[0].offer_id,'P022');assert.equal(result.errors[0].request_id,'bad');
  }
  const tooMany=await post(Array.from({length:501},(_,i)=>({request_id:String(i),text:'1 кг риса'})));
  assert.equal(tooMany.status,400);
  const dup=await post([{request_id:'x',text:'1 кг риса'},{request_id:'x',text:'1 кг риса'}]);assert.equal(dup.status,400);
});
