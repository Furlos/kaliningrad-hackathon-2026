import assert from 'node:assert/strict';
const base='https://autosnab-ai-account-pdn3.onrender.com';
async function req(path,body){
 const start=performance.now();
 const response=await fetch(base+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','Origin':base}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(90000)});
 const payload=await response.json();
 assert.ok(response.ok,JSON.stringify({status:response.status,payload}));
 return {ms:Math.round(performance.now()-start),payload};
}
const groups=[
 [{request_id:'live-one',text:'Нужно 20 штук куриных яиц С1',offer:'P041',total:220}],
 [{request_id:'live-two',text:'Сливочное масло 82,5%, 500 г',offer:'P023',total:480}],
 [{request_id:'live-three',text:'Молоко пастеризованное 3,2%, 5 л',offer:'P011',total:475},{request_id:'live-four',text:'Мука пшеничная высшего сорта, 2,5 кг',offer:'P031',total:268},{request_id:'live-five',text:'Козье молоко 3,2%, 2 л',offer:null,total:null}]
];
const stats={live:0,cache:0,fallback:0,other:0,correct:0,total:0};
let cacheSample=null;
const check=async(group,count=true)=>{
 const body=group.map(({request_id,text})=>({request_id,text}));
 const {ms,payload}=await req('/api/v1/batch/semantic',body);
 const health=(await req('/api/v1/health')).payload;
 console.log('RESULT '+JSON.stringify({ms,answers:payload.answers,errors:payload.errors,provenance:payload.provenance,router:health.ai}));
 for(const row of group){
  const a=payload.answers.find(x=>x.request_id===row.request_id);
  const p=payload.provenance.find(x=>x.request_id===row.request_id);
  const correct=a?.offer_id===row.offer&&a?.total_rub===row.total&&a?.status===(row.offer===null?'no_match':'exact');
  if(count){stats.total++;stats.correct+=Number(correct);const source=p?.source??'unknown';if(source.startsWith('llm:')){stats.live++;cacheSample??=row;}else if(source.startsWith('llm-cache:'))stats.cache++;else if(source==='rules-fallback')stats.fallback++;else stats.other++;}
  else console.log('CACHE_CHECK '+JSON.stringify({source:p?.source,correct,ms}));
 }
};
console.log('INITIAL_HEALTH '+JSON.stringify(await req('/api/v1/health')));
for(const group of groups)await check(group);
if(cacheSample)await check([cacheSample],false);
console.log('FINAL_STATS '+JSON.stringify(stats));
assert.equal(stats.correct,stats.total,'Wrong calculation');
assert.ok(stats.live>0,'No fresh validated LLM inference observed');
