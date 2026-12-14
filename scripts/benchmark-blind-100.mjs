import {readFile} from 'node:fs/promises';
import {loadCatalog} from '../src/catalog.mjs';
import {RulesProvider} from '../src/providers/rules-provider.mjs';
import {processOne} from '../src/batch.mjs';
const catalog=await loadCatalog(new URL('../materials/catalog.json',import.meta.url));
const requests=JSON.parse(await readFile(new URL('../test/fixtures/blind-100-requests.json',import.meta.url),'utf8'));
const expected=JSON.parse(await readFile(new URL('../test/fixtures/blind-100-expected.json',import.meta.url),'utf8'));
const provider=new RulesProvider();
let correct=0,errors=0,wrong=0;
for(let i=0;i<requests.length;i++){
 const r=requests[i],e=expected[i];
 try{
  const a=await processOne(r,catalog,provider);
  const fields=['request_id','status','offer_id','packs','quantity','unit','total_rub'];
  if(fields.every(k=>a[k]===e[k]))correct++;
  else {wrong++;const spec=await provider.extract(r);console.log('MISMATCH',r.request_id,JSON.stringify({actual:fields.map(k=>a[k]),expected:fields.map(k=>e[k]),attributes:spec.attributes,negative:spec.negativeAttributes,allowed:spec.allowedSubstitutions,unresolved:spec.unresolvedConstraints,quantity:String(spec.quantityMicros),pack:spec.packConstraint?String(spec.packConstraint.quantityMicros):null,category:spec.category}));}
 }catch(e){errors++;console.log('PARSE_ERROR',r.request_id,e.message);}
}
console.log('BLIND_RULES_SCORE',JSON.stringify({correct,wrong,errors,total:requests.length}));
