import {readFile} from 'node:fs/promises';
import {optimizeBasket} from './optimizer.js';
const offers=JSON.parse(await readFile(new URL('./catalog.json',import.meta.url),'utf8'));
const result=optimizeBasket({
  needs:[
    {need_id:'milk',quantity:12,unit:'l',allowed_offer_ids:['P011']},
    {need_id:'eggs',quantity:45,unit:'pcs',allowed_offer_ids:['P043']},
  ], offers,
});
console.log(JSON.stringify(result,null,2));
