// HD scrub video: short GOP and complete local preload before interactive seeking.
export function mountVideoScrub(host: HTMLElement, getProgress: () => number, fallback: () => () => void) {
 const video = document.createElement('video');
 video.className = 'blender-scroll-video';
 video.muted = true; video.defaultMuted = true; video.playsInline = true;
 video.preload = 'auto'; video.disablePictureInPicture = true;
 video.poster = '/motion/hero-poster.jpg';
 video.setAttribute('aria-hidden', 'true');
 const reduced = matchMedia('(prefers-reduced-motion: reduce), (max-width:760px) and (max-height:650px)');
 let disposed=false, failed=false, visible=true, raf=0, shown=-1, requested=-1, last=0, position=0, initialized=false;
 let stopFallback: (() => void) | undefined;
 const controller=new AbortController();
 const url='/motion/autosnab-scrub-hd-v2.mp4';
 let localUrl:string|undefined, triedDirect=false;
 const poster=document.createElement('img');poster.className='blender-scroll-poster';poster.alt='';
 poster.addEventListener('load',()=>{if(!disposed&&!failed)host.dataset.posterReady='true';});
 poster.src='/motion/hero-poster.jpg';
 const release=()=>{if(localUrl){URL.revokeObjectURL(localUrl);localUrl=undefined;}};
 const direct=()=>{if(disposed||failed)return;triedDirect=true;host.dataset.preload='stream';video.src=url;schedule();};
 const mediaError=()=>{if(localUrl&&!triedDirect){release();direct();}else fail();};
 const cancel=()=>{if(raf)cancelAnimationFrame(raf);raf=0;last=0;};
 const show=()=>{
  if(disposed||failed||video.readyState<2||video.seeking)return;
  host.dataset.renderer='blender';host.dataset.media='video';
  const frame=Math.floor(video.currentTime*30+0.001);
  if(frame!==shown){shown=frame;host.dataset.videoTime=video.currentTime.toFixed(3);}
 };
 const fail=()=>{
  if(disposed||failed)return;
  failed=true;controller.abort();cancel();observer?.disconnect();video.remove();video.removeAttribute('src');video.load();release();poster.remove();delete host.dataset.posterReady;delete host.dataset.preload;
  delete host.dataset.renderer;delete host.dataset.media;delete host.dataset.videoTime;
  stopFallback=fallback();
 };
 const tick=(ms:number)=>{
  raf=0;
  if(disposed||failed||!visible)return;
  if(Number.isFinite(video.duration)&&video.duration>0){
   const target=Math.max(0,Math.min(1,getProgress()));
   const dt=last?Math.min(50,ms-last):16.7;last=ms;
   if(!initialized||reduced.matches){position=target;initialized=true;}
   else {position+=(target-position)*(1-Math.exp(-dt/45));if(Math.abs(target-position)<1/900)position=target;}
   const count=Math.max(1,Math.round(video.duration*30));
   const frame=Math.min(count-1,Math.round(position*(count-1)));
   // At most one seek in flight. A newer target replaces stale intermediate positions.
   if(!video.seeking&&video.readyState>=1&&frame!==requested){
    requested=frame;
    try{video.currentTime=Math.min(video.duration-.001,(frame+.25)/30);}catch{fail();return;}
   }else show();
  }
  raf=requestAnimationFrame(tick);
 };
 const schedule=()=>{if(!raf&&visible&&!disposed&&!failed)raf=requestAnimationFrame(tick);};
 const observer=typeof IntersectionObserver==='undefined'?undefined:new IntersectionObserver(entries=>{
  visible=entries[0]?.isIntersecting??true;if(visible)schedule();else cancel();
 });
 video.addEventListener('loadeddata',show);
 video.addEventListener('seeked',()=>{show();schedule();});
 video.addEventListener('error',mediaError);
 host.append(poster,video);observer?.observe(host);
 host.dataset.preload='loading';
 const connection=(navigator as Navigator & {connection?:{saveData?:boolean}}).connection;
 if(connection?.saveData){direct();}
 else void (async()=>{
  try{
   const response=await fetch(url,{signal:controller.signal,cache:'force-cache'});
   if(!response.ok)throw new Error('Motion download failed');
   const blob=await response.blob();
   if(disposed||failed)return;
   if(!blob.size)throw new Error('Empty motion video');
   localUrl=URL.createObjectURL(blob);
   host.dataset.preload='complete';
   video.src=localUrl;schedule();
  }catch{if(!disposed&&!failed)direct();}
 })();
 return ()=>{disposed=true;controller.abort();cancel();observer?.disconnect();video.removeEventListener('error',mediaError);video.remove();video.removeAttribute('src');video.load();release();poster.remove();delete host.dataset.posterReady;delete host.dataset.preload;stopFallback?.();delete host.dataset.renderer;delete host.dataset.media;delete host.dataset.videoTime;};
}
