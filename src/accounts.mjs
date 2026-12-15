import {randomBytes,randomUUID,createHash,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
const scrypt=promisify(scryptCallback),ttl=30*24*60*60*1000;
const hash=value=>createHash('sha256').update(value).digest('hex');
const token=()=>randomBytes(32).toString('base64url');
const validToken=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
const schema=[
 'CREATE TABLE IF NOT EXISTS account_owners (id TEXT PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT, demo_key TEXT UNIQUE, created_at BIGINT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS account_sessions (token_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES account_owners(id) ON DELETE CASCADE, expires_at BIGINT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS account_session_expiry ON account_sessions(expires_at)',
 'CREATE TABLE IF NOT EXISTS account_workspaces (owner_id TEXT PRIMARY KEY REFERENCES account_owners(id) ON DELETE CASCADE, revision INTEGER NOT NULL DEFAULT 0, snapshot TEXT, updated_at BIGINT NOT NULL)'
];
function fail(status,code,message){return Object.assign(new Error(message),{status,code});}
async function passwordHash(password,salt=randomBytes(16).toString('hex')){
 const digest=await scrypt(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024});
 return salt+':'+digest.toString('hex');
}
async function checkPassword(password,stored){
 const [salt,digest]=(stored??'00000000000000000000000000000000:'+('0'.repeat(128))).split(':');
 const actual=(await passwordHash(password,salt)).split(':')[1];
 return timingSafeEqual(Buffer.from(actual,'hex'),Buffer.from(digest,'hex'))&&Boolean(stored);
}
function cookies(req){
 const result=Object.create(null);
 for(const part of (req.headers.cookie??'').split(';')){const i=part.indexOf('=');if(i>0)result[part.slice(0,i).trim()]=part.slice(i+1).trim();}
 return result;
}
const publicUser=row=>({id:row.id,username:row.demo_key?'admin':row.username??null,kind:row.demo_key?'demo':row.username?'registered':'guest'});
export async function openAccountStore({databaseUrl=process.env.DATABASE_URL,sqlitePath=process.env.AUTH_SQLITE_PATH??'data/accounts.sqlite'}={}){
 let query,close,engine;
 if(databaseUrl){
  const {Pool}=await import('pg');
  const pool=new Pool({connectionString:databaseUrl,max:4,connectionTimeoutMillis:10000,idleTimeoutMillis:20000});
  pool.on('error',()=>console.error('[accounts] idle database connection closed'));
  query=async(sql,params=[])=>pool.query(sql,params);
  close=()=>pool.end();engine='postgres';
 }else{
  if(process.env.REQUIRE_DATABASE==='1'||((process.env.RENDER==='true'||process.env.RENDER_EXTERNAL_URL)&&process.env.DESIGN_PREVIEW!=='1'))throw Error('DATABASE_URL is required for persistent hosted accounts');
  if(process.env.DESIGN_PREVIEW==='1')console.warn('[design preview] isolated SQLite data may reset on host restart; never used for production');
  if(sqlitePath!==':memory:')await mkdir(dirname(sqlitePath),{recursive:true});
  const {DatabaseSync}=await import('node:sqlite');const db=new DatabaseSync(sqlitePath);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
  query=async(sql,params=[])=>{
   const args=[];const translated=sql.replace(/\$(\d+)/g,(_,n)=>{args.push(params[Number(n)-1]);return '?';});
   const stmt=db.prepare(translated);
   if(/^\s*SELECT\b/i.test(sql)||/\bRETURNING\b/i.test(sql)){const rows=stmt.all(...args);return {rows,rowCount:rows.length};}
   const r=stmt.run(...args);return {rows:[],rowCount:Number(r.changes)};
  };
  close=async()=>db.close();engine='sqlite';
 }
 try{for(const sql of schema)await query(sql);}catch(e){await close();throw e;}
 const one=async(sql,params=[])=> (await query(sql,params)).rows[0]??null;
 async function owner(){const id=randomUUID();await query('INSERT INTO account_owners(id,created_at) VALUES($1,$2)',[id,Date.now()]);await query('INSERT INTO account_workspaces(owner_id,revision,updated_at) VALUES($1,0,$2)',[id,Date.now()]);return {id,username:null,demo_key:null};}
 async function newSession(id){const raw=token();await query('INSERT INTO account_sessions(token_hash,owner_id,expires_at) VALUES($1,$2,$3)',[hash(raw),id,Date.now()+ttl]);return raw;}
 async function lookup(raw){if(!validToken(raw))return null;return one('SELECT o.* FROM account_owners o JOIN account_sessions s ON s.owner_id=o.id WHERE s.token_hash=$1 AND s.expires_at>$2',[hash(raw),Date.now()]);}
 async function read(row){const w=await one('SELECT revision,snapshot,updated_at FROM account_workspaces WHERE owner_id=$1',[row.id]);return {user:publicUser(row),revision:Number(w?.revision??0),workspace:w?.snapshot?JSON.parse(w.snapshot):null,updatedAt:Number(w?.updated_at??0)};}
 async function revoke(raw){if(validToken(raw))await query('DELETE FROM account_sessions WHERE token_hash=$1',[hash(raw)]);}
 async function save(row,body){
  if(body?.ownerId!==row.id)throw fail(409,'session_changed','Аккаунт изменился. Обновите страницу.');
  if(!Number.isInteger(body.revision)||body.revision<0)throw fail(400,'bad_revision','Некорректная версия данных.');
  const w=body.workspace;
  if(!w||typeof w!=='object'||Array.isArray(w)||!['single','basket'].includes(w.mode)||!Array.isArray(w.needs)||w.needs.length>24||!Array.isArray(w.chat)||w.chat.length>200||!Array.isArray(w.history)||w.history.length>200||!w.conversationContext||!Array.isArray(w.conversationContext.items)||!Array.isArray(w.conversationContext.history)||typeof w.message!=='string'||w.message.length>4000||typeof w.lastMessage!=='string'||typeof w.clarification!=='boolean')throw fail(400,'invalid_workspace','Некорректное состояние рабочей области.');
  if(w.chat.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.text!=='string'||m.text.length>20000)||w.history.some(h=>!h||typeof h.id!=='string'||!['order','draft'].includes(h.kind)||!Number.isFinite(Date.parse(h.created_at))||!Array.isArray(h.needs)||typeof h.title!=='string'||typeof h.message!=='string')||w.needs.some(n=>!n||typeof n.need_id!=='string'||typeof n.product!=='string'||typeof n.quantity!=='number'||!['kg','g','l','ml','pcs'].includes(n.unit)))throw fail(400,'invalid_workspace','Некорректная история или потребность.');
  if(w.quote!==null&&(!w.quote||!Array.isArray(w.quote.lines)||!Array.isArray(w.quote.suppliers)))throw fail(400,'invalid_workspace','Некорректная корзина.');
  const snapshot=JSON.stringify(w);if(Buffer.byteLength(snapshot)>900000)throw fail(413,'workspace_too_large','История слишком велика. Экспортируйте нужные данные и удалите старые записи.');
  const updated=await query('UPDATE account_workspaces SET snapshot=$1,revision=revision+1,updated_at=$2 WHERE owner_id=$3 AND revision=$4 RETURNING revision,updated_at',[snapshot,Date.now(),row.id,body.revision]);
  if(!updated.rowCount)throw fail(409,'revision_conflict','Данные изменились в другой вкладке. Обновите страницу перед продолжением.');
  return {revision:Number(updated.rows[0].revision),updatedAt:Number(updated.rows[0].updated_at)};
 }
 async function register(row,body){
  if(row.username||row.demo_key)throw fail(409,'not_guest','Сначала выйдите из текущего аккаунта.');
  const username=String(body?.username??'').trim().toLowerCase(),password=body?.password;
  if(!/^[a-z0-9_]{3,32}$/.test(username)||username==='admin')throw fail(400,'invalid_username','Логин: 3–32 латинских буквы, цифры или подчёркивания. admin зарезервирован.');
  if(typeof password!=='string'||password.length<8||password.length>128)throw fail(400,'invalid_password','Пароль должен содержать 8–128 символов.');
  const digest=await passwordHash(password);
  try{
   const r=await query('UPDATE account_owners SET username=$1,password_hash=$2 WHERE id=$3 AND username IS NULL AND demo_key IS NULL RETURNING *',[username,digest,row.id]);
   if(!r.rowCount)throw fail(409,'not_guest','Сессия изменена.');
   return r.rows[0];
  }catch(e){if(e.code==='23505'||/UNIQUE constraint failed/i.test(e.message))throw fail(409,'username_taken','Этот логин уже занят.');throw e;}
 }
 async function login(body,demoRaw){
  const username=String(body?.username??'').trim().toLowerCase(),password=body?.password;
  if(!/^[a-z0-9_]{3,32}$/.test(username)||typeof password!=='string'||password.length>128)throw fail(401,'invalid_credentials','Неверный логин или пароль.');
  if(username==='admin'){
   if(process.env.DEMO_ACCOUNT!=='1'||password!=='admin')throw fail(401,'invalid_credentials','Неверный логин или пароль.');
   const raw=validToken(demoRaw)?demoRaw:token(),key=hash(raw);
   let row=await one('SELECT * FROM account_owners WHERE demo_key=$1',[key]);
   if(!row){
    row=await owner();
    try{row=(await query('UPDATE account_owners SET demo_key=$1 WHERE id=$2 RETURNING *',[key,row.id])).rows[0];}
    catch(e){if(e.code==='23505'||/UNIQUE constraint failed/i.test(e.message))row=await one('SELECT * FROM account_owners WHERE demo_key=$1',[key]);else throw e;}
   }
   return {row,demoRaw:raw};
  }
  const row=await one('SELECT * FROM account_owners WHERE username=$1',[username]);
  if(!await checkPassword(password,row?.password_hash))throw fail(401,'invalid_credentials','Неверный логин или пароль.');
  return {row};
 }
 return {engine,owner,newSession,lookup,read,save,register,login,revoke,close,query};
}
export function makeAccountHandler(store,{secure=Boolean(process.env.RENDER_EXTERNAL_URL)||process.env.COOKIE_SECURE==='1',publicOrigin=process.env.PUBLIC_ORIGIN??process.env.RENDER_EXTERNAL_URL}={}){
 const attempts=new Map();
 const trustedOrigins=new Set(String(publicOrigin??'').split(',').map(value=>value.trim()).filter(Boolean));
 function cookie(name,value,maxAge=ttl/1000){return name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(secure?'; Secure':'');}
 const sessionName=secure?'__Host-autosnab_session':'autosnab_session',demoName=secure?'__Host-autosnab_demo':'autosnab_demo';
 return async(req,res,url,bodyJson,send)=>{
  try{
   const origin=req.headers.origin;
   const originAllowed=trustedOrigins.size?trustedOrigins.has(origin):origin==='http://'+req.headers.host;
   if((origin&&!originAllowed)||req.headers['sec-fetch-site']==='cross-site')throw fail(403,'origin_denied','Запрос из другого сайта запрещён.');
   const path=url.pathname.slice('/api/v1/account/'.length),jar=cookies(req),raw=jar[sessionName];
   let row=await store.lookup(raw);
   if(path==='session'&&req.method==='GET'){
    if(!row){row=await store.owner();res.setHeader('Set-Cookie',cookie(sessionName,await store.newSession(row.id)));}
    return send(res,200,await store.read(row));
   }
   if(req.method!=='POST'||!['save','register','login','logout'].includes(path))return send(res,404,{error:'not_found'});
   const body=await bodyJson(req);
   if(!row)throw fail(401,'session_expired','Сессия истекла. Обновите страницу.');
   if(path==='save')return send(res,200,await store.save(row,body));
   if(path==='register'||path==='login'){
    const now=Date.now(),ip=req.socket.remoteAddress??'unknown',key=ip+':'+String(body?.username??'').toLowerCase().slice(0,32);
    if(attempts.size>1000)for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);
    for(const [bucket,max] of [[key,8],['ip:'+ip,30],['global',80]]){
     let limit=attempts.get(bucket);if(!limit||limit.until<=now){limit={count:0,until:now+60000};attempts.set(bucket,limit);}
     if(limit.count>=max)throw fail(429,'auth_limited','Слишком много попыток. Повторите через минуту.');
     limit.count++;
    }
   }
   if(path==='register')row=await store.register(row,body);
   let demoRaw;
   if(path==='login'){const result=await store.login(body,jar[demoName]);row=result.row;demoRaw=result.demoRaw;}
   if(path==='logout')row=await store.owner();
   const next=await store.newSession(row.id);await store.revoke(raw);
   const headers=[cookie(sessionName,next)];if(demoRaw)headers.push(cookie(demoName,demoRaw));
   res.setHeader('Set-Cookie',headers);return send(res,200,await store.read(row));
  }catch(e){
   if(e.status)return send(res,e.status,{error:e.code??'invalid_request',message:e.message});
   console.error('[accounts] database operation failed');return send(res,503,{error:'storage_unavailable',message:'База данных недоступна. Данные не были подтверждены.'});
  }
 };
}
