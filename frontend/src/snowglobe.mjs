import * as T from 'three';
export function mountSnowGlobe(host){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0,0);renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;renderer.domElement.setAttribute('aria-hidden','true');host.appendChild(renderer.domElement);
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(34,1,.1,30);camera.position.set(3.1,2.1,6.6);camera.lookAt(0,.1,0);
 scene.add(new T.HemisphereLight(0xc5ddff,0x443222,2.6));const sun=new T.DirectionalLight(0xffdfae,3.8);sun.position.set(-3,4,5);scene.add(sun);const rim=new T.DirectionalLight(0x96cfff,2.2);rim.position.set(4,3,-4);scene.add(rim);
 const mat=(color,roughness=.8,metalness=0,emissive=0)=>new T.MeshStandardMaterial({color,roughness,metalness,emissive,emissiveIntensity:emissive?1.7:0});
 const snow=mat(0xe4edf4,.9),wood=mat(0x503329,.55),gold=mat(0xc59b56,.33,.72),pine=mat(0x163f37),wall=mat(0xc68a50),roof=mat(0x69402f),windowMat=mat(0xffd787,.4,0,0xff963a);
 function mesh(geo,m,x=0,y=0,z=0,parent=scene){const o=new T.Mesh(geo,m);o.position.set(x,y,z);parent.add(o);return o;}
 mesh(new T.CylinderGeometry(.92,1.02,.25,48),wood,0,-1.08);mesh(new T.CylinderGeometry(.94,.94,.055,48),gold,0,-.96);mesh(new T.CylinderGeometry(1.02,1.02,.045,48),gold,0,-1.22);
 mesh(new T.SphereGeometry(.91,40,20),snow,0,-.85).scale.set(1,.19,1);
 function tree(x,z,h){const y=-.77;mesh(new T.CylinderGeometry(.032,.045,h*.85,8),wood,x,y+h*.42,z);
 for(let i=0;i<4;i++){const r=h*(.28-i*.046),cy=y+h*(.25+i*.18);mesh(new T.ConeGeometry(r,h*.43,12),pine,x,cy,z);mesh(new T.ConeGeometry(r*.88,h*.25,12),snow,x,cy+h*.102,z);}}
 for(const [x,z,h] of [[-.65,-.12,.91],[.59,-.34,.9],[-.32,-.61,1.07],[.28,-.7,.78],[.72,.09,.66],[-.68,.37,.47]])tree(x,z,h);
 function house(x,z,w,h,depth,tower=false){const group=new T.Group();group.position.set(x,-.77,z);scene.add(group);mesh(new T.BoxGeometry(w,h,depth),wall,0,h/2,0,group);
 const r=mesh(new T.ConeGeometry(w*.75,w*.54,4),roof,0,h+w*.22,0,group);r.rotation.y=Math.PI/4;r.scale.z=depth/w;
 const rs=mesh(new T.ConeGeometry(w*.76,w*.48,4),snow,0,h+w*.27,0,group);rs.rotation.y=Math.PI/4;rs.scale.z=depth/w;
 for(const wx of [-w*.23,w*.23]){mesh(new T.BoxGeometry(w*.17,h*.21,.014),windowMat,wx,h*.56,depth/2+.009,group);mesh(new T.BoxGeometry(.012,h*.22,.019),wood,wx,h*.56,depth/2+.018,group);}
 mesh(new T.BoxGeometry(w*.16,h*.32,.017),wood,0,h*.16,depth/2+.01,group);
 if(tower){mesh(new T.BoxGeometry(w*.32,h*.67,w*.33),wall,0,h*1.14,0,group);mesh(new T.ConeGeometry(w*.26,h*.57,4),snow,0,h*1.74,0,group).rotation.y=Math.PI/4;mesh(new T.BoxGeometry(w*.12,h*.2,.018),windowMat,0,h*1.23,w*.17,group);}}
 house(-.32,.19,.44,.33,.35);house(.31,.14,.42,.29,.34);house(.03,-.19,.39,.45,.36,true);
 const glass=new T.MeshPhysicalMaterial({color:0xb8e0ff,transparent:true,opacity:.115,roughness:.11,metalness:.1,clearcoat:1,depthWrite:false,side:T.FrontSide});const globe=mesh(new T.SphereGeometry(1.13,48,32),glass,0,.15);globe.renderOrder=5;
 // Fresnel rim and painted studio reflections, independent of external HDRIs.
 const rimMaterial=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{},vertexShader:'varying vec3 n; varying vec3 v; void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);v=normalize(-p.xyz);gl_Position=projectionMatrix*p;}',fragmentShader:'varying vec3 n; varying vec3 v; void main(){float f=pow(1.-max(0.,dot(normalize(n),normalize(v))),3.5);gl_FragColor=vec4(.62,.85,1.,f*.62);}'});
 const rimSphere=mesh(new T.SphereGeometry(1.135,48,32),rimMaterial,0,.15);rimSphere.renderOrder=6;
 const reflect=new T.MeshBasicMaterial({color:0xe4f6ff,transparent:true,opacity:.29,depthWrite:false});const reflection=mesh(new T.SphereGeometry(1.139,32,18,Math.PI*.13,.09,Math.PI*.22,.58),reflect,0,.15);reflection.rotation.y=-.4;reflection.renderOrder=7;
 let seed=427;const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
 const count=140,coords=new Float32Array(count*3),orig=[],speeds=[];
 for(let i=0;i<count;i++){let x,y,z;do{x=(random()-.5)*2;y=(random()-.5)*2;z=(random()-.5)*2;}while(x*x+y*y+z*z>.99);coords.set([x,y+.15,z],i*3);orig.push([x,y,z]);speeds.push(.13+random()*.2);}
 const snowGeo=new T.BufferGeometry();snowGeo.setAttribute('position',new T.BufferAttribute(coords,3));const flakes=new T.Points(snowGeo,new T.PointsMaterial({color:0xf7fbff,size:.031,transparent:true,opacity:.91,sizeAttenuation:true,depthWrite:false}));scene.add(flakes);flakes.renderOrder=3;
 let raf=0,last=0,boost=0,time=0,disposed=false,visible=true;
 const resize=()=>{const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.render(scene,camera);};
 const ro=new ResizeObserver(resize);ro.observe(host);resize();
 const shake=()=>{boost=2.6;};host.parentElement?.addEventListener('click',shake);
 const io=new IntersectionObserver(e=>{visible=e[0]?.isIntersecting??true;if(visible&&!raf)raf=requestAnimationFrame(loop);});io.observe(host);
 function loop(ms){raf=0;if(disposed||!visible)return;const dt=Math.min(.05,(ms-(last||ms))/1000);last=ms;if(!reduced){time+=dt;boost*=Math.exp(-dt*1.2);
 for(let i=0;i<count;i++){const [x,y,z]=orig[i],a=time*(.3+boost*.6)+i*.23;const radial=Math.sqrt(Math.max(0,1-x*x-z*z));let v=((y+radial-time*speeds[i]*(1+boost))%(2*radial)+2*radial)%(2*radial)-radial;const wobble=Math.sin(a)*Math.min(.05+boost*.025,radial*.12);coords[i*3]=x+wobble;coords[i*3+1]=v+.15;coords[i*3+2]=z+Math.cos(a)*Math.min(.05,radial*.1);}
 snowGeo.attributes.position.needsUpdate=true;}renderer.render(scene,camera);if(!reduced)raf=requestAnimationFrame(loop);}
 host.dataset.globe='ready';raf=requestAnimationFrame(loop);
 return()=>{disposed=true;cancelAnimationFrame(raf);ro.disconnect();io.disconnect();host.parentElement?.removeEventListener('click',shake);scene.traverse(o=>{o.geometry?.dispose();if(o.material){const a=Array.isArray(o.material)?o.material:[o.material];a.forEach(m=>m.dispose());}});renderer.dispose();renderer.domElement.remove();delete host.dataset.globe;};
}
