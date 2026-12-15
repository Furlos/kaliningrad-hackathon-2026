// Convert Russian cardinal expressions only next to a measurement or percent.
const words = new Map(Object.entries({
 ноль:0,один:1,одна:1,одно:1,одного:1,одной:1,два:2,две:2,двух:2,три:3,трех:3,четыре:4,четырех:4,пять:5,пяти:5,шесть:6,шести:6,семь:7,семи:7,восемь:8,восьми:8,девять:9,девяти:9,десять:10,десяти:10,одиннадцать:11,двенадцать:12,тринадцать:13,четырнадцать:14,пятнадцать:15,шестнадцать:16,семнадцать:17,восемнадцать:18,девятнадцать:19,двадцать:20,тридцать:30,сорок:40,пятьдесят:50,шестьдесят:60,семьдесят:70,восемьдесят:80,девяносто:90,сто:100,двести:200,триста:300,четыреста:400,пятьсот:500,шестьсот:600,семьсот:700,восемьсот:800,девятьсот:900
}));
const token = '(?:'+[...words.keys()].join('|')+'|тысяч[аиу]?|полтора|полторы|десятк(?:а|ов|и)?|с половиной|и (?:'+[...words.keys()].join('|')+') десятых)';
const units='(?:килограмм[аов]*|килограммов|кило|кг|грамм[аов]*|грам|гр|г|литр[аов]*|литров|л|миллилитр[аов]*|мл|штук[аи]?|шт|процент[аов]*|%|(?:курин\\p{L}*\\s+|перепелин\\p{L}*\\s+)?(?:яиц|яйц[ао]))';
function cardinal(text){
 if(text==='полтора'||text==='полторы')return 1.5;
 const decimal=text.match(/^(.*?) и (\S+) десятых$/u);
 if(decimal){const whole=cardinal(decimal[1]);const frac=words.get(decimal[2]);return Number.isFinite(whole)&&frac!==undefined&&frac<10?whole+frac/10:null;}
 const half=text.endsWith(' с половиной');if(half)text=text.slice(0,-11).trim();
 let total=0,group=0,last=Infinity;
 for(const w of text.split(' ')){
   if(/^тысяч/u.test(w)){total+=(group||1)*1000;group=0;last=Infinity;continue;}
   if(/^десятк/u.test(w)){group=(group||1)*10;last=0;continue;}
   const n=words.get(w);if(n===undefined||n>=last)return null;group+=n;last=n;
 }
 return total+group+(half?0.5:0);
}
export function normalizeNumberWords(input){
 input=input.replace(/(?<![\p{L}\p{N}])(десяти|двадцати|тридцати|сорока|пятидесяти|шестидесяти|семидесяти|восьмидесяти|девяноста)процентн\p{L}*/gu,(_,n)=>({десяти:10,двадцати:20,тридцати:30,сорока:40,пятидесяти:50,шестидесяти:60,семидесяти:70,восьмидесяти:80,девяноста:90})[n]+'%');
 input=input.replace(/(?<![\p{L}\p{N}.])(\d+)\s+с половиной(?![\p{L}])/gu,(_,v)=>String(Number(v)+0.5));
 input=input.replace(/(?<![\p{L}\p{N}])пол\s*кило(?:грамма)?(?![\p{L}])/gu,'0.5 кг');
 input=input.replace(/(?<![\p{L}\p{N}.])(\d+)\s+дюжин(?:а|ы|у)?(?![\p{L}])/gu,(_,v)=>String(Number(v)*12)+' шт');
 input=input.replace(new RegExp('(?<![\\p{L}\\p{N}])('+token+'(?:\\s+'+token+')*)\\s+дюжин(?:а|ы|у)?(?![\\p{L}])','gu'),(all,phrase)=>{const v=cardinal(phrase);return Number.isFinite(v)&&v>0?String(v*12)+' шт':all;});
 // A dozen is a count, not a package size unless explicitly qualified.
 input=input.replace(/(?<![\p{L}\p{N}.])(\d+(?:\.\d+)?)\s+десятк(?:а|ов|и)?(?![\p{L}])/gu,(_,n)=>String(Number(n)*10)+' шт');
 input=input.replace(new RegExp('(?<![\\p{L}\\p{N}])('+token+'(?:\\s+'+token+')*)\\s+десятк(?:а|ов|и)?(?![\\p{L}])','gu'),(all,phrase)=>{const n=cardinal(phrase);return Number.isFinite(n)&&n>=0?String(n*10)+' шт':all;});
 return input.replace(new RegExp('(?<![\\p{L}\\p{N}])('+token+'(?:\\s+'+token+')*)\\s+(?='+units+'(?![\\p{L}]))','gu'),(all,phrase)=>{
   const n=cardinal(phrase);return Number.isFinite(n)&&n>=0?String(n)+' ':all;
 }).replace(/(?<![\p{L}\p{N}])(\d+(?:\.\d+)?)\s+(?=(?:курин[\p{L}]*\s+|перепелин[\p{L}]*\s+)?(?:яиц|яйц[ао])(?:\s|$))/gu,'$1 шт ');
}
