import { normalizeText } from './normalize.mjs';
import { normalizeNumberWords } from './number-words.mjs';

// Lexical observations have explicit polarity; a forbidden word never becomes
// a positive requirement. Catalog parsing deliberately remains separate.
const domains={
 'Молоко':{kind:{plant:'овсян\\p{L}*|растительн\\p{L}*',dairy:'коров\\p{L}*|молочн\\p{L}*'},processing:{ultra_pasteurized:'ультра\\s*пастериз\\p{L}*|ультр\\p{L}*',pasteurized:'пастериз\\p{L}*'},lactoseFree:{true:'безлактоз\\p{L}*'}},
 'Масло сливочное':{kind:{spread:'спред\\p{L}*|маргарин\\p{L}*',butter:'сливочн\\p{L}*'},form:{monolith:'монолит\\p{L}*'}},
 'Мука':{grain:{wheat:'пшен\\p{L}*',rye:'ржан\\p{L}*'},grade:{highest:'высш\\p{L}*(?:\\s+сорт\\p{L}*)?',first:'перв\\p{L}*\\s+сорт\\p{L}*'}},
 'Яйца':{species:{chicken:'курин\\p{L}*',quail:'перепел\\p{L}*'},grade:{C0:'[сc]\\s*0|нулев\\p{L}*\\s+категори\\p{L}*',C1:'[сc]\\s*1|перв\\p{L}*\\s+категори\\p{L}*'}},
 'Томаты':{productForm:{fresh:'свеж\\p{L}*',canned:'консерв\\p{L}*'},shape:{plum:'сливовид\\p{L}*|сливк\\p{L}*',round:'кругл\\p{L}*',cherry:'черри'}},
 'Курица':{species:{chicken:'курин\\p{L}*|куриц\\p{L}*',turkey:'индей\\p{L}*|индюш\\p{L}*'},cut:{breast:'грудк\\p{L}*',thigh:'бедр\\p{L}*'},state:{chilled:'охлажд\\p{L}*',frozen:'заморож\\p{L}*|замороз\\p{L}*'}},
 'Сливки':{kind:{plant:'растительн\\p{L}*',dairy:'молочн\\p{L}*'},use:{whipping:'для\\s+взбив\\p{L}*'}},
 'Сыр':{kind:{mozzarella:'моцарелл\\p{L}*',suluguni:'сулугуни',cheese_product:'сырн\\p{L}*\\s+продукт\\p{L}*'},form:{brine:'рассол\\p{L}*'},use:{pizza:'для\\s+пицц\\p{L}*|пицца'}},
 'Масло растительное':{source:{olive:'оливков\\p{L}*',sunflower:'подсолнеч\\p{L}*'},refinement:{unrefined:'нераф\\p{L}*|не\\s+рафинирован\\p{L}*',refined:'рафинирован\\p{L}*'}},
 'Рис':{grain:{round:'круглозер\\p{L}*|кругло\\s+зер\\p{L}*',long:'длиннозер\\p{L}*|длинно\\s+зер\\p{L}*'},parboiled:{true:'пропар\\p{L}*'}}
};
const prefixNeg=/(?:^|\s)(?:не|ни|без|нельзя|недопустимо|запрещено|исключить|исключая|никак(?:ой|ого|их)?|никакой замены на|не заменять|не предлагать|не брать|не подменять)\s+(?:\p{L}+\s+){0,2}$/u;
const suffixNeg=/^\s*(?:(?:и|или|даже|дешевле|нам|вообще)\s+){0,3}(?:не\s+(?:подход|подойд|год|надо|нуж|бер|брат|рассматр|предлаг|замен|хот|допуска|разреш)|исключ|недопустим|запрещ|нельзя|подменять нельзя|заменять нельзя)/u;
const prefixAllow=/(?:^|\s)(?:можно|допускаю|допускается|допускаются|разрешаю|разрешается|разрешаются|допустим[аоы]?|разрешен[аоы]?)\s+(?:\p{L}+\s+){0,3}$/u;
const suffixAllow=/^\s*(?:\p{L}+\s+){0,4}(?:можно|допускается|допускаются|разрешается|разрешаются|допустим[аоы]?|разрешен[аоы]?)(?:\s|$)/u;
export const SUBSTITUTABLE_KEYS = Object.freeze(['shape','state','processing','fatPercent','grade']);
const canonicalValue=(key,v)=>key==='fatPercent'?Number(v):['lactoseFree','parboiled','skinless'].includes(key)?v==='true':v;
function clauses(input){return input.normalize('NFKC').toLowerCase().replaceAll('ё','е').split(/(?<!\d)[,.;:!?]|[,.;:!?](?!\d)/u).map(x=>normalizeNumberWords(normalizeText(x))).filter(Boolean)}
function observations(input,category){
 const result=[];
 const defs=domains[category]??{};
 for(const clause of clauses(input)){
  const hits=[];
  for(const [key,values] of Object.entries(defs)){
   for(const [value,pattern] of Object.entries(values)){
    for(const m of clause.matchAll(new RegExp('(?<![\\p{L}\\p{N}])(?:'+pattern+')(?![\\p{L}\\p{N}])','gu')))hits.push({key,value:canonicalValue(key,value),start:m.index,end:m.index+m[0].length,text:m[0]});
   }
  }
  if(['Молоко','Сливки','Масло сливочное'].includes(category)){
   for(const m of clause.matchAll(/(?<![\p{L}\p{N}.])(\d{1,2}(?:\.\d+)?|\d{1,2}\s+\d)\s*(?:%|процент\p{L}*|(?=$))/gu)){
    if(!m[0].includes('%')&&!/процент/u.test(m[0])&&!/жирност/u.test(clause.slice(0,m.index)))continue;
    hits.push({key:'fatPercent',value:Number(m[1].replace(' ','.')),start:m.index,end:m.index+m[0].length,text:m[0]});
   }
  }
  // Prefer the longest match when a nested spelling refers to another value.
  hits.sort((a,b)=>a.start-b.start||b.end-a.end);
  const distinct=hits.filter((h,i)=>!hits.slice(0,i).some(p=>p.key===h.key&&p.start<=h.start&&p.end>=h.end));
  for(let i=0;i<distinct.length;i++){
   const h=distinct[i];
   const before=clause.slice(0,h.start),after=clause.slice(h.end);
   const immediateBefore=before.slice(Math.max(0,before.length-70));
   const next=distinct.find((p,j)=>j>i&&p.key===h.key);
   const localAfter=next?clause.slice(h.end,next.start):after;
   const coordinatedNeg=!/\d+(?:\.\d+)?\s*(?:кг|г|л|мл|шт|килограмм|литр|штук)/u.test(clause)&&/(?:не\s+(?:подход|подойд|год|надо|нуж|бер|брат|рассматр|предлаг|замен)\p{L}*|исключ\p{L}*)\s*$/u.test(clause);
   // An explicit prohibition outranks an allowance, even when both use
   // the same verb. E.g. "не допускается замороженное".
   const deniedPermission=/(?:^|\s)не\s+(?:допуска\p{L}*|разреша\p{L}*|допустим\p{L}*)\s+(?:\p{L}+\s+){0,3}$/u.test(immediateBefore);
   const neg=deniedPermission||prefixNeg.test(immediateBefore)||suffixNeg.test(localAfter)||coordinatedNeg;
   // A preferred value mentioned inside the shortage condition is not
   // another substitute: "замороженная допустима при нехватке охлажденной".
   const shortageReference=/(?:^|\s)(?:при\s+(?:нехватке|недостатке)|в\s+случае\s+(?:нехватки|недостатка)|если\s+нет)\s+(?:(?!можно|допуска|допустим|разреш)\p{L}+\s+){0,2}$/u.test(immediateBefore);
   const allowed=!neg&&!shortageReference&&(SUBSTITUTABLE_KEYS.includes(h.key))&&(prefixAllow.test(immediateBefore)||suffixAllow.test(localAfter));
   result.push({...h,mode:neg?'exclude':allowed?'allow':'require',clause});
  }
 }
 return result;
}
export function positiveCategoryText(input){
 // Strip clearly negative suffix clauses before category detection. This is
 // not a license to reinterpret an unknown category as a known product.
 return clauses(input).map(c=>c.replace(/(?:^|\s)(?:не|без|исключить|не предлагать|не заменять)\s+(?:\p{L}+\s*){1,4}(?=$)/u,' ').replace(/(?:^|\s)(?:\p{L}+\s+){1,2}не\s+(?:подход\p{L}*|год\p{L}*|нуж\p{L}*|бер\p{L}*|рассматр\p{L}*)(?=$)/u,' ')).join(' ');
}
export function requestPolarity(input,category){
 const obs=observations(input,category),attributes={},negativeAttributes={},allowedSubstitutions={},unresolvedConstraints=[],touched=new Set();
 const positives=new Map();
 for(const h of obs){
  touched.add(h.key);
  if(h.mode==='exclude'){(negativeAttributes[h.key]??=[]).push(h.value);continue;}
  if(h.mode==='allow'){(allowedSubstitutions[h.key]??=[]).push(h.value);continue;}
  if(!positives.has(h.key))positives.set(h.key,new Set());
  positives.get(h.key).add(h.value);
 }
 for(const [key,values] of positives){
  const remaining=[...values].filter(v=>!(negativeAttributes[key]??[]).includes(v));
  if(remaining.length===1)attributes[key]=remaining[0];
  else if(remaining.length>1)unresolvedConstraints.push('conflicting_'+key);
  else if(values.size)unresolvedConstraints.push('excluded_'+key);
 }
 // Defaults are part of the task vocabulary, not permission to change type.
 const defaults={'Молоко':{kind:'dairy'},'Масло сливочное':{kind:'butter'},'Яйца':{species:'chicken'},'Курица':{species:'chicken'},'Сливки':{kind:'dairy'},'Томаты':{productForm:'fresh'}};
 for(const [key,v] of Object.entries(defaults[category]??{}))if(!touched.has(key))attributes[key]=v;
 for(const key of Object.keys(allowedSubstitutions)){
  allowedSubstitutions[key]=[...new Set(allowedSubstitutions[key])].filter(v=>v!==attributes[key]&&!(negativeAttributes[key]??[]).includes(v));
  if(!allowedSubstitutions[key].length||!(key in attributes))delete allowedSubstitutions[key];
 }
 for(const key of Object.keys(negativeAttributes))negativeAttributes[key]=[...new Set(negativeAttributes[key])];
 const positiveText=clauses(input).filter(c=>!/^(?:не|ни|без|исключить|никак\p{L}*)\s/u.test(c)).join(' ');
 return {attributes,negativeAttributes,allowedSubstitutions,unresolvedConstraints,touched,positiveText,observations:obs};
}
