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
const positions:Record<number,Array<[number,number]>>={1:[[50,22]],2:[[20,24],[80,24]],3:[[20,24],[80,24],[50,81]],4:[[19,22],[81,22],[19,79],[81,79]],5:[[50,16],[82,32],[77,78],[23,78],[18,32]],6:[[23,18],[77,18],[84,50],[77,82],[23,82],[16,50]]};
function pathFor(x:number,y:number,centerY=45){const a=x*10,b=y*7,c=500,d=centerY*7;const mx=(a+c)/2,my=(b+d)/2;return `M ${a} ${b} Q ${mx} ${my+(b<d?-18:18)} ${c} ${d}`;}
function PurchaseIcon(){return <svg viewBox="0 0 32 32" width="31" height="31" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 13h24l-3 15H7L4 13ZM9 13l4-9m10 9-4-9M12 18v5m8-5v5"/><path d="M3 13h26"/></svg>;}
export function OrderMap({quote,suppliers,onCompare,onList}:{quote:BasketQuote;suppliers:SupplierInfo[];onCompare:(line:BasketLine)=>void;onList:()=>void}){
 const grouped=useMemo(()=>{const map=new Map<string,BasketLine[]>();for(const line of quote.lines){const key=groups[line.offer.category]??line.offer.category;map.set(key,[...(map.get(key)??[]),line]);}return [...map.entries()].map(([name,lines]):Group=>({name,lines}));},[quote.lines]);
 const [filter,setFilter]=useState(''),[page,setPage]=useState(0),[selected,setSelected]=useState('');
 const stageRef=useRef<HTMLDivElement>(null),animationRef=useRef<SVGGElement>(null);
 const categoryMode=quote.lines.length>4&&!filter;
 const raw:Item[]=categoryMode?grouped.map(g=>({id:'group:'+g.name,name:g.name,category:g.lines[0].offer.category,lines:g.lines,group:g.name})):quote.lines.filter(l=>!filter||(groups[l.offer.category]??l.offer.category)===filter).map(l=>({id:l.need.need_id,name:label(l),category:l.offer.category,lines:[l]}));
 const pageSize=categoryMode?6:4,activePage=Math.min(page,Math.max(0,Math.ceil(raw.length/pageSize)-1)),items=raw.slice(activePage*pageSize,(activePage+1)*pageSize),coords=positions[items.length]??[];
 const centerY=items.length===1?62:45;
 const signature=JSON.stringify(items.map(i=>[i.id,...i.lines.map(l=>[l.offer.offer_id,l.packs,l.goods_total_rub,l.fulfilled_quantity])]));
 // Deform the actual connection, not a second travelling graphic.
 useEffect(()=>{
  const stage=stageRef.current,graph=animationRef.current;
  if(!stage||!graph||!items.length)return;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const paths=Array.from(graph.querySelectorAll<SVGPathElement>('[data-signal-path]'));
  const original=paths.map(p=>p.getAttribute('data-base-d')??p.getAttribute('d')??'');
  let resting=[...original];
  const duration=1900,pause=500;
  let raf=0,start:number|null=null,visible=false,index=-1;
  type Sample={x:number;y:number;nx:number;ny:number;u:number};
  type Edge={samples:Sample[];inverse:DOMMatrix;amplitude:number};
  let geometries:(Edge|null)[]=[],geometry:Edge|null=null,dirty=true;
  function reset(){
   paths.forEach((path,i)=>{path.setAttribute('d',resting[i]);path.removeAttribute('data-active');});
   graph?.setAttribute('data-phase','rest');
   stage?.style.setProperty('--om-arrival','0');
  }
  function measure(i:number):Edge|null{
   const path=paths[i];if(!path||!stage)return null;
   path.setAttribute('d',original[i]);
   const matrix=path.getScreenCTM();if(!matrix)return null;
   const node=stage.querySelectorAll<HTMLElement>('.om-node')[i],center=stage.querySelector<HTMLElement>('.om-center');
   if(!node||!center)return null;
   const a=node.getBoundingClientRect(),b=center.getBoundingClientRect(),length=path.getTotalLength();
   const screen=(at:number)=>path.getPointAtLength(at).matrixTransform(matrix);
   const outside=(at:number,r:DOMRect)=>{const p=screen(at);return Math.hypot(p.x-r.left-r.width/2,p.y-r.top-r.height/2)>=r.width/2;};
   let from=0,to=length;
   for(let j=0;j<=120;j++){const at=length*j/120;if(outside(at,a)){from=at;break;}}
   for(let j=120;j>=0;j--){const at=length*j/120;if(outside(at,b)){to=at;break;}}
   if(to<=from)return null;
   const samples:Sample[]=[];let previous:DOMPoint|undefined,pixels=0;
   // Include the concealed endpoints so the actual line stays attached to both circles.
   for(let j=0;j<=96;j++){
    const at=length*j/96,p=screen(at),q=screen(Math.max(0,at-.8)),r=screen(Math.min(length,at+.8));
    const dx=r.x-q.x,dy=r.y-q.y,n=Math.hypot(dx,dy)||1;
    if(previous&&at>=from&&at<=to)pixels+=Math.hypot(p.x-previous.x,p.y-previous.y);
    previous=p;samples.push({x:p.x,y:p.y,nx:-dy/n,ny:dx/n,u:(at-from)/(to-from)});
   }
   return {samples,inverse:matrix.inverse(),amplitude:Math.max(7,Math.min(18,pixels*.22))};
  }
  // Permanent, fine serpentine links. Their amplitude tapers at both rims,
  // especially near the receiving order. The moving disturbance is additive.
  function restOffset(edge:Edge,u:number){
   if(u<=0||u>=1)return 0;
   return Math.min(9,edge.amplitude*.72)*Math.pow(Math.sin(Math.PI*u),.65)*Math.pow(1-u,.45)*Math.sin(2*Math.PI*1.65*u);
  }
  function restPath(edge:Edge){
   return edge.samples.map((p,j)=>{
    const offset=restOffset(edge,p.u);
    const v=new DOMPoint(p.x+p.nx*offset,p.y+p.ny*offset).matrixTransform(edge.inverse);
    return (j?'L':'M')+v.x.toFixed(2)+' '+v.y.toFixed(2);
   }).join(' ');
  }
  function rebuild(){
   geometries=paths.map((_,i)=>measure(i));
   resting=geometries.map((edge,i)=>edge?restPath(edge):original[i]);
   paths.forEach((path,i)=>{path.setAttribute('data-rest-d',resting[i]);path.setAttribute('d',resting[i]);});
   reset();
  }
  function draw(edge:Edge,t:number){
   const path=paths[index];if(!path||!graph)return;
   // A plucked elastic connection: local displacement grows, reverses and
   // decays as the disturbance travels. No rigid wave object is translated.
   const front=-.22+1.48*t;
   const life=Math.sin(Math.PI*t)**.7;
   let maxBend=0;
   const d=edge.samples.map((p,j)=>{
    const u=p.u;
    let offset=0;
    if(u>0&&u<1){
     const x=u-front;
     const crest=Math.exp(-Math.pow(x/.145,2));
     const trough=Math.exp(-Math.pow((x+.23)/.17,2));
     const rebound=Math.exp(-Math.pow((x+.43)/.19,2));
     const envelope=Math.sin(Math.PI*u)**.5;
     // Progressive damping towards the receiving node, with a smooth
     // narrowing of the entire packet during the final third of its journey.
     const arrival=Math.max(0,Math.min(1,(t-.58)/.42));
     const taper=1-arrival*arrival*(3-2*arrival);
     const distanceDamping=Math.pow(1-u,.8);
     offset=edge.amplitude*life*envelope*distanceDamping*taper*(crest-.82*trough+.30*rebound);
    }
    maxBend=Math.max(maxBend,Math.abs(offset));
    const total=restOffset(edge,u)+offset;
    const v=new DOMPoint(p.x+p.nx*total,p.y+p.ny*total).matrixTransform(edge.inverse);
    return (j?'L':'M')+v.x.toFixed(2)+' '+v.y.toFixed(2);
   }).join(' ');
   path.setAttribute('d',d);path.setAttribute('data-active','true');
   graph.dataset.progress=t.toFixed(3);graph.dataset.bend=maxBend.toFixed(2);
  }
  function frame(now:number){
   raf=0;
   if(!visible||document.hidden||motion.matches){reset();start=null;return;}
   if(start===null)start=now;
   const elapsed=now-start,cycle=Math.floor(elapsed/(duration+pause)),local=elapsed%(duration+pause),next=cycle%paths.length;
   if(dirty){rebuild();dirty=false;index=-1;}
   if(next!==index){reset();index=next;geometry=geometries[index]??null;}
   graph!.dataset.cycleIndex=String(index);
   if(local<duration&&geometry){
    graph!.dataset.phase='travel';draw(geometry,local/duration);stage!.style.setProperty('--om-arrival','0');
   }else{
    if(paths[index].hasAttribute('data-active')){paths[index].setAttribute('d',resting[index]);paths[index].removeAttribute('data-active');}
    graph!.dataset.phase='pause';graph!.dataset.bend='0';
    const ring=Math.max(0,Math.min(1,(local-duration)/440));
    stage!.style.setProperty('--om-arrival',String((1-ring)*.6));stage!.style.setProperty('--om-ring-scale',String(1+ring*.18));
   }
   raf=requestAnimationFrame(frame);
  }
  function sync(){cancelAnimationFrame(raf);raf=0;reset();start=null;index=-1;dirty=true;if(visible&&!document.hidden&&!motion.matches)raf=requestAnimationFrame(frame);}
  const io=new IntersectionObserver(entries=>{visible=Boolean(entries[0]?.isIntersecting);sync();},{threshold:.08});io.observe(stage);
  rebuild();dirty=false;
  const ro=new ResizeObserver(()=>{dirty=true;if(!visible||motion.matches){rebuild();dirty=false;}});ro.observe(stage);
  document.addEventListener('visibilitychange',sync);motion.addEventListener('change',sync);
  return()=>{cancelAnimationFrame(raf);io.disconnect();ro.disconnect();document.removeEventListener('visibilitychange',sync);motion.removeEventListener('change',sync);reset();};
 },[signature,items.length,centerY]);
 const current=items.find(i=>i.id===selected)??items[0],line=current&&!current.group?current.lines[0]:undefined;
 const sb=line?quote.suppliers.find(s=>s.supplier_id===line.offer.supplier_id):undefined;
 const supplier=line?suppliers.find(s=>s.supplier_id===line.offer.supplier_id):undefined;
 const choose=(f:string)=>{setFilter(f);setPage(0);setSelected('');};
 return <div className="om-root" data-testid="order-map">
  <div className="om-toolbar"><div><strong>{quote.lines.length} поз. · {grouped.length} катег.</strong><small>Нейронная карта закупки</small></div><div className="om-filters" aria-label="Категории"><button type="button" aria-pressed={!filter} onClick={()=>choose('')}>Все</button>{grouped.map(g=><button type="button" key={g.name} aria-pressed={filter===g.name} onClick={()=>choose(g.name)}>{g.name} <span>{g.lines.length}</span></button>)}</div></div>
  <div ref={stageRef} className="om-stage" data-count={items.length} data-grouped={categoryMode}>
   <svg className="om-background" viewBox="0 0 1000 700" preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="om-grid" width="42" height="42" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="1.15" fill="#c6dfbd" opacity=".14"/></pattern></defs><rect width="1000" height="700" fill="url(#om-grid)"/><g ref={animationRef} data-testid="order-signal" data-phase="rest">{coords.map(([x,y],i)=><g key={items[i].id}><path data-signal-path={i} d={pathFor(x,y,centerY)} data-base-d={pathFor(x,y,centerY)} className="om-elastic-link" stroke="#a4c5a0" strokeWidth="1.25" opacity=".50" vectorEffect="non-scaling-stroke" fill="none"/></g>)}</g></svg>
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
