// Scroll-controlled local MP4. Never plays audio or intercepts document scrolling.
export function mountVideoScrub(host: HTMLElement, getProgress: () => number, fallback: () => () => void) {
 const video = document.createElement('video');
 video.className = 'blender-scroll-video';
 video.muted = true; video.defaultMuted = true; video.playsInline = true;
 video.preload = 'auto'; video.disablePictureInPicture = true;
 video.setAttribute('aria-hidden', 'true');
 let disposed = false, failed = false, visible = true, raf = 0;
 let stopFallback: (() => void) | undefined;
 const cancel = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
 const show = () => {
  if (!disposed && !failed && video.readyState >= 2 && !video.seeking) {
   host.dataset.renderer = 'blender';
   host.dataset.media = 'video';
   host.dataset.videoTime = video.currentTime.toFixed(3);
  }
 };
 const fail = () => {
  if (disposed || failed) return;
  failed = true; cancel(); observer?.disconnect(); video.remove();
  video.removeAttribute('src'); video.load();
  delete host.dataset.renderer; delete host.dataset.media; delete host.dataset.videoTime;
  stopFallback = fallback();
 };
 const tick = () => {
  raf = 0;
  if (disposed || failed || !visible) return;
  if (Number.isFinite(video.duration) && video.duration > 0) {
   const frame = 1 / 30;
   const desired = Math.min(Math.max(0, video.duration - frame), Math.max(0, Math.min(1, getProgress())) * video.duration);
   // Coalesce rapid wheel events. Seek only when the previous decoder operation finished.
   if (!video.seeking && Math.abs(video.currentTime - desired) >= frame / 2) {
    try { video.currentTime = desired; } catch { fail(); return; }
   } else { show(); }
  }
  raf = requestAnimationFrame(tick);
 };
 const schedule = () => { if (!raf && visible && !disposed && !failed) raf = requestAnimationFrame(tick); };
 const observer = typeof IntersectionObserver === 'undefined' ? undefined : new IntersectionObserver(entries => {
  visible = entries[0]?.isIntersecting ?? true;
  if (visible) schedule(); else cancel();
 });
 video.addEventListener('loadeddata', show);
 video.addEventListener('seeked', () => { show(); schedule(); });
 video.addEventListener('error', fail);
 host.appendChild(video); observer?.observe(host);
 video.src = '/motion/Autosnab_FHD_30fps.mp4';
 schedule();
 return () => {
  disposed = true; cancel(); observer?.disconnect();
  video.removeEventListener('error', fail);
  video.remove(); video.removeAttribute('src'); video.load(); stopFallback?.();
  delete host.dataset.renderer; delete host.dataset.media; delete host.dataset.videoTime;
 };
}
