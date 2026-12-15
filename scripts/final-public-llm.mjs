import assert from 'node:assert/strict';
const base='https://autosnab-ai-account-pdn3.onrender.com';
async function request(path,body){
 const start=performance.now();
 const response=await fetch(base+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','Origin':base}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(90000)});
 const payload=await response.json();
 assert.ok(response.ok,JSON.stringify({status:response.status,payload}));
 console.log(JSON.stringify({path,ms:Math.round(performance.now()-start),payload}));
 return payload;
}
await request('/api/v1/health');
const rows=[
 {request_id:'public-a',text:'Для проверки закупки нужно 7 л пастеризованного молока 3,2%'},
 {request_id:'public-b',text:'На кухню 2,7 кг пшеничной муки высшего сорта'},
 {request_id:'public-c',text:'Сливочное масло 82,5%, 750 г, без спреда'}
];
const result=await request('/api/v1/batch/semantic',rows);
assert.equal(result.errors.length,0);
const expected=[['P011',665],['P031',268],['P022',920]];
for(let i=0;i<rows.length;i++){
 const a=result.answers.find(x=>x.request_id===rows[i].request_id);
 assert.equal(a?.offer_id,expected[i][0]);
 assert.equal(a?.total_rub,expected[i][1]);
}
const live=result.provenance.filter(p=>p.source.startsWith('llm:'));
console.log('LIVE_COUNT '+live.length+'/'+rows.length);
if(live.length){
 const cached=await request('/api/v1/batch/semantic',[rows.find(x=>x.request_id===live[0].request_id)]);
 console.log('REPEATED_SOURCE '+cached.provenance[0].source);
}
await request('/api/v1/health');
if(!live.length){console.log('No verified fresh inference; fallback remains distinct.');process.exitCode=2;}
