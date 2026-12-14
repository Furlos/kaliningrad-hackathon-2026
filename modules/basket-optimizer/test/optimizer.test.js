import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {optimizeBasket, OptimizationLimitError} from '../optimizer.js';
import {exhaustiveBasket} from '../reference.js';
const catalog=JSON.parse(await readFile(new URL('../catalog.json',import.meta.url),'utf8'));
const offer=(offer_id,supplier_id,pack_quantity,pack_price_rub,stock_packs=20,base_unit='pcs')=>({offer_id,supplier_id,base_unit,pack_quantity,pack_price_rub,stock_packs});
const need=(need_id,quantity,unit,allowed_offer_ids)=>({need_id,quantity,unit,allowed_offer_ids});
const t=(min_order_rub=0,delivery_rub=0)=>({min_order_rub,delivery_rub});
const expectCost=(input,cost)=>assert.equal(optimizeBasket(input).total_rub,cost);

test('01 required control: P011 + P043, S3 delivery once, total 1980',()=>{
 const input={needs:[need('milk',12,'l',['P011','P012','P013']),need('eggs',45,'pcs',['P041','P042','P043'])],offers:catalog,tariffs:{S1:t(600,200),S2:t(600,350),S3:t(1000,0),S4:t(1000,300),S5:t()}};
 const r=optimizeBasket(input);assert.equal(r.status,'optimal');assert.equal(r.total_rub,1980);assert.equal(r.delivery_rub,0);assert.deepEqual(r.lines.map(x=>[x.offer_id,x.packs,x.merchandise_rub]),[['P011',12,1140],['P043',1,840]]);
});
test('02 same-supplier delivery is counted once for multiple needs',()=>{const offers=[offer('a','X',1,600),offer('b','X',1,500)];const r=optimizeBasket({needs:[need('a',1,'pcs',['a']),need('b',1,'pcs',['b'])],offers,tariffs:{X:t(1000,77)}});assert.equal(r.total_rub,1177);assert.equal(r.suppliers.length,1);});
test('03 supplier minimum is checked against combined goods for that supplier',()=>expectCost({needs:[need('a',1,'pcs',['a']),need('b',1,'pcs',['b'])],offers:[offer('a','X',1,300),offer('b','X',1,300)],tariffs:{X:t(600,20)}},620));
test('04 two supplier minimums are not combined together',()=>{const r=optimizeBasket({needs:[need('a',1,'pcs',['a']),need('b',1,'pcs',['b'])],offers:[offer('a','X',1,300),offer('b','Y',1,300)],tariffs:{X:t(600),Y:t(600)}});assert.equal(r.status,'no_feasible_basket');});
test('05 one item below supplier minimum is infeasible',()=>assert.equal(optimizeBasket({needs:[need('a',1,'pcs',['a'])],offers:[offer('a','X',1,599)],tariffs:{X:t(600)}}).status,'no_feasible_basket'));
test('06 zero minimum supplier is feasible at zero delivery',()=>expectCost({needs:[need('a',1,'pcs',['a'])],offers:[offer('a','X',1,9)],tariffs:{X:t()}},9));
test('07 minimum integer pack count covers non-integral demand',()=>{const r=optimizeBasket({needs:[need('a',2.1,'kg',['a'])],offers:[offer('a','X',2,100,2,'kg')]});assert.equal(r.lines[0].packs,2);assert.equal(r.lines[0].quantity,4);assert.equal(r.lines[0].surplus,1.9);});
test('08 stock exactly covers requested packs',()=>assert.equal(optimizeBasket({needs:[need('a',2,'pcs',['a'])],offers:[offer('a','X',1,10,2)]}).status,'optimal'));
test('09 insufficient stock gives no basket',()=>assert.equal(optimizeBasket({needs:[need('a',3,'pcs',['a'])],offers:[offer('a','X',1,10,2)]}).status,'no_feasible_basket'));
test('10 shared offer stock is consumed across need lines',()=>{const r=optimizeBasket({needs:[need('a',2,'pcs',['a']),need('b',2,'pcs',['a'])],offers:[offer('a','X',1,10,3)]});assert.equal(r.status,'no_feasible_basket');});
test('11 same offer aggregate use fits shared stock',()=>expectCost({needs:[need('a',1,'pcs',['a']),need('b',2,'pcs',['a'])],offers:[offer('a','X',1,10,3)]},30));
test('12 empty allowed set is infeasible and reports the need',()=>{const r=optimizeBasket({needs:[need('a',1,'pcs',[])],offers:[]});assert.deepEqual(r.uncovered_need_ids,['a']);});
test('13 unknown offer id is ignored safely',()=>assert.equal(optimizeBasket({needs:[need('a',1,'pcs',['missing'])],offers:[]}).status,'no_feasible_basket'));
test('14 units must match exactly',()=>assert.equal(optimizeBasket({needs:[need('a',1,'kg',['a'])],offers:[offer('a','X',1,10,1,'g')]}).status,'no_feasible_basket'));
test('15 caller controls compatibility; optimizer does not invent alternatives',()=>assert.equal(optimizeBasket({needs:[need('milk',1,'l',['P011'])],offers:catalog,tariffs:{S3:t()}}).lines[0].offer_id,'P011'));
test('16 minimum applies only to suppliers actually selected',()=>expectCost({needs:[need('a',1,'pcs',['a'])],offers:[offer('a','X',1,600)],tariffs:{X:t(600,8),Y:t(9999,999)}},608));
test('17 delivery of distinct suppliers is added once each',()=>expectCost({needs:[need('a',1,'pcs',['a']),need('b',1,'pcs',['b']),need('c',1,'pcs',['c'])],offers:[offer('a','X',1,600),offer('b','X',1,600),offer('c','Y',1,700)],tariffs:{X:t(1200,40),Y:t(700,50)}},1990));
test('18 chooses split suppliers when total landed cost is lower',()=>{const r=optimizeBasket({needs:[need('a',1,'pcs',['a','aa']),need('b',1,'pcs',['b','bb'])],offers:[offer('a','X',1,500),offer('b','X',1,500),offer('aa','Y',1,350),offer('bb','Z',1,350)],tariffs:{X:t(1000,200),Y:t(0,0),Z:t(0,0)}});assert.equal(r.total_rub,700);});
test('19 chooses one supplier when split deliveries cost more',()=>{const r=optimizeBasket({needs:[need('a',1,'pcs',['a','aa']),need('b',1,'pcs',['b','bb'])],offers:[offer('a','X',1,500),offer('b','X',1,500),offer('aa','Y',1,450),offer('bb','Z',1,450)],tariffs:{X:t(1000,20),Y:t(0,100),Z:t(0,100)}});assert.equal(r.total_rub,1020);});
test('20 returns an empty valid basket for no needs',()=>assert.equal(optimizeBasket({needs:[],offers:[]}).total_rub,0));
test('21 all lines are present in successful result',()=>{const r=optimizeBasket({needs:[need('a',1,'pcs',['a']),need('b',1,'pcs',['b'])],offers:[offer('a','X',1,10),offer('b','Y',1,20)]});assert.equal(r.lines.length,2);});
test('22 does not return a partial basket on a later failure',()=>{const r=optimizeBasket({needs:[need('a',1,'pcs',['a']),need('b',1,'pcs',[])],offers:[offer('a','X',1,10)]});assert.equal(r.status,'no_feasible_basket');assert.deepEqual(r.lines,[]);});
test('23 uses only offers named by the normalized need',()=>assert.equal(optimizeBasket({needs:[need('a',1,'pcs',['expensive'])],offers:[offer('cheap','X',1,1),offer('expensive','Y',1,20)]}).lines[0].offer_id,'expensive'));
test('24 rejects duplicate offer identifiers',()=>assert.throws(()=>optimizeBasket({needs:[],offers:[offer('x','X',1,1),offer('x','Y',1,2)]}),/Duplicate offer_id/));
test('25 rejects duplicate need identifiers',()=>assert.throws(()=>optimizeBasket({needs:[need('x',1,'pcs',[]),need('x',1,'pcs',[])],offers:[]} ),/Duplicate need_id/));
test('26 rejects invalid negative prices',()=>assert.throws(()=>optimizeBasket({needs:[],offers:[offer('x','X',1,-1)]}),/Invalid offer data/));
test('27 rejects invalid pack counts',()=>assert.throws(()=>optimizeBasket({needs:[],offers:[offer('x','X',1,1,1.5)]}),/Invalid offer data/));
test('28 stock check occurs after required pack rounding',()=>assert.equal(optimizeBasket({needs:[need('a',2.01,'kg',['x'])],offers:[offer('x','X',1,1,2,'kg')]}).status,'no_feasible_basket'));
test('29 supplier order uses goods subtotal, before delivery',()=>assert.equal(optimizeBasket({needs:[need('a',1,'pcs',['x'])],offers:[offer('x','X',1,590)],tariffs:{X:t(600,100)}}).status,'no_feasible_basket'));
test('30 delivery cost does not count toward minimum',()=>assert.equal(optimizeBasket({needs:[need('a',1,'pcs',['x'])],offers:[offer('x','X',1,599)],tariffs:{X:t(600,999)}}).status,'no_feasible_basket'));
test('31 correct supplier merchandise and delivery breakdown',()=>{const r=optimizeBasket({needs:[need('a',2,'pcs',['x'])],offers:[offer('x','X',1,300)],tariffs:{X:t(600,20)}});assert.deepEqual(r.suppliers,[{supplier_id:'X',merchandise_rub:600,delivery_rub:20,total_rub:620}]);});
test('32 input order does not affect the minimum cost',()=>{const offers=[offer('a','X',1,100),offer('b','Y',1,90)];const a=optimizeBasket({needs:[need('a',1,'pcs',['a','b'])],offers});const b=optimizeBasket({needs:[need('a',1,'pcs',['b','a'])],offers:[...offers].reverse()});assert.equal(a.total_rub,b.total_rub);});
test('33 control catalog lines use supplied normalized offer IDs only',()=>{const r=optimizeBasket({needs:[need('milk',12,'l',['P011']),need('eggs',45,'pcs',['P043'])],offers:catalog,tariffs:{S3:t(1000,0)}});assert.equal(r.total_rub,1980);});
test('34 no offer stock gives the no-compatible-offer reason',()=>{const r=optimizeBasket({needs:[need('a',1,'pcs',['x'])],offers:[offer('x','X',1,1,0)]});assert.equal(r.reason,'no_compatible_in_stock_offer');});
test('35 MOQ failure identifies supplier constraints and never emits lines',()=>{const r=optimizeBasket({needs:[need('a',1,'pcs',['x'])],offers:[offer('x','X',1,1)],tariffs:{X:t(2)}});assert.equal(r.reason,'supplier_minimum_or_shared_stock_constraints');assert.deepEqual(r.lines,[]);});

