import os,json,time,urllib.request,urllib.error,http.cookiejar,secrets,uuid
from datetime import datetime,timezone,timedelta
base=os.environ['SITE'];api=base+'/api/v1'
def client():
    jar=http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)),jar
def call(c,path,data=None,status=200,origin=None):
    req=urllib.request.Request(api+path,data=None if data is None else json.dumps(data).encode(),headers={'Accept':'application/json',**({'Content-Type':'application/json','Origin':origin or base} if data is not None else {})})
    try: resp=c.open(req,timeout=50)
    except urllib.error.HTTPError as e: resp=e
    with resp:
        assert resp.status==status,(path,resp.status,resp.read().decode()[:500])
        return json.load(resp),resp.headers
for i in range(24):
    try:
        h,_=call(urllib.request.build_opener(),'/health')
        assert h['storage']=='postgres' and h['status']=='ok'
        print('HEALTH',json.dumps(h),flush=True);break
    except Exception as e:
        if i==23:raise
        time.sleep(5)
with urllib.request.urlopen(base,timeout=30) as resp:
    assert resp.status==200 and 'text/html' in resp.headers.get('Content-Type','')
    assert b'/assets/' in resp.read()
a,ja=client();b,jb=client()
g,headers=call(a,'/account/session')
cookie=headers.get('Set-Cookie','')
assert all(x in cookie for x in ('__Host-autosnab_session=','HttpOnly','Secure','SameSite=Lax','Path=/'))
other,_=call(b,'/account/session');assert g['user']['id']!=other['user']['id']
marker='live-persistence-'+uuid.uuid4().hex[:12]
history=[dict(id='live-'+str(m),kind='draft',created_at=(datetime.now(timezone.utc)-timedelta(minutes=m)).isoformat(),title=marker,message='2 kg flour',mode='basket',needs=[],source='api') for m in (2,18,45)]
workspace=dict(mode='basket',quote=None,needs=[],conversationContext=dict(items=[],pending_text='',history=[]),chat=[dict(role='assistant',text=marker)],history=history,message=marker,lastMessage='',clarification=False)
saved,_=call(a,'/account/save',dict(ownerId=g['user']['id'],revision=g['revision'],workspace=workspace))
assert saved['revision']==1
restored,_=call(a,'/account/session');assert restored['workspace']==workspace
call(b,'/account/save',dict(ownerId=g['user']['id'],revision=1,workspace=workspace),409)
call(a,'/account/save',dict(ownerId=g['user']['id'],revision=0,workspace=workspace),409)
call(a,'/account/save',dict(ownerId=g['user']['id'],revision=1,workspace=workspace),403,origin='https://invalid.example')
username='live_'+uuid.uuid4().hex[:16];password=secrets.token_urlsafe(24)
reg,_=call(a,'/account/register',dict(username=username,password=password));assert reg['workspace']==workspace and reg['user']['id']==g['user']['id']
call(b,'/account/login',dict(username=username,password='wrong-password'),401)
logged,_=call(b,'/account/login',dict(username=username,password=password));assert logged['workspace']==workspace
call(b,'/account/logout',{})
guest,_=call(b,'/account/session');assert guest['workspace'] is None and guest['user']['kind']=='guest'
demo,_=call(b,'/account/login',dict(username='admin',password='admin'));assert demo['user']['kind']=='demo'
c,jc=client();call(c,'/account/session');demo2,_=call(c,'/account/login',dict(username='admin',password='admin'));assert demo2['user']['id']!=demo['user']['id']
call(b,'/account/save',dict(ownerId=demo['user']['id'],revision=demo['revision'],workspace=workspace))
call(b,'/account/logout',{})
back,_=call(b,'/account/login',dict(username='admin',password='admin'));assert back['workspace']==workspace
catalog,_=call(a,'/catalog');assert len(catalog['offers'])==50
answers,_=call(a,'/batch/bulk',[dict(request_id='live-check',text='750 г сливочного масла 82,5%')]);assert answers['answers'][0]['offer_id']=='P022' and answers['answers'][0]['total_rub']==920
print('LIVE_ACCOUNT_PASS',json.dumps(dict(owner_id=g['user']['id'],marker=marker,revision=1,history_count=3,checks=['postgres','secure-cookie','guest','register','login','logout','demo-isolation','csrf','revision','cross-account','catalog','calculation'])),flush=True)
