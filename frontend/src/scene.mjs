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
 const g=new T.Group(),body=material(color,.85);g.add(box(w,h,d,body,.045));face(g,texture,w*.91,h*.94,d/2+.004);
 const seam=material(new T.Color(color).multiplyScalar(.78),.92);
 for(const y of [-h/2+.034,h/2-.034]){
  const edge=box(w*.96,.026,d+.005,seam,.009);edge.position.y=y;g.add(edge);
 }
 for(const x of [-w/2+.028,w/2-.028]){
  const edge=box(.018,h*.89,.019,seam,.005);edge.position.set(x,0,d/2+.006);g.add(edge);
 }
 const side=new T.Mesh(new T.PlaneGeometry(d*.65,h*.68),new T.MeshStandardMaterial({color:new T.Color(color).multiplyScalar(.88),roughness:.9}));side.rotation.y=Math.PI/2;side.position.x=w/2+.004;g.add(side);
 g.userData.front=true;return g;
}
function tomato(r){
 const g=new T.Group(),m=material(palette.red,.36);const body=sphere(r,m,1.12,.86,1.05);
 const pos=body.geometry.attributes.position;
 for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),theta=Math.atan2(z,x),t=1+.035*Math.cos(theta*5)*Math.max(0,1-Math.abs(y/r)*.7);pos.setXYZ(i,x*t,y,z*t);}
 body.geometry.computeVertexNormals();g.add(body);
 const green=material(0x34563b,.86);
 for(let i=0;i<5;i++){const leaf=sphere(r*.42,green,1,.12,.27);leaf.rotation.y=i*2*Math.PI/5;leaf.position.set(Math.sin(i*2*Math.PI/5)*r*.25,r*.78,Math.cos(i*2*Math.PI/5)*r*.25);g.add(leaf);}
 const stem=new T.Mesh(new T.CylinderGeometry(r*.06,r*.085,r*.36,12),green);stem.position.y=r*.99;stem.rotation.z=-.23;g.add(stem);return g;
}
function egg(r,index=0){const e=sphere(r,material([0xf4ddba,0xe4c49b,0xf6e7c9][index%3],.65),.78,1.07,.78);const a=e.geometry.attributes.position;for(let i=0;i<a.count;i++){const y=a.getY(i),s=1-.12*y/r;a.setXYZ(i,a.getX(i)*s,y,a.getZ(i)*s);}e.geometry.computeVertexNormals();return e;}
function bottle(){
 const g=new T.Group();const points=[new T.Vector2(.29,-.83),new T.Vector2(.36,-.75),new T.Vector2(.36,.28),new T.Vector2(.29,.48),new T.Vector2(.17,.61),new T.Vector2(.16,.88),new T.Vector2(.17,.92)];
 const b=new T.Mesh(new T.LatheGeometry(points,48),material(0x9b8a37,.38,.04));b.castShadow=true;g.add(b);
 const cap=new T.Mesh(new T.CylinderGeometry(.19,.19,.16,32),material(palette.forest,.48));cap.position.y=.99;g.add(cap);
 const tex=label('#efe2ba','#2a4537','МАСЛО','подсолнечное','1 Л','#bca452',.84);
 const band=new T.Mesh(new T.CylinderGeometry(.365,.365,.79,48,1,true,-.94,1.88),new T.MeshBasicMaterial({map:tex,toneMapped:false}));band.position.y=-.16;g.add(band);
 for(let i=0;i<4;i++){const ring=new T.Mesh(new T.TorusGeometry(.354,.013,8,48),material(0xb4a24e,.4));ring.rotation.x=Math.PI/2;ring.position.y=-.72+i*.075;g.add(ring);}
 for(let i=0;i<24;i++){const r=box(.015,.13,.025,material(0x34563b,.6),.005);const t=i*Math.PI/12;r.position.set(Math.sin(t)*.185,.99,Math.cos(t)*.185);r.rotation.y=t;g.add(r);}
 g.userData.front=true;return g;
}
function crate(){
 const g=new T.Group();const kraft=material(0xaa8051,.91),dark=material(0x835f39,.93);
 g.add(box(3.55,.18,2.1,dark,.045));
 for(const x of [-1.72,1.72]){const wall=box(.13,.74,2.05,kraft,.025);wall.position.set(x,.36,0);g.add(wall);}
 for(const z of [-1.00,1.00]){const wall=box(3.55,.74,.15,kraft,.025);wall.position.set(0,.36,z);g.add(wall);}
 const tex=label('#c4a06d','#263c2d','АВТОСНАБ','поставка для кухни','КАТАЛОГ / 50','#365440',2.26);
 face(g,tex,1.4,.62,1.082,.36);
 for(const x of [-1.48,1.48]){const tape=box(.19,.75,.023,material(0xc9a677),.006);tape.position.set(x,.36,1.09);g.add(tape);}
 for(const side of [-1,1]){const flap=box(.69,.06,2.1,kraft,.015);flap.position.set(side*2.00,.76,0);flap.rotation.z=-side*.19;g.add(flap);}
 g.userData.front=true;return g;
}
export function mountSupplyScene(host){
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));renderer.setClearColor(0x000000,0);
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.02;
 renderer.domElement.setAttribute('aria-hidden','true');host.appendChild(renderer.domElement);
 const scene=new T.Scene();const camera=new T.PerspectiveCamera(36,1,.1,80);camera.position.set(3.4,4.0,14.2);camera.lookAt(0,.45,0);
 scene.add(new T.HemisphereLight(0xfff1d5,0x354b3b,1.45));
 const key=new T.DirectionalLight(0xffe6c6,2.9);key.position.set(-5,9,7);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-7;key.shadow.camera.right=7;key.shadow.camera.top=7;key.shadow.camera.bottom=-7;key.shadow.normalBias=.035;key.shadow.radius=4;scene.add(key);
 const rim=new T.DirectionalLight(0xd2eadf,1.8);rim.position.set(6,5,-5);scene.add(rim);
 const fill=new T.DirectionalLight(0xffdbac,.85);fill.position.set(3,1,7);scene.add(fill);
 const world=new T.Group();scene.add(world);
 const shadowCanvas=document.createElement('canvas');shadowCanvas.width=256;shadowCanvas.height=128;
 const sc=shadowCanvas.getContext('2d');sc.translate(128,64);sc.scale(1,.5);const gradient=sc.createRadialGradient(0,0,9,0,0,125);gradient.addColorStop(0,'rgba(2,12,8,.55)');gradient.addColorStop(.38,'rgba(2,12,8,.35)');gradient.addColorStop(1,'rgba(2,12,8,0)');sc.fillStyle=gradient;sc.fillRect(-128,-128,256,256);
 const ground=new T.Mesh(new T.PlaneGeometry(7.5,4.7),new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false,toneMapped:false}));ground.rotation.x=-Math.PI/2;ground.position.set(.1,-2.03,.22);scene.add(ground);
 const objects=[];const podium=new T.Group();const deck=new T.Mesh(new T.CylinderGeometry(3.28,3.28,.19,80),material(0x244236,.5,.12));deck.position.y=-1.98;deck.castShadow=true;deck.receiveShadow=true;podium.add(deck);const trim=new T.Mesh(new T.TorusGeometry(3.27,.018,8,96),material(0xc3a46b,.33,.72));trim.rotation.x=Math.PI/2;trim.position.y=-2.045;podium.add(trim);world.add(podium);
 function add(mesh,x,y,z,rx=0,ry=0,rz=0,float=.12){mesh.position.set(x,y,z);mesh.rotation.set(rx,ry,rz);world.add(mesh);objects.push({mesh,p:mesh.position.clone(),r:mesh.rotation.clone(),float});return mesh;}
 add(crate(),0,-1.89,0,0,-.08,0,.03);
 const milk=carton(1.05,2.12,.91,palette.ivory,label('#e9e3cb','#234739','МОЛОКО','3,2% · цельное','1 Л','#76916e',.48));const top=box(1.05,.34,.91,material(palette.forest),.035);top.position.y=1.2;milk.add(top);const fold=box(1.02,.08,.14,material(0x1e3c2b),.012);fold.position.set(0,1.4,-.23);milk.add(fold);const cap=new T.Mesh(new T.CylinderGeometry(.17,.17,.13,32),material(0xdad7c3));cap.position.set(.2,1.44,.15);milk.add(cap);add(milk,-1.23,.7,.04,-.09,.06,-.17,.16);
 const flour=carton(1.34,1.65,.91,palette.kraft,label('#c5a475','#293e30','МУКА','пшеничная','5 КГ','#6e8156',.79));add(flour,1.09,.77,-.58,.08,-.28,.13,.16);
 add(bottle(),.03,1.87,-.57,.04,.16,.18,.21);
 const butter=carton(1.52,.62,.85,palette.butter,label('#e5c363','#3c4b35','МАСЛО','сливочное','82,5%','#fff0c1',2.37));add(butter,.61,-.77,1.13,.14,-.17,-.14,.09);
 const tray=new T.Group();tray.add(box(1.65,.22,.93,material(0xa6a18a),.08));for(let i=0;i<3;i++)for(let j=0;j<2;j++){const cup=new T.Mesh(new T.TorusGeometry(.205,.042,10,28),material(0x8e8d77,.93));cup.rotation.x=Math.PI/2;cup.position.set((i-1)*.49,.135,(j-.5)*.45);tray.add(cup);const e=egg(.26,i+j);e.position.set((i-1)*.49,.33,(j-.5)*.45);e.rotation.z=(i-1)*.11;tray.add(e);}add(tray,-1.13,-.46,1.13,.11,.08,.08,.1);
 add(tomato(.49),1.81,-.32,.86,.06,.2,-.12,.13);
 add(tomato(.35),1.31,-.99,1.62,0,-.3,0,.1);
 add(tomato(.29),-1.91,-.9,.45,0,.24,0,.1);

 // Additional illustrative packages are real categories in the official catalog.
 const cream=carton(.87,1.66,.74,0xe3e7d4,label('#f0ead4','#234739','СЛИВКИ','33% · питьевые','1 Л','#829d75',.52));add(cream,0,0,0);
 const rice=carton(1.05,1.48,.78,0xc6b28a,label('#d8c8a6','#274637','РИС','круглозёрный','1 КГ','#8e9a6d',.7));add(rice,0,0,0);
 const mozzarella=carton(1.15,.84,.83,0xeee7d3,label('#f3ecdb','#385744','СЫР','моцарелла','1 КГ','#779b70',1.35));add(mozzarella,0,0,0);
 const chicken=carton(1.44,.78,.85,0xcda58e,label('#eadcc9','#345241','ФИЛЕ','грудка · охлажд.','2 КГ','#8d9476',1.8));add(chicken,0,0,0);
 const milk2=carton(.88,1.78,.74,palette.ivory,label('#e5e9d8','#294e3a','МОЛОКО','2,5% · паст.','1 Л','#72917b',.49));add(milk2,0,0,0);
 const tomato4=tomato(.22);add(tomato4,0,0,0);
 const tomato5=tomato(.19);add(tomato5,0,0,0);
 const tomato6=tomato(.42);add(tomato6,0,0,0);
 // Index order: crate, milk, flour, oil, butter, eggs, three tomatoes, cream, rice, cheese, chicken, milk2, two cherry tomatoes, plum tomato.
 const off=(x=0,y=-3,z=-4)=>[x,y,z,0];
 const poses=[
  [[0,-1.89,0,1],[-1.22,.7,.04,1],[1.09,.77,-.58,1],[.03,1.87,-.57,1],[.61,-.77,1.13,1],[-1.13,-.46,1.13,1],[1.81,-.32,.86,1],[1.31,-.99,1.62,1],[-1.91,-.9,.45,1],off(-2),off(2),off(-1),off(1),off(-3),off(),off(),off()],
  [off(0,-3,0),[-1.83,.88,0,.95],[.10,.88,0,1],[1.83,.92,0,.91],[-1.85,-.95,.35,1],[0,-.96,.4,1],[1.79,-.67,.35,.92],[1.31,-1.16,.85,.85],[2.18,-1.13,.72,.87],off(-3),off(3),off(-2),off(2),off(-3),off(),off(),off()],
  [off(),off(-3,2,-4),off(3,2,-4),off(3,2,-4),off(-3),off(-3),[-.85,.35,.15,2.35],[.85,-.34,.9,2.35],[-1.82,-.99,.65,1.75],off(),off(),off(),off(),off(),[1.66,.78,-.2,1.8],[2.04,-.94,.45,1.65],[.42,1.15,-.66,1.82]],
  [off(),[-1.68,.64,.04,1.23],off(3,2,-4),off(3),[.08,-1.1,1.35,1.1],[1.54,-.84,.85,1.14],off(-3),off(3),off(-2),[.36,.74,-.08,1.18],off(),[1.54,.48,-.18,.88],off(),off(),off(),off(),off()],
  [off(),[-2.15,1.18,-.34,.77],[-.72,1.27,-.55,.76],[.7,1.42,-.45,.81],[-2.0,-.33,.75,.81],[-.64,-1.36,.63,.77],[1.87,-.9,.75,.85],[1.34,-1.42,.84,.72],[2.26,-1.45,.87,.7],[1.95,1.26,-.33,.77],[-1.13,-.3,-.25,.78],[.6,-.27,.4,.83],[1.79,-.2,.34,.81],[.05,-.91,-.7,.74],off(),off(),off()],
  [off(),[-1.45,.55,.0,1.14],off(2),off(3),off(-2),[.26,-.75,.65,1.14],off(),off(),off(),off(),off(),off(),off(),off(),off(),off(),off()]
 ];
 const stops=[0,.20,.43,.65,.82,1];
 const cameras=[[2.0,3.0,13.3,0,.35,0,33],[.4,2.3,13.8,0,.12,0,34],[-.6,2.0,12.4,0,.04,0,32],[1.0,2.6,13.7,0,.14,0,33],[.2,2.4,15.2,0,.05,0,34],[1.0,2.3,13.3,-.35,.2,0,33]];
 let disposed=false,visible=true,frame=0,last=0,mouseX=0,mouseY=0,tiltX=0,tiltY=0,dirty=true;
 const localCamera=new T.Vector3(),v=new T.Vector3();
 const lerp=(a,b,t)=>a+(b-a)*t;
 function sample(p){let k=0;while(k<stops.length-2&&p>stops[k+1])k++;let t=Math.max(0,Math.min(1,(p-stops[k])/(stops[k+1]-stops[k])));t=t*t*(3-2*t);return [k,t];}
 function pose(p){
  const [k,t]=sample(p),cc=cameras[k].map((x,i)=>lerp(x,cameras[k+1][i],t));
  const fit=Math.max(1,.95/Math.max(.35,camera.aspect));camera.position.set(cc[0]+tiltX*.4,cc[1]+tiltY*.25,cc[2]*fit);camera.fov=cc[6];camera.lookAt(cc[3],cc[4],cc[5]);camera.updateProjectionMatrix();world.updateMatrixWorld(true);localCamera.copy(camera.position);world.worldToLocal(localCamera);
  const ps=lerp(k===0?1:0,k+1===0?1:0,t);podium.scale.setScalar(Math.max(.001,ps));podium.visible=ps>.02;ground.visible=ps>.02;ground.scale.setScalar(Math.max(.001,ps));
  objects.forEach((o,i)=>{
   const a=poses[k][i],b=poses[k+1][i],size=lerp(a[3],b[3],t);o.mesh.visible=size>.018;if(!o.mesh.visible)return;
   const arc=Math.sin(t*Math.PI)*(a[3]>.01&&b[3]>.01?.26:.48);v.set(lerp(a[0],b[0],t),lerp(a[1],b[1],t)+arc,lerp(a[2],b[2],t));o.mesh.position.copy(v);o.mesh.scale.setScalar(Math.max(.001,size));o.mesh.rotation.copy(o.r);
   if(o.mesh.userData.front){const dx=localCamera.x-v.x,dz=localCamera.z-v.z;o.mesh.rotation.y=Math.atan2(dx,dz);o.mesh.rotation.x=Math.max(-.1,Math.min(.1,-Math.atan2(localCamera.y-v.y,Math.hypot(dx,dz))*.16));o.mesh.rotation.z=o.r.z*.35*(1-t);}
   else{o.mesh.rotation.y=o.r.y+Math.sin(p*Math.PI*2+i)*.15;}
  });
 }
 let previous=-1,previousBlender=false;
 function resize(){const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;dirty=true;pose(Number(host.dataset.progress??0));renderer.render(scene,camera);}
 const ro=new ResizeObserver(resize);ro.observe(host);resize();
 const io=new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting??true;if(visible&&!frame)frame=requestAnimationFrame(loop);});io.observe(host);
 function pointer(e){if(reduced)return;const r=host.getBoundingClientRect();mouseX=((e.clientX-r.left)/r.width-.5);mouseY=((e.clientY-r.top)/r.height-.5);}
 function leave(){mouseX=0;mouseY=0;}
 function loop(ms){frame=0;if(disposed||!visible)return;const p=Math.max(0,Math.min(1,Number(host.dataset.progress??0))),blender=host.dataset.renderer==='blender';const delta=Math.abs(mouseX-tiltX)+Math.abs(mouseY-tiltY);tiltX+=(mouseX-tiltX)*.12;tiltY+=(mouseY-tiltY)*.12;
  if(!blender&&(dirty||previousBlender||Math.abs(p-previous)>.0001||delta>.002)&&ms-last>22){pose(p);renderer.render(scene,camera);host.dataset.renderedProgress=p.toFixed(4);previous=p;last=ms;dirty=false;}previousBlender=blender;frame=requestAnimationFrame(loop);
 }
 host.addEventListener('pointermove',pointer,{passive:true});host.addEventListener('pointerleave',leave);frame=requestAnimationFrame(loop);
 host.dataset.scene='ready';
 return ()=>{disposed=true;cancelAnimationFrame(frame);io.disconnect();ro.disconnect();host.removeEventListener('pointermove',pointer);host.removeEventListener('pointerleave',leave);scene.traverse(o=>{if(o.isMesh){o.geometry?.dispose();const mats=Array.isArray(o.material)?o.material:[o.material];mats.forEach(m=>{m.map?.dispose();m.dispose();});}});renderer.dispose();renderer.domElement.remove();delete host.dataset.scene;};
}


