import { useEffect, useMemo, useRef, useState } from 'react';
import type { BasketLine, BasketQuote, SupplierInfo, Unit } from './types/procurement';
import './order-map.css';

const rub = (v: number) => new Intl.NumberFormat('ru-RU').format(v) + ' ₽';
const fmt = (v: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 }).format(v);
const unit: Record<Unit,string> = {kg:'кг',g:'г',l:'л',ml:'мл',pcs:'шт.'};
const groups: Record<string,string> = {'Молоко':'Молочные продукты','Масло сливочное':'Молочные продукты','Сливки':'Молочные продукты','Сыр':'Молочные продукты','Яйца':'Яйца','Мука':'Бакалея','Рис':'Бакалея','Масло растительное':'Бакалея','Курица':'Мясо и птица','Томаты':'Овощи'};
const short: Record<string,string> = {'Молоко':'Молоко','Масло сливочное':'Масло','Масло растительное':'Масло раст.','Яйца':'Яйца'};
const icons: Record<string,string> = {'Молоко':'МЛ','Масло сливочное':'МС','Яйца':'Я','Мука':'МУ','Рис':'Р','Томаты':'Т','Сыр':'С','Сливки':'СЛ','Курица':'К','Масло растительное':'МР'};
type Group = {name:string;lines:BasketLine[]};
type Item = {id:string;name:string;category:string;lines:BasketLine[];group?:string};
const label = (l:BasketLine) => {const attr=l.offer.name.match(/\d+[.,]\d+\s*%|[СC][01]/i)?.[0];return (short[l.offer.category]??l.offer.category)+(attr?' '+attr.replace('C','С'):'');};
function Portrait({category}:{category:string}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{let cleanup:(()=>void)|undefined,cancel=false;void import('./scene.mjs').then(m=>{if(!cancel&&ref.current)cleanup=m.mountOrderPortrait(ref.current,category);}).catch(()=>{});return()=>{cancel=true;cleanup?.();};},[category]);
 return <span className="om-portrait"><span className="om-model-fallback" aria-hidden="true">{icons[category]??'АС'}</span><canvas ref={ref} aria-hidden="true"/></span>;
}
const positions:Record<number,Array<[number,number]>>={1:[[50,22]],2:[[20,28],[80,28]],3:[[20,28],[80,28],[50,78]],4:[[19,23],[81,23],[19,77],[81,77]],5:[[50,16],[82,32],[77,78],[23,78],[18,32]],6:[[23,18],[77,18],[84,50],[77,82],[23,82],[16,50]]};
function pathFor(x:number,y:number,centerY=45){const a=x*10,b=y*7,c=500,d=centerY*7;const mx=(a+c)/2,my=(b+d)/2;return `M ${a} ${b} Q ${mx} ${my+(b<d?-18:18)} ${c} ${d}`;}
function PurchaseIcon(){return <svg viewBox="0 0 32 32" width="31" height="31" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 13h24l-3 15H7L4 13ZM9 13l4-9m10 9-4-9M12 18v5m8-5v5"/><path d="M3 13h26"/></svg>;}
export function OrderMap({quote,suppliers,onCompare,onList}:{quote:BasketQuote;suppliers:SupplierInfo[];onCompare:(line:BasketLine)=>void;onList:()=>void}){
 const grouped=useMemo(()=>{const map=new Map<string,BasketLine[]>();for(const line of quote.lines){const key=groups[line.offer.category]??line.offer.category;map.set(key,[...(map.get(key)??[]),line]);}return [...map.entries()].map(([name,lines]):Group=>({name,lines}));},[quote.lines]);
 const [filter,setFilter]=useState(''),[page,setPage]=useState(0),[selected,setSelected]=useState('');
 const stageRef=useRef<HTMLDivElement>(null),signalRef=useRef<HTMLSpanElement>(null);
 const categoryMode=quote.lines.length>4&&!filter;
 const raw:Item[]=categoryMode?grouped.map(g=>({id:'group:'+g.name,name:g.name,category:g.lines[0].offer.category,lines:g.lines,group:g.name})):quote.lines.filter(l=>!filter||(groups[l.offer.category]??l.offer.category)===filter).map(l=>({id:l.need.need_id,name:label(l),category:l.offer.category,lines:[l]}));
 const pageSize=categoryMode?6:4,activePage=Math.min(page,Math.max(0,Math.ceil(raw.length/pageSize)-1)),items=raw.slice(activePage*pageSize,(activePage+1)*pageSize),coords=positions[items.length]??[];
 const centerY=items.length===1?62:45;
 const signature=JSON.stringify(items.map(i=>[i.id,...i.lines.map(l=>[l.offer.offer_id,l.packs,l.goods_total_rub,l.fulfilled_quantity])]));
 // Single continuously travelling signal; CSS pixels keep it circular on every aspect ratio.
 useEffect(()=>{
  const stage=stageRef.current,dot=signalRef.current;
  if(!stage||!dot||!items.length)return;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let raf=0,visible=false,index=0,start:number|null=null,dirty=true;
  const travel=880,pause=500;
  type Segment={path:SVGPathElement;from:number;to:number;length:number};
  let segment:Segment|null=null;
  function hide(){if(dot)dot.style.opacity='0';}
  function measure():Segment|null{
   if(!stage)return null;
   const path=stage.querySelector<SVGPathElement>('[data-signal-path="'+index+'"]');
   const node=stage.querySelectorAll<HTMLElement>('.om-node')[index],center=stage.querySelector<HTMLElement>('.om-center');
   if(!path||!node||!center)return null;
   const matrix=path.getScreenCTM();
   if(!matrix)return null;
   const length=path.getTotalLength(),a=node.getBoundingClientRect(),b=center.getBoundingClientRect();
   const screen=(at:number)=>path.getPointAtLength(at).matrixTransform(matrix);
   const outside=(at:number,r:DOMRect)=>{const p=screen(at);return Math.hypot(p.x-r.left-r.width/2,p.y-r.top-r.height/2)>=r.width/2+3;};
   let from=0,to=length;
   for(let i=0;i<=80;i++){const at=length*i/80;if(outside(at,a)){from=at;break;}}
   for(let i=80;i>=0;i--){const at=length*i/80;if(outside(at,b)){to=at;break;}}
   return to>from?{path,from,to,length}:null;
  }
  function frame(now:number){
   raf=0;
   if(!visible||document.hidden||motion.matches||!stage||!dot){hide();start=null;return;}
   if(start===null){start=now;dirty=true;}
   let elapsed=now-start;
   if(elapsed>=travel+pause){const steps=Math.floor(elapsed/(travel+pause));index=(index+steps)%items.length;start+=steps*(travel+pause);elapsed=now-start;dirty=true;}
   if(dirty){segment=measure();dirty=false;}
   dot.dataset.cycleIndex=String(index);
   dot.dataset.phase=elapsed<travel?'travel':'pause';
   if(segment&&elapsed<travel){
    const t=Math.min(1,elapsed/travel),p=segment.path.getPointAtLength(segment.from+(segment.to-segment.from)*t);
    dot.style.left=(p.x/10)+'%';dot.style.top=(p.y/7)+'%';dot.style.opacity=String(Math.min(1,t*12,(1-t)*12));
   }else hide();
   raf=requestAnimationFrame(frame);
  }
  function sync(){if(raf)cancelAnimationFrame(raf);raf=0;hide();start=null;dirty=true;if(visible&&!document.hidden&&!motion.matches)raf=requestAnimationFrame(frame);}
  const io=new IntersectionObserver(entries=>{visible=Boolean(entries[0]?.isIntersecting);sync();},{threshold:.08});
  io.observe(stage);
  const ro=new ResizeObserver(()=>{dirty=true;});ro.observe(stage);
  document.addEventListener('visibilitychange',sync);motion.addEventListener('change',sync);
  return()=>{cancelAnimationFrame(raf);io.disconnect();ro.disconnect();document.removeEventListener('visibilitychange',sync);motion.removeEventListener('change',sync);hide();};
 },[signature,items.length,centerY]);
 const current=items.find(i=>i.id===selected)??items[0],line=current&&!current.group?current.lines[0]:undefined;
 const sb=line?quote.suppliers.find(s=>s.supplier_id===line.offer.supplier_id):undefined;
 const supplier=line?suppliers.find(s=>s.supplier_id===line.offer.supplier_id):undefined;
 const choose=(f:string)=>{setFilter(f);setPage(0);setSelected('');};
 return <div className="om-root" data-testid="order-map">
  <div className="om-toolbar"><div><strong>{quote.lines.length} поз. · {grouped.length} катег.</strong><small>Нейронная карта закупки</small></div><div className="om-filters" aria-label="Категории"><button type="button" aria-pressed={!filter} onClick={()=>choose('')}>Все</button>{grouped.map(g=><button type="button" key={g.name} aria-pressed={filter===g.name} onClick={()=>choose(g.name)}>{g.name} <span>{g.lines.length}</span></button>)}</div></div>
  <div ref={stageRef} className="om-stage" data-count={items.length} data-grouped={categoryMode}>
   <svg className="om-background" viewBox="0 0 1000 700" preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="om-grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" stroke="#bce6a0" strokeOpacity=".075" fill="none"/><circle cx="0" cy="0" r="1.1" fill="#bce6a0" opacity=".27"/></pattern><linearGradient id="om-edge" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#92bb80"/><stop offset="1" stopColor="#d1efaf"/></linearGradient><filter id="om-glow"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><rect width="1000" height="700" fill="url(#om-grid)"/>{Array.from({length:11},(_,i)=><path key={i} d={`M-20 ${574+i*9} C180 ${430+i*10},300 ${680+i*8},500 ${565+i*9} S840 ${500+i*9},1020 ${590+i*7}`} fill="none" stroke="#a1ce8e" strokeWidth=".7" opacity=".12"/>)}{coords.map(([x,y],i)=><g key={items[i].id}><path d={pathFor(x,y,centerY)} stroke="#9bd395" strokeWidth="7" opacity=".12" fill="none"/><path data-signal-path={i} d={pathFor(x,y,centerY)} stroke="url(#om-edge)" strokeWidth="1.6" opacity=".85" fill="none"/></g>)}</svg>
   <span ref={signalRef} className="om-travel-signal" data-testid="order-signal" aria-hidden="true"/>
   <div className="om-stage-label"><span className="om-live-dot"/> {categoryMode?'Категории заказа':filter||'Карта заказа'}<small> · {quote.source==='api'?'расчёт API':'демо-расчёт'}</small></div>
   <div className="om-center" style={{left:'50%',top:centerY+'%'}}><PurchaseIcon/><strong>Заказ</strong><b>{rub(quote.total_rub)}</b><small>{quote.mode==='single'?'Без доставки':`Доставка ${rub(quote.delivery_total_rub)}`}</small><span>{quote.suppliers.length} пост. · {quote.lines.length} поз.</span></div>
   {items.map((item,i)=>{const [x,y]=coords[i];const l=item.lines[0],goods=item.lines.reduce((sum,n)=>sum+n.goods_total_rub,0);return <button key={item.id} type="button" data-testid={item.group?'category-node':'product-node'} className={'om-node'+(current?.id===item.id?' om-selected':'')} style={{left:x+'%',top:y+'%'}} aria-label={item.group?`${item.name}, ${item.lines.length} позиций. Открыть категорию`:`${l.offer.name}, поставщик ${l.offer.supplier_id}, ${rub(goods)}. Подробности`} aria-pressed={current?.id===item.id} onClick={()=>item.group?choose(item.group):setSelected(item.id)}>
    <Portrait category={item.category}/><strong title={item.group?item.name:l.offer.name}>{item.name}</strong><small>{item.group?`${item.lines.length} поз. · ${rub(goods)}`:`${fmt(l.fulfilled_quantity)} ${unit[l.offer.base_unit]} · ${rub(goods)}`}</small><span className="om-supplier-tag">{item.group?'Открыть категорию':`Поставщик ${l.offer.supplier_id}`}</span></button>;})}
   <div className="om-stage-foot"><span>Данные из расчёта · модели иллюстративные</span>{raw.length>pageSize&&<div className="om-pager"><button type="button" disabled={activePage===0} onClick={()=>{setPage(activePage-1);setSelected('');}}>‹</button><span>{activePage+1}/{Math.ceil(raw.length/pageSize)}</span><button type="button" disabled={(activePage+1)*pageSize>=raw.length} onClick={()=>{setPage(activePage+1);setSelected('');}}>›</button></div>}</div>
  </div>
  {line&&<section className="om-detail" aria-label="Подробности товара"><div className="om-detail-heading"><div><small>ВЫБРАННЫЙ ТОВАР · {line.offer.offer_id}</small><h3>{line.offer.name}</h3></div><strong>{rub(line.goods_total_rub)}</strong></div><div className="om-facts"><div><small>Фасовка</small><b>{line.packs} × {fmt(line.offer.pack_quantity)} {unit[line.offer.base_unit]}</b></div><div><small>Излишек</small><b>{fmt(line.surplus_quantity)} {unit[line.offer.base_unit]}</b></div><div><small>Остаток</small><b>{line.offer.stock_packs} уп.</b></div><div><small>Цена упаковки</small><b>{rub(line.offer.pack_price_rub)}</b></div></div>
   <div className="om-detail-supplier"><div><small>ПОСТАВЩИК · СИНТЕТИЧЕСКИЙ КАТАЛОГ</small><b>{supplier?.display_name||'Поставщик '+line.offer.supplier_id}</b><span>{supplier? `${supplier.offer_count} предложений · в наличии ${supplier.in_stock_count}`:line.offer.supplier_id}</span></div><div><small>Минимальный заказ</small><b>{sb?rub(sb.min_order_rub):'—'}</b><small>Доставка по заказу: {quote.mode==='single'?'не учитывается':sb?rub(sb.delivery_rub):'—'}</small></div></div>
   {line.explanation&&<p className="om-explanation">{line.explanation}</p>}<div className="om-detail-actions"><button type="button" className="button button-secondary" onClick={()=>onCompare(line)}>Сравнить</button><button type="button" className="button button-secondary" onClick={onList}>Редактировать в списке</button></div>
  </section>}
  <section className="om-suppliers" aria-label="Поставщики заказа"><h3>Поставщики заказа</h3>{quote.suppliers.map(s=><div key={s.supplier_id}><span><b>Поставщик {s.supplier_id}</b><small>{quote.lines.filter(l=>l.offer.supplier_id===s.supplier_id).length} поз. · товары {rub(s.goods_total_rub)}</small></span><span><b>{rub(s.goods_total_rub+s.delivery_rub)}</b><small>{quote.mode==='single'?'Без доставки':`Доставка ${rub(s.delivery_rub)} · мин. ${rub(s.min_order_rub)}`}</small></span></div>)}</section>
  <p className="om-explanation">{quote.explanation}</p>
 </div>;
}