test('36 compares exact optimizer to exhaustive oracle on 120 deterministic small baskets',()=>{
 let seed=812733;const rand=n=>{seed=(seed*1664525+1013904223)>>>0;return seed%n;};
 for(let c=0;c<120;c++){
  const offers=[];for(let i=0;i<5;i++)offers.push(offer(`o${c}-${i}`,`s${rand(3)}`,1+rand(3),1+rand(30),1+rand(5)));
  const needs=[];const count=1+rand(4);for(let i=0;i<count;i++){const ids=offers.filter(()=>rand(4)!==0).map(x=>x.offer_id);needs.push(need(`n${i}`,1+rand(6),'pcs',ids));}
  const tariffs={};for(let i=0;i<3;i++)tariffs[`s${i}`]=t(rand(35),rand(8));
  const input={needs,offers,tariffs};const actual=optimizeBasket(input),oracle=exhaustiveBasket(input);
  assert.equal(actual.status,oracle.status,`case ${c} feasibility`);if(actual.status==='optimal')assert.equal(actual.total_rub,oracle.total_rub,`case ${c} cost`);
 }
});

test('37 optimizes a 24-line equal-cost basket without enumerating every combination',()=>{
 const offers=Array.from({length:8},(_,i)=>offer(`P${String(i).padStart(3,'0')}`,'X',1,0,24));
 const ids=offers.map(x=>x.offer_id);
 const needs=Array.from({length:24},(_,i)=>need(`n${String(i).padStart(2,'0')}`,1,'pcs',ids));
 const start=performance.now();
 const r=optimizeBasket({needs,offers,tariffs:{X:t()},searchNodeLimit:10_000});
 assert.equal(r.status,'optimal');
 assert.equal(r.lines.length,24);
 assert.ok(r.lines.every(line=>line.offer_id==='P000'));
 assert.ok(performance.now()-start<2_000,'24-line optimization exceeded 2 seconds');
});

test('38 search-node budget fails safely without returning a partial basket',()=>{
 const offers=[offer('a','X',1,1),offer('b','X',1,2)];
 const needs=[need('a',1,'pcs',['a','b'])];
 assert.throws(()=>optimizeBasket({needs,offers,searchNodeLimit:1}),OptimizationLimitError);
 assert.throws(()=>optimizeBasket({needs,offers,searchNodeLimit:0}),/positive safe integer/);
});
