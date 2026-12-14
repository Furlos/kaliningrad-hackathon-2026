// Optional Blender backend. No image downloads until an enabled, valid local manifest exists.
type Manifest={enabled:boolean;count:number;fps:number;width:number;height:number;directory:string;prefix:string;extension:'webp'|'png';digits:number;first:number};
function valid(m:Manifest){return m.enabled===true&&Number.isInteger(m.count)&&m.count>1&&m.count<=720&&Number.isInteger(m.first)&&m.first>=0&&m.first<=1000&&Number.isInteger(m.digits)&&m.digits>=3&&m.digits<=6&&Number.isInteger(m.width)&&m.width>=320&&m.width<=1920&&Number.isInteger(m.height)&&m.height>=240&&m.height<=1920&&Number.isFinite(m.fps)&&m.fps>0&&/^\/motion\/[a-zA-Z0-9/_-]+\/$/.test(m.directory)&&/^[a-zA-Z0-9_-]+$/.test(m.prefix)&&['webp','png'].includes(m.extension);}
export function mountFrameSequence(host:HTMLElement,getProgress:()=>number){
 let dead=false,raf=0;const controller=new AbortController(),cache=new Map<number,ImageBitmap>(),pending=new Set<number>();let canvas:HTMLCanvasElement|undefined,observer:IntersectionObserver|undefined;let visible=true,failed=false,shown=-1;
 const dispose=()=>{dead=true;controller.abort();cancelAnimationFrame(raf);observer?.disconnect();cache.forEach(b=>b.close());cache.clear();canvas?.remove();delete host.dataset.renderer;};
 void (async()=>{try{
  const res=await fetch('/motion/manifest.json',{signal:controller.signal,cache:'no-cache'});if(!res.ok)return;const m:Manifest=await res.json();if(!valid(m)||dead)return;
  const c=document.createElement('canvas');canvas=c;c.className='blender-frame-canvas';c.width=m.width;c.height=m.height;c.setAttribute('aria-hidden','true');const ctx=c.getContext('2d');if(!ctx)return;
  const file=(i:number)=>m.directory+m.prefix+String(i+m.first).padStart(m.digits,'0')+'.'+m.extension;
  const fetchFrame=async(i:number)=>{if(dead||failed||cache.has(i)||pending.has(i)||i<0||i>=m.count||pending.size>=4)return;
   pending.add(i);try{const r=await fetch(file(i),{signal:controller.signal});if(!r.ok)throw Error('Missing frame');const b=await createImageBitmap(await r.blob());if(dead||failed){b.close();return;}cache.set(i,b);if(cache.size>22){const target=Math.round(getProgress()*(m.count-1));const far=[...cache.keys()].filter(k=>k!==shown&&k!==i).sort((a,b)=>Math.abs(b-target)-Math.abs(a-target))[0];if(far!==undefined){cache.get(far)?.close();cache.delete(far);}}}catch{if(!dead){failed=true;delete host.dataset.renderer;c.remove();cache.forEach(b=>b.close());cache.clear();}}finally{pending.delete(i);}
  };
  await fetchFrame(0);if(dead||failed||!cache.has(0))return;host.appendChild(c);
  observer=new IntersectionObserver(e=>{visible=e[0]?.isIntersecting??true;if(visible&&!raf&&!failed)raf=requestAnimationFrame(draw);});observer.observe(host);
  function draw(){raf=0;if(dead||failed||!visible||!ctx)return;const target=Math.round(Math.max(0,Math.min(1,getProgress()))*(m.count-1));void fetchFrame(target);for(const d of [1,-1,2,-2])void fetchFrame(target+d);
   const closest=cache.has(target)?target:[...cache.keys()].sort((a,b)=>Math.abs(a-target)-Math.abs(b-target))[0];
   if(closest!==undefined&&closest!==shown){const image=cache.get(closest);if(image){ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);shown=closest;host.dataset.renderer='blender';host.dataset.frame=String(shown);}}
   raf=requestAnimationFrame(draw);
  }raf=requestAnimationFrame(draw);
 }catch{/* Procedural scene stays available for missing manifest, WebP decode or network failure. */}})();return dispose;
}
