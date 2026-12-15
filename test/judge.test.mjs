import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const entry = fileURLToPath(new URL('../src/judge.mjs', import.meta.url));
test('judge CLI ignores external model configuration and respects independent requests', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'autosnab-judge-'));
  try {
    const input = join(dir, 'input.json'), output = join(dir, 'output.json');
    await writeFile(input, JSON.stringify([
      {request_id:'new-a',text:'Нужно 750 г сливочного масла 82,5%'},
      {request_id:'new-b',text:'Нужно 750 г сливочного масла 82,5%'},
      {request_id:'new-c',text:'Нужно 100000 л молока 3,2%'}
    ]));
    const run = spawnSync(process.execPath, [entry, input, output], {
      encoding:'utf8', env:{...process.env, AI_PROVIDER:'invalid-external-provider'}
    });
    assert.equal(run.status, 0, run.stderr);
    const results = JSON.parse(await readFile(output,'utf8'));
    assert.equal(results.length,3);
    const answer = {status:'exact',offer_id:'P022',packs:1,quantity:1,unit:'kg',total_rub:920};
    assert.deepEqual(results[0],{request_id:'new-a',...answer});
    assert.deepEqual(results[1],{request_id:'new-b',...answer});
    assert.deepEqual(results[2],{request_id:'new-c',status:'no_match',offer_id:null,packs:null,quantity:null,unit:'l',total_rub:null});
    await writeFile(input, JSON.stringify([{request_id:'duplicate',text:'1 л молока'},{request_id:'duplicate',text:'2 л молока'}]));
    const invalid = spawnSync(process.execPath,[entry,input,output],{encoding:'utf8'});
    assert.notEqual(invalid.status,0);
    assert.match(invalid.stderr,/Duplicate request_id/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('judge CLI isolates a malformed quantity between valid independent requests',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'autosnab-judge-rows-'));
 try{
  const input=join(dir,'input.json'),output=join(dir,'output.json');
  await writeFile(input,JSON.stringify([{request_id:'first',text:'Яйца С1, 3 десятка'},{request_id:'bad',text:'Молоко сколько-нибудь'},{request_id:'last',text:'Сливочное масло 82,5%, 750 г'}]));
  const run=spawnSync(process.execPath,[entry,input,output],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const rows=JSON.parse(await readFile(output,'utf8'));
  assert.equal(rows.length,3);
  assert.deepEqual(rows[0],{request_id:'first',status:'exact',offer_id:'P042',packs:1,quantity:30,unit:'pcs',total_rub:300});
  assert.deepEqual(rows[1],{request_id:'bad',status:'no_match',offer_id:null,packs:null,quantity:null,unit:'l',total_rub:null});
  assert.equal(rows[2].offer_id,'P022');
 }finally{await rm(dir,{recursive:true,force:true});}
});
