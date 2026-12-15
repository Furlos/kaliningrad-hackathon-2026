import {useEffect,useRef,useState} from 'react';
import {mountFrameSequence} from './frameSequence';
import {mountVideoScrub} from './videoScrub';
const chapters=[
 {at:0,tag:'01 / ЗАКУПКА',title:'Закупка.',em:'Без рутины.',text:'От списка шеф-повара до рассчитанной корзины. АвтоСнаб AI подбирает товары, проверяет остатки и считает полную стоимость.',note:'Без регистрации · Реальный каталог',scene:'ПРОДУКТЫ / АВТОСНАБ',metric:'',detail:''},
 {at:.20,tag:'02 / ПОДБОР',title:'От слов',em:'к товарам.',text:'Опишите потребность привычным языком. Система разделит заявку на позиции и проверит обязательные характеристики.',note:'Количество · Фасовка · Характеристики',scene:'КАТЕГОРИИ / ПОДБОР',metric:'10',detail:'категорий в каталоге'},
 {at:.43,tag:'03 / СВЕЖИЕ ПРОДУКТЫ',title:'Свежесть',em:'в деталях.',text:'Сливовидные, круглые, черри — сорт и форма имеют значение. Замены допускаются только по вашим условиям.',note:'Томаты · Форма · Остатки',scene:'ТОМАТЫ / СВЕЖИЕ',metric:'',detail:''},
 {at:.65,tag:'04 / ХАРАКТЕРИСТИКИ',title:'Точность',em:'в цифрах.',text:'Жирность молока, размер упаковки масла и категория яиц — обязательные параметры сохраняются при расчёте.',note:'3,2% · 82,5% · С1',scene:'МОЛОЧНЫЕ / ЯЙЦА',metric:'',detail:''},
 {at:.82,tag:'05 / КАТАЛОГ',title:'Весь каталог.',em:'Под рукой.',text:'Предложения пяти поставщиков, фасовки и остатки в одном рабочем пространстве. Сравнение по полной стоимости.',note:'50 предложений · 5 поставщиков',scene:'КАТАЛОГ / АССОРТИМЕНТ',metric:'50',detail:'официальных предложений'},
 {at:1,tag:'06 / РЕЗУЛЬТАТ',title:'Одна закупка.',em:'Одна сумма.',text:'12 л пастеризованного молока 3,2% и 45 яиц С1. Система сравнивает допустимые варианты, минимальный заказ и доставку.',note:'Пример из официального сценария · S3',scene:'КОРЗИНА / РАСЧЁТ',metric:'',detail:''}
];
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
function chapterAt(p:number){return chapters.reduce((best,c,i)=>Math.abs(c.at-p)<Math.abs(chapters[best].at-p)?i:best,0);}
export default function ScrollStory(){
 const track=useRef<HTMLElement>(null),stage=useRef<HTMLDivElement>(null),visual=useRef<HTMLDivElement>(null),meter=useRef<HTMLDivElement>(null);
 const progress=useRef(0);const [chapter,setChapter]=useState(0),[reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce), (max-width:760px) and (max-height:650px)').matches),[manual,setManual]=useState(0);
 const selected=reduced?manual:chapter,c=chapters[selected];
 useEffect(()=>{const q=matchMedia('(prefers-reduced-motion: reduce), (max-width:760px) and (max-height:650px)');const cb=()=>setReduced(q.matches);q.addEventListener('change',cb);return()=>q.removeEventListener('change',cb);},[]);
 useEffect(()=>{const el=visual.current;if(!el)return;let alive=true,stop:(()=>void)|undefined;
  void import('./scene.mjs').then(({mountSupplyScene})=>{if(alive)try{stop=mountSupplyScene(el);}catch{el.dataset.scene='fallback';}}).catch(()=>{el.dataset.scene='fallback';});
  return()=>{alive=false;stop?.();};
 },[]);
 useEffect(()=>{const el=visual.current;if(!el)return;return mountVideoScrub(el,()=>progress.current,()=>mountFrameSequence(el,()=>progress.current));},[]);
 useEffect(()=>{let raf=0;const update=()=>{raf=0;const a=track.current,b=stage.current;if(!a||!b)return;const nav=document.querySelector<HTMLElement>('.landing-nav')?.offsetHeight??82;
  const p=reduced?chapters[manual].at:clamp((nav-a.getBoundingClientRect().top)/Math.max(1,a.offsetHeight-b.offsetHeight));
  progress.current=p;a.dataset.progress=p.toFixed(4);a.dataset.chapter=String(chapterAt(p));if(visual.current)visual.current.dataset.progress=String(p);if(meter.current)meter.current.style.transform='scaleX('+p+')';setChapter(chapterAt(p));
 };const schedule=()=>{if(!raf)raf=requestAnimationFrame(update);};window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);schedule();return()=>{cancelAnimationFrame(raf);window.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);};},[reduced,manual]);
 const go=(i:number)=>{if(reduced){setManual(i);return;}const a=track.current,b=stage.current;if(!a||!b)return;const nav=document.querySelector<HTMLElement>('.landing-nav')?.offsetHeight??82;window.scrollTo({top:window.scrollY+a.getBoundingClientRect().top-nav+(a.offsetHeight-b.offsetHeight)*chapters[i].at,behavior:'smooth'});};
 return <section ref={track} id="story" className={'scroll-story'+(reduced?' story-reduced':'')} data-progress="0" data-chapter="0">
  <div ref={stage} className="story-sticky">
   <div className="story-grain" aria-hidden="true"/>
   <div className="story-inner">
    <div className="story-copy">
     <div key={selected} className="story-copy-change"><div className="editorial-kicker"><span className="tiny-dot"/>{c.tag}</div>{selected===0?<h1>Закупка.<br/><em>Без рутины.</em></h1>:<h2>{c.title}<br/><em>{c.em}</em></h2>}<p>{c.text}</p></div>
     <div className="hero-actions"><a className="pill pill-cream" href="/app">Начать закупку <span>↗</span></a><a className="hero-text-link" href="#how">Как это устроено <span>↓</span></a></div>
     <div className="hero-note">{c.note}</div>
    </div>
    <div className={'story-visual scene-chapter-'+selected}>
     <div className="story-orbit" aria-hidden="true"/><div className="story-orbit orbit-inner" aria-hidden="true"/>
     <div className="story-scene-caption">{c.scene}</div>
     <div ref={visual} className="supply-scene story-scene" data-progress="0" aria-label="Интерактивная композиция продуктов АвтоСнаб"><img className="scene-fallback" src="/supply-fallback.svg" alt="Товары для ресторанной закупки"/></div>
     {c.metric&&<div className="story-metric" key={selected}><strong>{c.metric}</strong><span>{c.detail}</span></div>}
     {selected===5&&<div className="story-receipt"><div className="story-receipt-top"><span>АВТОСНАБ / S3</span><span>РАСЧЁТ</span></div><div>Молоко <b>1 140 ₽</b></div><div>Яйца <b>840 ₽</b></div><div>Доставка <b>0 ₽</b></div><strong>1 980 ₽</strong><small>Излишек: 45 яиц</small></div>}
    </div>
   </div>
   <div className="story-footer"><div className="story-progress"><div className="story-progress-fill" ref={meter}/></div><div className="story-footer-row"><div className="story-chapters" aria-label="Этапы визуальной истории">{chapters.map((item,k)=><button type="button" key={item.tag} aria-label={'Этап '+(k+1)+': '+item.title+' '+item.em} aria-current={selected===k?'step':undefined} onClick={()=>go(k)}><span>{String(k+1).padStart(2,'0')}</span><i/></button>)}</div><span className="story-scroll-hint">{selected===5?'ДАЛЕЕ — КАК ЭТО РАБОТАЕТ':'ПРОКРУЧИВАЙТЕ, ЧТОБЫ ИССЛЕДОВАТЬ'} <b>↓</b></span><a className="story-skip" href="#how">Пропустить <span>↗</span></a></div></div>
  </div>
 </section>;
}
