import json,urllib.request,time,collections
from pathlib import Path
base='https://autosnab-ai-cloudflare-test.onrender.com/api/v1'
origin='https://autosnab-ai-preview.onrender.com'
cases=json.loads(Path('test/fixtures/semantic-holdout-12.json').read_text())
def call(path,rows=None):
    req=urllib.request.Request(base+path,data=None if rows is None else json.dumps(rows,ensure_ascii=False).encode(),headers={'Content-Type':'application/json','Origin':origin})
    with urllib.request.urlopen(req,timeout=60) as res:
        assert res.headers.get('Access-Control-Allow-Origin')==origin
        return json.load(res)
print('Health before',json.dumps(call('/health'),ensure_ascii=False),flush=True)
rows=[c['request'] for c in cases]
expected={c['request']['request_id']:c['expected'] for c in cases}
def score(data):
    matched=0; mismatches=[]
    for a in data['answers']:
        e=expected[a['request_id']]
        if all(a.get(k)==v for k,v in e.items()):matched+=1
        else:mismatches.append({'id':a['request_id'],'actual':{k:a.get(k) for k in e},'expected':e})
    return {'correct':matched,'wrong':len(mismatches),'errors':len(data['errors']),'mismatches':mismatches}
rules=call('/batch/bulk',rows)
print('RULES',json.dumps(score(rules),ensure_ascii=False),flush=True)
answers=[]; errors=[]; provenance=[]
for offset in range(0,len(rows),4):
    result=call('/batch/semantic',rows[offset:offset+4])
    answers+=result['answers'];errors+=result['errors'];provenance+=result['provenance']
    print('GROUP',offset//4+1,json.dumps([{'id':p['request_id'],'source':p['source']} for p in result['provenance']],ensure_ascii=False),flush=True)
    print('HEALTH',json.dumps(call('/health'),ensure_ascii=False),flush=True)
ai={'answers':answers,'errors':errors,'provenance':provenance}
result=score(ai)
sources=collections.Counter(p['source'] for p in provenance)
llm_ids={p['request_id'] for p in provenance if p['source'].startswith('llm:')}
llm_correct=sum(all(a.get(k)==v for k,v in expected[a['request_id']].items()) for a in answers if a['request_id'] in llm_ids)
print('HYBRID',json.dumps(result,ensure_ascii=False),flush=True)
print('PROVENANCE',dict(sources),'LIVE_LLM_CORRECT',llm_correct,'LIVE_LLM_TOTAL',len(llm_ids),flush=True)
Path('live-semantic-report.json').write_text(json.dumps({'cases':cases,'rules':rules,'rules_score':score(rules),'hybrid':ai,'hybrid_score':result,'live_llm_total':len(llm_ids),'live_llm_correct':llm_correct},ensure_ascii=False,indent=2))
assert len(answers)+len(errors)==len(rows)
assert len(llm_ids)>0, 'No accepted live LLM output; router fallback is not evidence of actual inference'
