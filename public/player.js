const v=document.querySelector('video'), seek=document.querySelector('#jump'), full=document.querySelector('#expand'), note=document.querySelector('#note');
let file, resume=false;
function localVideo(){
 if(!file) file=fetch(v.src).then(r=>{if(!r.ok)throw Error();return r.blob()}).then(b=>{if(b.size!==25508580)throw Error();return URL.createObjectURL(b)}).catch(e=>{file=null;throw e});
 return file
}
function ready(){return v.seekable.length && v.seekable.end(0)>0}
v.addEventListener('loadedmetadata',()=>{seek.max=v.duration;seek.disabled=false});
v.addEventListener('timeupdate',()=>{if(document.activeElement!==seek)seek.value=v.currentTime});
seek.onchange=async()=>{
 const target=Number(seek.value);
 if(ready()){v.currentTime=target;seek.blur();return}
 resume=!v.paused;v.pause();seek.disabled=true;note.textContent='Загружаем ролик для перемотки…';
 try{
 const url=await localVideo();
 v.addEventListener('loadedmetadata',()=>{v.currentTime=target;note.textContent='';if(resume)v.play().catch(()=>{note.textContent='Нажмите ▶ для продолжения'})},{once:true});
 v.src=url;v.load()
 }catch{note.textContent='Не удалось загрузить видео для перемотки. Повторите попытку.';seek.disabled=false;if(resume)v.play().catch(()=>{})}
};
full.onclick=async()=>{try{if(v.requestFullscreen)await v.requestFullscreen();else if(v.webkitEnterFullscreen)v.webkitEnterFullscreen();else throw Error()}catch{v.classList.toggle('wide');full.textContent=v.classList.contains('wide')?'Свернуть':'На весь экран'}};
