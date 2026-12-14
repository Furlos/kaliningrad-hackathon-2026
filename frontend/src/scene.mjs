import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

const palette={ivory:0xf2e5c9,forest:0x254638,sage:0x899877,kraft:0xb78d57,red:0xb64335,butter:0xe9c168};
function material(color,roughness=.76,metalness=0){return new T.MeshStandardMaterial({color,roughness,metalness});}
function box(w,h,d,m,r=.045){const mesh=new T.Mesh(new RoundedBoxGeometry(w,h,d,4,r),m);mesh.castShadow=true;mesh.receiveShadow=true;return mesh;}
function sphere(r,m,x=1,y=1,z=1){const mesh=new T.Mesh(new T.SphereGeometry(r,36,24),m);mesh.scale.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;return mesh;}
function label(bg,ink,title,sub,detail,accent,aspect=1){
 const c=document.createElement('canvas');c.width=768;c.height=Math.round(768/aspect);
 const ctx=c.getContext('2d'),w=c.width,h=c.height,m=Math.min(w,h)*.046,pad=m*1.85;
 ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
 // Fine printed-paper grain with deterministic, non-photographic texture.
 let seed=391;for(let i=0;i<8500;i++){seed=(seed*1664525+1013904223)>>>0;const x=seed%w;seed=(seed*1664525+1013904223)>>>0;const y=seed%h;ctx.fillStyle=i%2?'rgba(26,35,18,.021)':'rgba(255,255,255,.056)';ctx.fillRect(x,y,1+(i%3),1+(i%2));}
 ctx.strokeStyle=ink;ctx.globalAlpha=.72;ctx.lineWidth=Math.max(2,m*.075);ctx.strokeRect(m,m,w-2*m,h-2*m);ctx.globalAlpha=1;
 ctx.fillStyle=ink;ctx.font='bold '+Math.round(Math.min(w*.045,h*.065))+'px Arial';ctx.fillText('А / S',pad,h*.15);
 ctx.font=Math.round(Math.min(w*.027,h*.044))+'px Arial';ctx.textAlign='right';ctx.fillText('КУХНЯ / 01',w-pad,h*.15);ctx.textAlign='left';
 ctx.fillStyle=accent;ctx.fillRect(pad,h*.205,w-pad*2,Math.max(3,h*.013));
 const size=Math.round(Math.min(w*.18,h*.21));ctx.fillStyle=ink;ctx.font='bold '+size+'px Georgia';ctx.fillText(title,pad,h*.465,w-pad*2);
 ctx.font=Math.round(Math.min(w*.06,h*.082))+'px Arial';ctx.fillText(sub,pad,h*.625,w-pad*2);
 ctx.strokeStyle=ink;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(pad,h*.75);ctx.lineTo(w-pad,h*.75);ctx.stroke();
 ctx.font='bold '+Math.round(Math.min(w*.06,h*.078))+'px Arial';ctx.fillText(detail,pad,h*.88,w-pad*2);
 const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;return tex;
}

