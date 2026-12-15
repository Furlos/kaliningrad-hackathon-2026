// Responsive scrub video: short GOP and complete local preload before interactive seeking.
export function mountVideoScrub(host: HTMLElement, getProgress: () => number) {
 const video = document.createElement('video');
 video.className = 'blender-scroll-video';
 video.muted = true; video.defaultMuted = true; video.playsInline = true;
 video.preload = 'auto'; video.disablePictureInPicture = true;
 video.poster = '/motion/hero-poster.jpg';
 video.setAttribute('aria-hidden', 'true');
 const reduced = matchMedia('(prefers-reduced-motion: reduce), (max-width:760px) and (max-height:650px)');
 let disposed=false, failed=false, visible=true, raf=0, shown=-1, requested=-1, last=0, position=0, initialized=false;

 const controller=new AbortController();
 const mobile=matchMedia('(max-width: 900px), (pointer: coarse)').matches;
 const hd='/motion/autosnab-scrub-hd-v2.mp4';
 const url=mobile?'/motion/mobile-v1.mp4':hd;
 let triedHD=false;
 video.setAttribute('webkit-playsinline','');
 video.setAttribute('muted','');
 let localUrl:string|undefined, triedDirect=false;
 const poster=document.createElement('img');poster.className='blender-scroll-poster';poster.alt='';
 poster.addEventListener('load',()=>{if(!disposed&&!failed)host.dataset.posterReady='true';});
 poster.src='/motion/hero-poster.jpg';
 const release=()=>{if(localUrl){URL.revokeObjectURL(localUrl);localUrl=undefined;}};
 const direct=()=>{if(disposed||failed)return;triedDirect=true;host.dataset.preload='stream';video.src=url;video.load();schedule();};
 const mediaError=()=>{requested=-1;if(localUrl&&!triedDirect){release();direct();}else if(mobile&&!triedHD){triedHD=true;video.src=hd;video.load();schedule();}else fail();};
 const cancel=()=>{if(raf)cancelAnimationFrame(raf);raf=0;last=0;};
 const show=()=>{
  if(disposed||failed||video.readyState<2||video.seeking)return;
  host.dataset.renderer='blender';host.dataset.media='video';
  const frame=Math.floor(video.currentTime*30+0.001);
  if(frame!==shown){shown=frame;host.dataset.videoTime=video.currentTime.toFixed(3);}
 };
 const fail=()=>{
  if(disposed||failed)return;
  failed=true;controller.abort();cancel();observer?.disconnect();video.remove();video.removeAttribute('src');video.load();release();host.dataset.preload='poster';
  delete host.dataset.renderer;delete host.dataset.media;delete host.dataset.videoTime;
  host.dataset.renderer='poster';
 };
 const tick=(ms:number)=>{
  raf=0;
  if(disposed||failed||!visible)return;
  if(Number.isFinite(video.duration)&&video.duration>0){
   const target=Math.max(0,Math.min(1,getProgress()));
   const dt=last?Math.min(50,ms-last):16.7;last=ms;
   if(!initialized||reduced.matches){position=target;initialized=true;}
   else {position+=(target-position)*(1-Math.exp(-dt/45));if(Math.abs(target-position)<1/900)position=target;}
   if(reduced.matches)return;
   const count=Math.max(1,Math.round(video.duration*30));
   const frame=Math.min(count-1,Math.round(position*(count-1)));
   // At most one seek in flight. A newer target replaces stale intermediate positions.
   if(!video.seeking&&video.readyState>=1&&frame!==requested){
    requested=frame;
    try{video.currentTime=Math.min(video.duration-.001,(frame+.25)/30);}catch{fail();return;}
   }else show();
  }
  if(Number.isFinite(video.duration)&&!video.seeking && Math.abs(position-getProgress())>1/900)raf=requestAnimationFrame(tick);
 };
 const schedule=()=>{if(!raf&&visible&&!disposed&&!failed)raf=requestAnimationFrame(tick);};
 const observer=typeof IntersectionObserver==='undefined'?undefined:new IntersectionObserver(entries=>{
  visible=entries[0]?.isIntersecting??true;if(visible)schedule();else cancel();
 });
 video.addEventListener('loadeddata',()=>{show();schedule();});
 video.addEventListener('loadedmetadata',schedule);
 host.addEventListener('story-progress',schedule);
 window.addEventListener('resize',schedule);
 video.addEventListener('seeked',()=>{show();schedule();});
 video.addEventListener('error',mediaError);
 host.append(poster,video);observer?.observe(host);
 host.dataset.preload='loading';
 const connection=(navigator as Navigator & {connection?:{saveData?:boolean}}).connection;
 if(reduced.matches||connection?.saveData){host.dataset.preload='poster';}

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
 return ()=>{host.removeEventListener('story-progress',schedule);window.removeEventListener('resize',schedule);disposed=true;controller.abort();cancel();observer?.disconnect();video.removeEventListener('error',mediaError);video.remove();video.removeAttribute('src');video.load();release();poster.remove();delete host.dataset.posterReady;delete host.dataset.preload;delete host.dataset.renderer;delete host.dataset.media;delete host.dataset.videoTime;};
}
