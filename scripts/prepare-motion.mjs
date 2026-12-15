import {copyFileSync,existsSync,mkdtempSync,mkdirSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
const root=fileURLToPath(new URL('../',import.meta.url));
const master=resolve(root,'frontend/public/motion/Autosnab_FHD_30fps.mp4');
const hd=resolve(root,'frontend/public/motion/Autosnab_HD_30fps.mp4');
const src=existsSync(hd)?hd:master;
const dir=resolve(root,'frontend/dist/motion');
if(!existsSync(src)){console.log('Motion: no source MP4, keeping procedural fallback');process.exit(0);}
mkdirSync(dir,{recursive:true});
let ffmpeg='ffmpeg',temp;
function run(cmd,args){const r=spawnSync(cmd,args,{stdio:'inherit'});if(r.error||r.status!==0)throw new Error(cmd+' failed: '+(r.error?.message??r.status));}
try{
 if(spawnSync(ffmpeg,['-version'],{stdio:'ignore'}).status!==0){
  if(process.env.AUTOSNAB_NO_FFMPEG_DOWNLOAD==='1'){
   copyFileSync(src,join(dir,'autosnab-scrub-hd-v2.mp4'));
   console.log('Motion: using original uploaded video without optional FFmpeg optimization; static fallback remains available.');
   process.exit(0);
  }
  temp=mkdtempSync(join(tmpdir(),'autosnab-ffmpeg-'));
  run(process.platform==='win32'?'npm.cmd':'npm',['install','--prefix',temp,'--no-save','--no-package-lock','--no-audit','--no-fund','@ffmpeg-installer/ffmpeg@1.1.0']);
  ffmpeg=createRequire(join(temp,'package.json'))('@ffmpeg-installer/ffmpeg').path;
 }
 const out=join(dir,'autosnab-scrub-hd-v2.mp4');
 run(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',src,'-vf','scale=1280:720:flags=lanczos,fps=30','-an','-c:v','libx264','-preset','fast','-crf','23','-g','3','-keyint_min','3','-sc_threshold','0','-bf','0','-pix_fmt','yuv420p','-movflags','+faststart','-threads','2',out]);
 run(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',src,'-frames:v','1','-vf','scale=1280:720:flags=lanczos','-q:v','3',join(dir,'hero-poster.jpg')]);
 run(ffmpeg,['-hide_banner','-loglevel','error','-y','-ss','3','-i',existsSync(master)?master:src,'-frames:v','1','-vf','crop=iw*0.708333:ih*0.62963:iw*0.145833:0,scale=900:450:flags=lanczos','-q:v','3',join(dir,'catalog-products.jpg')]);
 run(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',src,'-vf','scale=768:432:flags=lanczos,fps=30','-an','-c:v','libx264','-preset','fast','-crf','24','-g','10','-keyint_min','10','-sc_threshold','0','-bf','0','-pix_fmt','yuv420p','-movflags','+faststart','-threads','2',join(dir,'mobile-v1.mp4')]);
 console.log('Motion: short GOP (3 frames), HD input preferred, '+Math.round(statSync(out).size/1e6*10)/10+' MB; poster and catalog render ready.');
}finally{if(temp)rmSync(temp,{recursive:true,force:true});}
