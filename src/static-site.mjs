import {readFile,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.gif':'image/gif','.mp4':'video/mp4','.ico':'image/x-icon'};
export async function serveFrontend(req,res,url,dir){
 if(!dir||!['GET','HEAD'].includes(req.method)||url.pathname.startsWith('/api/'))return false;
 let path;try{path=resolve(dir,'.'+decodeURIComponent(url.pathname));}catch{return false;}
 if(path!==dir&&!path.startsWith(dir+sep))return false;
 try{if(!(await stat(path)).isFile())path=resolve(dir,'index.html');}catch{if(extname(path))return false;path=resolve(dir,'index.html');}
 const ext=extname(path);
 const headers={'content-type':types[ext]??'application/octet-stream','cache-control':(url.pathname.startsWith('/assets/')||url.pathname==='/motion/autosnab-scrub-hd-v2.mp4')?'public,max-age=31536000,immutable':'no-cache','x-content-type-options':'nosniff','referrer-policy':'same-origin'};
 try{
  if(ext==='.mp4'){
   const {size}=await stat(path);
   headers['accept-ranges']='bytes';
   let start=0,end=size-1,status=200;
   const range=req.headers.range;
   if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    let valid=Boolean(m&&(m[1]||m[2]));
    if(valid){
     if(m[1]){start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),size-1):size-1;}
     else {const suffix=Number(m[2]);start=Math.max(0,size-suffix);}
     valid=Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<=end&&start<size;
    }
    if(!valid){res.writeHead(416,{...headers,'content-range':'bytes */'+size,'content-length':0});res.end();return true;}
    status=206;headers['content-range']='bytes '+start+'-'+end+'/'+size;
   }
   headers['content-length']=Math.max(0,end-start+1);res.writeHead(status,headers);
   if(req.method==='HEAD'||size===0){res.end();return true;}
   const stream=createReadStream(path,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);return true;
  }
  const data=await readFile(path);res.writeHead(200,{...headers,'content-length':data.length});res.end(req.method==='HEAD'?undefined:data);return true;
 }catch{return false;}
}
