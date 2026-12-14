import json,urllib.request,urllib.error,time
from pathlib import Path
base='https://autosnab-ai-cloudflare-test.onrender.com/api/v1'
origin='https://autosnab-ai-preview.onrender.com'
cases=json.loads(Path('test/fixtures/approved-five.json').read_text())
def call(path,rows=None):
    req=urllib.request.Request(base+path,data=None if rows is None else json.dumps(rows,ensure_ascii=False).encode(),headers={'Content-Type':'application/json','Origin':origin})
    with urllib.request.urlopen(req,timeout=90) as res:
        assert res.headers.get('Access-Control-Allow-Origin')==origin
        return json.load(res)
health=call('/health')
print('HEALTH',json.dumps(health,ensure_ascii=False),flush=True)
assert 'last_rejections' in health['ai']['routes'][0], 'Latest diagnostics not deployed'
rows=[c['request'] for c in cases]
expected={c['request']['request_id']:c['expected'] for c in cases}
rules=call('/batch/bulk',rows)
answers=[];errors=[];provenance=[]
for offset in range(0,len(rows),2):
    started=time.monotonic()
    res=call('/batch/semantic',rows[offset:offset+2])
    answers+=res['answers'];errors+=res['errors'];provenance+=res['provenance']
    print('GROUP',offset//2+1,'seconds',round(time.monotonic()-started,2),json.dumps(res,ensure_ascii=False),flush=True)
    print('HEALTH',json.dumps(call('/health'),ensure_ascii=False),flush=True)
def matches(a):return all(a.get(k)==v for k,v in expected[a['request_id']].items())
correct=sum(matches(a) for a in answers)
rules_correct=sum(matches(a) for a in rules['answers'])
llm_ids={p['request_id'] for p in provenance if p['source'].startswith('llm:')}
llm_correct=sum(matches(a) for a in answers if a['request_id'] in llm_ids)
report={'cases':cases,'rules':rules,'answers':answers,'errors':errors,'provenance':provenance,'correct':correct,'rules_correct':rules_correct,'llm_total':len(llm_ids),'llm_correct':llm_correct}
Path('approved-five-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print('APPROVED_FIVE',json.dumps({k:report[k] for k in ['correct','rules_correct','llm_total','llm_correct']},ensure_ascii=False),flush=True)
for a in answers:
    print('CHECK',a['request_id'],matches(a),json.dumps({k:a.get(k) for k in expected[a['request_id']]},ensure_ascii=False),'expected',json.dumps(expected[a['request_id']],ensure_ascii=False),flush=True)
print('ERRORS',json.dumps(errors,ensure_ascii=False),flush=True)
assert len(answers)+len(errors)==5
assert correct==5,'Release gate failed: fewer than five correct outputs'
