import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openAccountStore,makeAccountHandler} from '../src/accounts.mjs';
import {createApiServer} from '../src/server.mjs';
const blank={mode:'basket',quote:null,needs:[],conversationContext:{items:[],pending_text:'',history:[]},chat:[],history:[],message:'persist me',lastMessage:'',clarification:false};
async function run(t,options){
 process.env.DEMO_ACCOUNT='1';
 let store=await openAccountStore(options),server,base;
 async function start(){server=createApiServer({accountStore:store,accountOptions:{secure:false}});await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/api/v1/account/';}
 async function stop(){await new Promise(r=>server.close(r));await store.close();}
 await start();t.after(async()=>{if(server.listening)await stop();});
 function client(){let jar={};return {jar,async call(path,body,origin){
   const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{cookie:Object.entries(jar).map(([k,v])=>k+'='+v).join('; '),...(body===undefined?{}:{'content-type':'application/json'}),...(origin?{origin}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
   for(const c of response.headers.getSetCookie()){const [pair]=c.split(';');const i=pair.indexOf('=');jar[pair.slice(0,i)]=pair.slice(i+1);assert.match(c,/HttpOnly/);assert.match(c,/SameSite=Lax/);}
   return {status:response.status,body:await response.json()};
 }}}
 const a=client(),b=client(),g=(await a.call('session')).body,other=(await b.call('session')).body;
 assert.notEqual(g.user.id,other.user.id);assert.equal(g.user.kind,'guest');
 const snapshot={...blank,history:[{id:'one',kind:'draft',created_at:new Date().toISOString(),title:'Мука',message:'2 кг муки',mode:'basket',needs:[],source:'api'}]};
 assert.equal((await a.call('save',{ownerId:g.user.id,revision:0,workspace:snapshot})).status,200);
 assert.equal((await b.call('save',{ownerId:g.user.id,revision:1,workspace:blank})).status,409);
 assert.equal((await a.call('save',{ownerId:g.user.id,revision:0,workspace:blank})).status,409);
 assert.equal((await a.call('save',{ownerId:g.user.id,revision:1,workspace:blank},'https://evil.example')).status,403);
 const username='u_'+randomUUID().replaceAll('-','').slice(0,14),password='test-password-123';
 const before=a.jar.autosnab_session;
 const reg=await a.call('register',{username,password});assert.equal(reg.status,200);assert.equal(reg.body.user.id,g.user.id);assert.equal(reg.body.workspace.history.length,1);assert.notEqual(a.jar.autosnab_session,before);
 const hash=(await store.query('SELECT password_hash FROM account_owners WHERE id=$1',[g.user.id])).rows[0].password_hash;assert.notEqual(hash,password);assert.match(hash,/^[a-f0-9]{32}:[a-f0-9]{128}$/);
 assert.equal((await b.call('register',{username,password})).status,409);
 assert.equal((await b.call('login',{username,password:'wrong'})).status,401);
 const login=await b.call('login',{username,password});assert.equal(login.status,200);assert.equal(login.body.workspace.message,'persist me');
 const logout=await b.call('logout',{});assert.equal(logout.body.user.kind,'guest');assert.equal(logout.body.workspace,null);
 const demoA=await b.call('login',{username:'admin',password:'admin'});assert.equal(demoA.body.user.kind,'demo');
 const c=client();await c.call('session');const demoB=await c.call('login',{username:'admin',password:'admin'});assert.notEqual(demoA.body.user.id,demoB.body.user.id);
 await b.call('save',{ownerId:demoA.body.user.id,revision:0,workspace:blank});
 await b.call('logout',{});const demoAgain=await b.call('login',{username:'admin',password:'admin'});assert.equal(demoAgain.body.user.id,demoA.body.user.id);assert.equal(demoAgain.body.workspace.message,'persist me');
 await stop();store=await openAccountStore(options);await start();
 const restored=await a.call('session');assert.equal(restored.body.user.username,username);assert.equal(restored.body.workspace.history[0].id,'one');
 console.log('ACCOUNT_DB_RESTART_PASS '+store.engine);
}
test('accounts persist on disk across store/server restart; isolation, hash, cookie, CSRF, conflict',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'autosnab-accounts-'));t.after(()=>rm(dir,{recursive:true,force:true}));await run(t,{sqlitePath:join(dir,'accounts.sqlite')});
});
test('same account contract on real PostgreSQL, including restart',{skip:!process.env.TEST_DATABASE_URL},async t=>run(t,{databaseUrl:process.env.TEST_DATABASE_URL}));


test('account origin allowlist supports canonical domain and backup with exact CSRF checks',async()=>{
 const store={lookup:async()=>({id:'test'}),read:async()=>({ok:true})};
 const handler=makeAccountHandler(store,{secure:true,publicOrigin:'https://autosnab-ai.ru, https://www.autosnab-ai.ru, https://autosnab-ai-account-pdn3.onrender.com'});
 const invoke=(origin,site='same-origin')=>handler({method:'GET',headers:{host:'autosnab-ai-account-pdn3.onrender.com',...(origin?{origin}:{}),'sec-fetch-site':site}}, {}, new URL('https://autosnab-ai.ru/api/v1/account/session'), async()=>({}),(_res,status,body)=>({status,body}));
 for(const origin of ['https://autosnab-ai.ru','https://www.autosnab-ai.ru','https://autosnab-ai-account-pdn3.onrender.com']) assert.equal((await invoke(origin)).status,200);
 for(const origin of ['https://autosnab-ai.ru.evil.example','http://autosnab-ai.ru','https://evil.example','null']) assert.equal((await invoke(origin)).status,403);
 assert.equal((await invoke('https://autosnab-ai.ru','cross-site')).status,403);
 assert.equal((await invoke(undefined,'none')).status,200);
});
