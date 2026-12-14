import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.gif':'image/gif','.mp4':'video/mp4','.ico':'image/x-icon'};
export async function serveFrontend(req,res,url,dir){
 if(!dir||!['GET','HEAD'].includes(req.method)||url.pathname.startsWith('/api/'))return false;
 let path;try{path=resolve(dir,'.'+decodeURIComponent(url.pathname));}catch{return false;}
 if(path!==dir&&!path.startsWith(dir+sep))return false;
 try{if(!(await stat(path)).isFile())path=resolve(dir,'index.html');}catch{if(extname(path))return false;path=resolve(dir,'index.html');}
 try{const data=await readFile(path);res.writeHead(200,{'content-type':types[extname(path)]??'application/octet-stream','content-length':data.length,'cache-control':url.pathname.startsWith('/assets/')?'public,max-age=31536000,immutable':'no-cache','x-content-type-options':'nosniff','referrer-policy':'same-origin'});res.end(req.method==='HEAD'?undefined:data);return true;}catch{return false;}
}