function face(group,tex,w,h,z,y=0){const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex,toneMapped:false,side:T.FrontSide}));m.position.set(0,y,z);group.add(m);return m;}
function carton(w,h,d,color,texture){
 const g=new T.Group();g.add(box(w,h,d,material(color),.045));face(g,texture,w*.91,h*.94,d/2+.004);
 return g;
}
function tomato(r){
 const g=new T.Group(),m=material(palette.red,.36);const body=sphere(r,m,1.12,.86,1.05);g.add(body);
 const green=material(0x34563b,.86);
 for(let i=0;i<5;i++){const leaf=sphere(r*.42,green,1,.12,.27);leaf.rotation.y=i*2*Math.PI/5;leaf.position.set(Math.sin(i*2*Math.PI/5)*r*.25,r*.78,Math.cos(i*2*Math.PI/5)*r*.25);g.add(leaf);}
 const stem=new T.Mesh(new T.CylinderGeometry(r*.06,r*.085,r*.36,12),green);stem.position.y=r*.99;stem.rotation.z=-.23;g.add(stem);return g;
}
function egg(r){return sphere(r,material(0xf4ddba,.55),.78,1.07,.78);}
function bottle(){
 const g=new T.Group();const points=[new T.Vector2(.29,-.83),new T.Vector2(.36,-.75),new T.Vector2(.36,.28),new T.Vector2(.29,.48),new T.Vector2(.17,.61),new T.Vector2(.16,.88),new T.Vector2(.17,.92)];
 const b=new T.Mesh(new T.LatheGeometry(points,48),material(0x9b8a37,.38,.04));b.castShadow=true;g.add(b);
 const cap=new T.Mesh(new T.CylinderGeometry(.19,.19,.16,32),material(palette.forest,.48));cap.position.y=.99;g.add(cap);
 const tex=label('#efe2ba','#2a4537','МАСЛО','подсолнечное','1 Л','#bca452');
 const band=new T.Mesh(new T.CylinderGeometry(.363,.363,.79,48,1,true,Math.PI*.13,Math.PI*1.74),new T.MeshStandardMaterial({map:tex,roughness:.73}));band.position.y=-.16;g.add(band);return g;
}
function crate(){
 const g=new T.Group();const kraft=material(0xaa8051,.91),dark=material(0x835f39,.93);
 g.add(box(3.55,.18,2.1,dark,.045));
 for(const x of [-1.72,1.72]){const wall=box(.13,.74,2.05,kraft,.025);wall.position.set(x,.36,0);g.add(wall);}
 for(const z of [-1.00,1.00]){const wall=box(3.55,.74,.15,kraft,.025);wall.position.set(0,.36,z);g.add(wall);}
 const tex=label('#c4a06d','#263c2d','АВТОСНАБ','поставка для кухни','КАТАЛОГ / 50','#365440',2.26);
 face(g,tex,1.4,.62,1.082,.36);
 for(const x of [-1.48,1.48]){const tape=box(.19,.75,.023,material(0xc9a677),.006);tape.position.set(x,.36,1.09);g.add(tape);}
 return g;
}
export function mountSupplyScene(host){
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));renderer.setClearColor(0x000000,0);
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.02;
 renderer.domElement.setAttribute('aria-hidden','true');host.appendChild(renderer.domElement);
 const scene=new T.Scene();const camera=new T.PerspectiveCamera(36,1,.1,80);camera.position.set(7.7,5.0,12.5);camera.lookAt(0,.45,0);
 scene.add(new T.HemisphereLight(0xfff1d5,0x354b3b,1.45));
 const key=new T.DirectionalLight(0xffe6c6,2.9);key.position.set(-5,9,7);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-7;key.shadow.camera.right=7;key.shadow.camera.top=7;key.shadow.camera.bottom=-7;key.shadow.normalBias=.035;key.shadow.radius=4;scene.add(key);
 const rim=new T.DirectionalLight(0xd2eadf,1.8);rim.position.set(6,5,-5);scene.add(rim);
 const fill=new T.DirectionalLight(0xffdbac,.85);fill.position.set(3,1,7);scene.add(fill);
 const world=new T.Group();scene.add(world);
 const shadowCanvas=document.createElement('canvas');shadowCanvas.width=256;shadowCanvas.height=128;
 const sc=shadowCanvas.getContext('2d');sc.translate(128,64);sc.scale(1,.5);const gradient=sc.createRadialGradient(0,0,9,0,0,125);gradient.addColorStop(0,'rgba(2,12,8,.55)');gradient.addColorStop(.38,'rgba(2,12,8,.35)');gradient.addColorStop(1,'rgba(2,12,8,0)');sc.fillStyle=gradient;sc.fillRect(-128,-128,256,256);
 const ground=new T.Mesh(new T.PlaneGeometry(7.5,4.7),new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false,toneMapped:false}));ground.rotation.x=-Math.PI/2;ground.position.set(.1,-2.03,.22);scene.add(ground);
 const objects=[];
 function add(mesh,x,y,z,rx=0,ry=0,rz=0,float=.12){mesh.position.set(x,y,z);mesh.rotation.set(rx,ry,rz);world.add(mesh);objects.push({mesh,p:mesh.position.clone(),r:mesh.rotation.clone(),float});return mesh;}
 add(crate(),0,-1.89,0,0,-.08,0,.03);
 const milk=carton(1.05,2.12,.91,palette.ivory,label('#e9e3cb','#234739','МОЛОКО','3,2% · цельное','1 Л','#76916e',.48));const top=box(1.05,.34,.91,material(palette.forest),.035);top.position.y=1.2;milk.add(top);const cap=new T.Mesh(new T.CylinderGeometry(.17,.17,.13,32),material(0xdad7c3));cap.position.set(.2,1.44,.15);milk.add(cap);add(milk,-1.23,.7,.04,-.09,.06,-.17,.16);
 const flour=carton(1.34,1.65,.91,palette.kraft,label('#c5a475','#293e30','МУКА','пшеничная','5 КГ','#6e8156',.79));add(flour,1.09,.77,-.58,.08,-.28,.13,.16);
 add(bottle(),.03,1.87,-.57,.04,.16,.18,.21);
 const butter=carton(1.52,.62,.85,palette.butter,label('#e5c363','#3c4b35','МАСЛО','сливочное','82,5%','#fff0c1',2.37));add(butter,.61,-.77,1.13,.14,-.17,-.14,.09);
 const tray=new T.Group();tray.add(box(1.65,.22,.93,material(0xa6a18a),.08));for(let i=0;i<3;i++)for(let j=0;j<2;j++){const e=egg(.26);e.position.set((i-1)*.49,.33,(j-.5)*.45);e.rotation.z=(i-1)*.11;tray.add(e);}add(tray,-1.13,-.46,1.13,.11,.08,.08,.1);
 add(tomato(.49),1.81,-.32,.86,.06,.2,-.12,.13);
 add(tomato(.35),1.31,-.99,1.62,0,-.3,0,.1);
 add(tomato(.29),-1.91,-.9,.45,0,.24,0,.1);
 let disposed=false,visible=true,frame=0,last=0,mouseX=0,mouseY=0,scroll=0,softScroll=0,tiltX=0,tiltY=0;
 function resize(){const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.fov=w/h<.85?41:32;camera.position.set(w/h<.85?8.7:7.7,5.0,w/h<.85?14:12.5);camera.lookAt(0,.42,0);camera.updateProjectionMatrix();renderer.render(scene,camera);}
 const ro=new ResizeObserver(resize);ro.observe(host);resize();
 const io=new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting??true;if(visible&&!frame)frame=requestAnimationFrame(loop);});io.observe(host);
 function pointer(e){const r=host.getBoundingClientRect();mouseX=((e.clientX-r.left)/r.width-.5);mouseY=((e.clientY-r.top)/r.height-.5);}
 function leave(){mouseX=0;mouseY=0;}
 function scrolled(){const r=host.getBoundingClientRect();scroll=Math.max(0,Math.min(1,-r.top/Math.max(1,r.height)));}
 function loop(ms){frame=0;if(disposed||!visible)return;const t=ms*.001;softScroll+=(scroll-softScroll)*.055;tiltX+=(mouseX-tiltX)*.045;tiltY+=(mouseY-tiltY)*.045;
  if(!reduced){world.rotation.y=tiltX*.18+softScroll*.57;world.rotation.x=tiltY*.06;world.position.y=-softScroll*.28;
   objects.forEach((o,i)=>{o.mesh.position.copy(o.p);o.mesh.position.y+=Math.sin(t*.8+i*1.23)*o.float+softScroll*(i===0?-.2:.3+i*.052);o.mesh.position.x+=softScroll*o.p.x*.15;o.mesh.rotation.copy(o.r);o.mesh.rotation.z+=Math.sin(t*.63+i)*o.float*.22;});}
  if(ms-last>23){renderer.render(scene,camera);last=ms;}frame=requestAnimationFrame(loop);
 }
 host.addEventListener('pointermove',pointer,{passive:true});host.addEventListener('pointerleave',leave);window.addEventListener('scroll',scrolled,{passive:true});scrolled();frame=requestAnimationFrame(loop);
 host.dataset.scene='ready';
 return ()=>{disposed=true;cancelAnimationFrame(frame);io.disconnect();ro.disconnect();host.removeEventListener('pointermove',pointer);host.removeEventListener('pointerleave',leave);window.removeEventListener('scroll',scrolled);scene.traverse(o=>{if(o.isMesh){o.geometry?.dispose();const mats=Array.isArray(o.material)?o.material:[o.material];mats.forEach(m=>{m.map?.dispose();m.dispose();});}});renderer.dispose();renderer.domElement.remove();delete host.dataset.scene;};
}