// Order-map product portraits: a single shared WebGL context, real geometry,
// procedural printed labels and motion only while a node is hovered.
let portraitRenderer;
function getPortraitRenderer(){
 if(portraitRenderer)return portraitRenderer;
 const r=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
 r.setPixelRatio(1);r.setSize(400,320,false);r.setClearColor(0,0);
 r.outputColorSpace=T.SRGBColorSpace;r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.18;
 portraitRenderer=r;return r;
}
function cylinder(r1,r2,h,m,x=0,y=0,z=0,segments=64){
 const o=new T.Mesh(new T.CylinderGeometry(r1,r2,h,segments),m);o.position.set(x,y,z);return o;
}
function milkPortrait(){
 const g=new T.Group();
 const p=[[.01,-1.03],[.36,-1.03],[.45,-.96],[.48,-.82],[.48,.37],[.45,.49],[.36,.63],[.21,.77],[.19,.87],[.19,1.05],[.21,1.07]].map(([x,y])=>new T.Vector2(x,y));
 const body=new T.Mesh(new T.LatheGeometry(p,96),new T.MeshPhysicalMaterial({color:0xf7eed8,roughness:.19,metalness:0,clearcoat:1,clearcoatRoughness:.12}));g.add(body);
 g.add(cylinder(.215,.215,.16,material(0x46654a,.35),0,1.08));
 for(let i=0;i<36;i++){const a=i*Math.PI/18;const rib=box(.012,.12,.018,material(0x334c39,.6),.004);rib.position.set(Math.sin(a)*.215,1.08,Math.cos(a)*.215);rib.rotation.y=a;g.add(rib);}
 const tex=label('#f3ecd9','#244735','МОЛОКО','пастеризованное','3,2%','#75966b',1.25);
 const band=new T.Mesh(new T.CylinderGeometry(.484,.484,.78,80,1,true,-1.04,2.08),new T.MeshBasicMaterial({map:tex,toneMapped:false,side:T.DoubleSide}));band.position.y=-.12;g.add(band);
 const cup=new T.Group();const glass=new T.MeshPhysicalMaterial({color:0xe9f8ee,transparent:true,opacity:.23,roughness:.13,clearcoat:1,side:T.DoubleSide,depthWrite:false});
 cup.add(cylinder(.27,.22,.71,glass,0,.36,0));cup.add(cylinder(.248,.20,.53,material(0xfff0d7,.28),0,.28));
 const lip=new T.Mesh(new T.TorusGeometry(.27,.014,10,64),material(0xe4f2dc,.18,.12));lip.rotation.x=Math.PI/2;lip.position.y=.72;cup.add(lip);
 cup.position.set(.56,-1.03,.42);g.add(cup);return g;
}
function butterPortrait(){
 const g=new T.Group();const wood=material(0x9a663b,.71);const board=box(2.4,.15,1.3,wood,.09);board.position.y=-.54;g.add(board);
 for(let i=0;i<15;i++){const line=box(2.15,.004,.012,material(i%2?0xa57448:0x80552f,.86),.002);line.position.set(0,-.46,-.57+i*.08);g.add(line);}
 const wrap=carton(1.46,.82,.82,0xe5cc83,label('#f4dfa1','#3d5a39','МАСЛО','сливочное','82,5%','#86a06d',1.72));wrap.position.set(-.26,.02,-.10);wrap.rotation.y=-.14;g.add(wrap);
 const gold=material(0xf1cd62,.47,.03);for(let i=0;i<3;i++){const slice=box(.56,.23,.69,gold,.045);slice.position.set(.59+i*.13,-.30+i*.095,.34-i*.07);slice.rotation.y=.18+i*.06;g.add(slice);}
 return g;
}
function eggsPortrait(){
 const g=new T.Group(),pulp=material(0xb9ac91,.96),inside=material(0x95866a,.99);
 const base=box(2.12,.21,1.38,pulp,.09);base.position.y=-.31;g.add(base);
 for(let x=0;x<3;x++)for(let z=0;z<2;z++){
  const px=(x-1)*.66,pz=(z-.5)*.64;
  const cup=cylinder(.32,.23,.22,inside,px,-.12,pz,32);g.add(cup);
  const lip=new T.Mesh(new T.TorusGeometry(.306,.05,12,40),pulp);lip.rotation.x=Math.PI/2;lip.position.set(px,-.015,pz);g.add(lip);
  const e=egg(.37,x+z);e.position.set(px,.25,pz);e.rotation.z=(x-1)*.13;e.rotation.x=(z-.5)*.13;g.add(e);
 }
 for(const x of [-.33,.33]){g.add(cylinder(.08,.15,.39,pulp,x,.01,0,20));}
 const lid=box(2.12,.12,1.25,pulp,.08);lid.rotation.x=-1.05;lid.position.set(0,.27,-.98);g.add(lid);
 const sticker=label('#e9e2cb','#3c5a40','ЯЙЦА','категория','С1','#b0a580',2);
 const plane=new T.Mesh(new T.PlaneGeometry(1.42,.54),new T.MeshBasicMaterial({map:sticker,toneMapped:false,side:T.DoubleSide}));plane.rotation.x=.52;plane.position.set(0,.38,-.88);g.add(plane);
 return g;
}
function portraitProduct(category){
 if(category==='Молоко')return milkPortrait();
 if(category==='Масло сливочное')return butterPortrait();
 if(category==='Яйца')return eggsPortrait();
 if(category==='Масло растительное')return bottle();
 if(category==='Томаты'){const g=new T.Group();for(let i=0;i<3;i++){const t=tomato(.52-i*.04);t.position.set((i-1)*.7,.1-i*.12,i%2*.45);g.add(t);}return g;}
 const cfg={'Мука':['МУКА','пшеничная','ПРОДУКТ','#d7bb8d',0xc6a06b],'Рис':['РИС','крупа','ПРОДУКТ','#dccbab',0xcdbb95],'Сливки':['СЛИВКИ','молочные','ПРОДУКТ','#efebd7',0xe8e4ce],'Сыр':['СЫР','молочный','ПРОДУКТ','#e3d6b1',0xdfc998],'Курица':['КУРИЦА','птица','ПРОДУКТ','#ead1b8',0xd8af93]}[category]||['ТОВАР','каталог','ПРОДУКТ','#eee5d3',0xd5c3a0];
 return carton(1.25,1.72,.88,cfg[4],label(cfg[3],'#244735',cfg[0],cfg[1],cfg[2],'#77976b',.72));
}
export function mountOrderPortrait(canvas,category){
 const ctx=canvas.getContext('2d');if(!ctx)return ()=>{};
 let r;try{r=getPortraitRenderer();}catch{return ()=>{};}
 const scene=new T.Scene();scene.add(new T.HemisphereLight(0xfff5dc,0x53744e,2.0));
 const key=new T.DirectionalLight(0xffedd2,3.8);key.position.set(-4,7,5);scene.add(key);
 const rim=new T.DirectionalLight(0xb4e4ae,2.2);rim.position.set(4,4,-4);scene.add(rim);
 const fill=new T.DirectionalLight(0xffedc4,1.1);fill.position.set(4,1,6);scene.add(fill);
 const product=portraitProduct(category);const bounds=new T.Box3().setFromObject(product);const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
 product.position.sub(center);const group=new T.Group();group.add(product);scene.add(group);
 const max=Math.max(size.x,size.y,size.z);const camera=new T.PerspectiveCamera(33,1.25,.1,80);camera.position.set(max*1.30,max*.75,max*1.75);camera.lookAt(0,0,0);
 canvas.width=400;canvas.height=320;let raf=0,disposed=false,hover=false,last=0;
 function draw(angle){if(disposed)return;group.rotation.y=angle;r.render(scene,camera);ctx.clearRect(0,0,400,320);ctx.drawImage(r.domElement,0,0);canvas.dataset.ready='true';}
 try{draw(-.22);}catch{scene.traverse(o=>{if(o.isMesh){o.geometry?.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material]){m.map?.dispose();m.dispose();}}});return ()=>{};}
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches,host=canvas.closest('button')||canvas;
 let start=0;
 function animate(t){if(disposed||!hover)return;if(!start)start=t;if(t-last>32){draw(-.22+Math.sin((t-start)/900)*.40);last=t;}raf=requestAnimationFrame(animate);}
 const enter=()=>{if(reduced||hover)return;hover=true;start=0;raf=requestAnimationFrame(animate);};
 const leave=()=>{hover=false;cancelAnimationFrame(raf);draw(-.22);};
 host.addEventListener('pointerenter',enter);host.addEventListener('pointerleave',leave);
 return ()=>{disposed=true;hover=false;cancelAnimationFrame(raf);host.removeEventListener('pointerenter',enter);host.removeEventListener('pointerleave',leave);scene.traverse(o=>{if(o.isMesh){o.geometry?.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material]){m.map?.dispose();m.dispose();}}});};
}
