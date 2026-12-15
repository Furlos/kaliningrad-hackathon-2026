import {useEffect,useRef,useState} from 'react';
import type {BasketNeed,BasketQuote,ConversationContext,HistoryEntry} from './types/procurement';
export type SavedMessage={role:'assistant'|'user';text:string;tone?:'error'|'success';provider?:string};
export type Workspace={mode:'single'|'basket';quote:BasketQuote|null;needs:BasketNeed[];conversationContext:ConversationContext;chat:SavedMessage[];history:HistoryEntry[];message:string;lastMessage:string;clarification:boolean};
export type AccountUser={id:string;username:string|null;kind:'guest'|'demo'|'registered'};
type Session={user:AccountUser;workspace:Workspace|null;revision:number;updatedAt:number};
const endpoint='/api/v1/account/';
async function request<T>(path:string,body?:unknown):Promise<T>{
 const res=await fetch(endpoint+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:body===undefined?{Accept:'application/json'}:{Accept:'application/json','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await res.json().catch(()=>null);
 if(!res.ok||!data)throw new Error(data?.message??'База данных недоступна.');
 return data as T;
}
// StrictMode can run the startup effect twice. Share only the pending GET.
let startup:Promise<Session>|null=null;
function bootstrap(){if(!startup)startup=request<Session>('session').finally(()=>{startup=null;});return startup;}
export function emptyWorkspace():Workspace{return {mode:'single',quote:null,needs:[],conversationContext:{items:[],pending_text:'',history:[]},chat:[{role:'assistant',text:'Опишите потребность: товар, количество и важные характеристики. Я покажу фасовки, остатки и полную стоимость.'}],history:[],message:'',lastMessage:'',clarification:false};}
export function useAccount(workspace:Workspace,restore:(value:Workspace)=>void){
 const [user,setUser]=useState<AccountUser|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('Загрузка из базы…'),[attempt,setAttempt]=useState(0);
 const owner=useRef<AccountUser|null>(null),revision=useRef(0),saved=useRef(''),latest=useRef(''),inflight=useRef<Promise<void>|null>(null),transition=useRef(false),failed=useRef(false);
 const restoreRef=useRef(restore);restoreRef.current=restore;
 const serialized=JSON.stringify(workspace);
 function adopt(session:Session){
  const value=session.workspace??emptyWorkspace();owner.current=session.user;revision.current=session.revision;
  saved.current=JSON.stringify(value);latest.current=saved.current;failed.current=false;
  restoreRef.current(value);setUser(session.user);setStatus('Сохранено в базе');setError('');setReady(true);
 }
 useEffect(()=>{
  let active=true;setReady(false);setError('');setStatus('Загрузка из базы…');
  void bootstrap().then(s=>{if(active)adopt(s);}).catch(e=>{if(active){setStatus('Нет связи с базой');setError(e.message);}});
  return()=>{active=false;};
 },[attempt]);
 async function flush(){
  if(inflight.current)await inflight.current;
  if(!owner.current||latest.current===saved.current)return;
  if(failed.current)throw new Error('Сохранение не подтверждено. Повторите сохранение или обновите страницу.');
  const id=owner.current.id;
  const run=(async()=>{
   while(owner.current?.id===id&&latest.current!==saved.current){
    const payload=latest.current;setStatus('Сохранение…');
    try{const result=await request<{revision:number}>('save',{ownerId:id,revision:revision.current,workspace:JSON.parse(payload)});
     revision.current=result.revision;saved.current=payload;setStatus('Сохранено в базе');setError('');
    }catch(e){failed.current=true;setStatus('Не сохранено');setError(e instanceof Error?e.message:'Ошибка сохранения');throw e;}
   }
  })();inflight.current=run;
  try{await run;}finally{if(inflight.current===run)inflight.current=null;}
 }
 useEffect(()=>{
  if(!ready||transition.current)return;
  latest.current=serialized;
  if(latest.current===saved.current)return;
  setStatus(failed.current?'Не сохранено':'Сохранение…');
  const timer=setTimeout(()=>void flush().catch(()=>{}),180);
  return()=>clearTimeout(timer);
 },[serialized,ready,user?.id]);
 useEffect(()=>{
  // Best effort for an unsent small snapshot on navigation; normal saves are
  // acknowledged by the database and shown as saved, never inferred.
  const exit=()=>{
   if(!owner.current||inflight.current||failed.current||transition.current||latest.current===saved.current)return;
   const body=JSON.stringify({ownerId:owner.current.id,revision:revision.current,workspace:JSON.parse(latest.current)});
   if(new TextEncoder().encode(body).length<60000)void fetch(endpoint+'save',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});
  };
  window.addEventListener('pagehide',exit);return()=>window.removeEventListener('pagehide',exit);
 },[]);
 async function auth(action:'login'|'register'|'logout',username='',password=''){
  if(transition.current)return;
  transition.current=true;setBusy(true);setError('');
  try{await flush();const session=await request<Session>(action,{username,password});adopt(session);}
  catch(e){setError(e instanceof Error?e.message:'Не удалось выполнить действие');}
  finally{transition.current=false;setBusy(false);}
 }
 function retry(){if(!ready){setAttempt(x=>x+1);return;}failed.current=false;void flush().catch(()=>{});}
 return {user,ready,busy,error,status,auth,retry};
}
