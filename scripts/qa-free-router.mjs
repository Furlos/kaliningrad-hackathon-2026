import {createRoutedProvider} from '../src/providers/openai-compatible-provider.mjs';
import {loadCatalog} from '../src/catalog.mjs';
import {conversationTurn} from '../src/conversation.mjs';
const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
const cases=[['Нужно 3 л пастеризованного молока 3,2%',285],['Купи 750 г сливочного масла 82,5%',920],['Яйца куриные С1 5 шт',110]];
let success=0;
for(const model of ['kilo-auto/free','stepfun/step-3.7-flash:free']){
 const provider=createRoutedProvider({AI_ROUTER_ORDER:'kilo',KILO_FREE_ENABLED:'1',KILO_FREE_MODEL:model,KILO_RPM:'3',KILO_RPD:'6'});
 let accepted=0;
 for(const [message,total] of cases){
  const t=Date.now();const result=await conversationTurn({message},catalog,provider);
  const source=result.provider??result.basket?.provider;
  const good=result.basket?.total_rub===total&&source?.startsWith('llm:kilo:');
  if(good)accepted++;
  console.log(JSON.stringify({model,message,expected:total,actual:result.basket?.total_rub,source,ms:Date.now()-t,status:provider.status(),accepted:good}));
 }
 console.log('MODEL_RESULT',model,accepted,'/3');success=Math.max(success,accepted);
 if(accepted===3)break;
}
if(success!==3)process.exitCode=1;
