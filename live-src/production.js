import {loadFinish} from "./pack-store.js";
import * as T from "three";
const $=id=>document.getElementById(id), add=(parent,type,props={})=>{const node=document.createElement(type);Object.assign(node,props);parent.append(node);return node};
const embedded=parent!==window, stage=$("stage"), lighting=$("lighting"),models=window.models;
if(embedded) document.body.className="embedded";
const scene=new T.Scene(),cam=new T.OrthographicCamera(-100,100,80,-80,1,1700);
let renderer;
try{renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:"low-power"})}
catch(e){$("status").textContent="WebGL 2 is unavailable. Enable hardware acceleration or use a WebGL 2 browser.";throw e}
stage.append(renderer.domElement);
const inline=location.search==="?inline";let pinMap=false;const hud=location.search==="?hud";
const quality=()=>inline||hud?Math.min(2,Math.max(1,devicePixelRatio||1)):3;
let pixelBudget=quality(),slowIntervals=0,fastIntervals=0;
renderer.setPixelRatio(pixelBudget);
cam.position.z=600;
function studio(){
 const w=256,h=128,buf=new Float32Array(w*h*4);
 const panels=[[-.56,.73,.44,7,.33,.6],[.8,.1,.55,3,.15,.53],[.34,.76,-.8,6,.43,.23],[-.7,-.28,-.7,3,.16,.57],[.48,-.8,.32,1.35,.52,.22]].map(([x,y,z,l,a,b])=>{
  const n=new T.Vector3(x,y,z).normalize(),right=new T.Vector3().crossVectors(n,new T.Vector3(0,1,0)).normalize();
  return {n,right,up:new T.Vector3().crossVectors(right,n),l,a,b}
 });
 const d=new T.Vector3();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=(x/w-.5)*Math.PI*2,v=(y/h-.5)*Math.PI;
  d.set(Math.cos(u)*Math.cos(v),Math.sin(v),Math.sin(u)*Math.cos(v));let c=.13+.045*d.y;
  for(const p of panels){
   let f=d.dot(p.n);
   if(f>.52)c+=p.l*Math.max(0,Math.min(1,9*(1-Math.max(Math.abs(d.dot(p.right)/f/p.a),Math.abs(d.dot(p.up)/f/p.b)))));
  }
  buf.set([c,c*1.006,c*1.027,1],4*(y*w+x))
 }
 const tex=new T.DataTexture(buf,w,h,T.RGBAFormat,T.FloatType);tex.mapping=T.EquirectangularReflectionMapping;tex.needsUpdate=true;
 const pm=new T.PMREMGenerator(renderer);scene.environment=pm.fromEquirectangular(tex).texture;scene.environmentIntensity=.66;pm.dispose();tex.dispose()
}
studio();
renderer.shadowMap.enabled=true;
renderer.shadowMap.autoUpdate=!inline;
renderer.shadowMap.needsUpdate=true;
renderer.shadowMap.type=T.PCFShadowMap;
for(const [x,y,z,v]of [[-4,6,5,1.01],[5,-1,3,.27],[1,4,-5,.76]]){
 const lamp=new T.DirectionalLight(0xfffefe,inline?v*1.55:v);lamp.position.set(x,y,z).multiplyScalar(25);scene.add(lamp);
 if(x===-4){
  lamp.castShadow=true;
  Object.assign(lamp.shadow.camera,{left:-100,right:100,top:100,bottom:-100,near:5,far:400});
  lamp.shadow.camera.updateProjectionMatrix();
  lamp.shadow.mapSize.setScalar(2048);
  lamp.shadow.radius=16;lamp.shadow.bias=-.00035;lamp.shadow.normalBias=.24;
 }
}
const rigRoot=new T.Group();scene.add(rigRoot);
let model,queued="",lastSlotKey="",turn=.22,pitch=-.39,zoom=1,ty=turn,tx=pitch,requestFit=0,app={},pad={},source="",drag,charge=0,plug=0;
let running=false,wakeTime=performance.now(),last=wakeTime,count=0,stamp=wakeTime,due=0,previous="";
function wake(){
 wakeTime=performance.now();
 if(!running){running=true;last=performance.now();due=0;requestAnimationFrame(animate)}
}
if(inline||hud){turn=ty=pitch=tx=0;document.body.classList.add("hud")}
const prefs={},held={},keys={},frameButtons={},screen=document.createElement("canvas");screen.width=160;screen.height=80;
const ctx=screen.getContext("2d"),lcd=new T.CanvasTexture(screen);lcd.colorSpace=T.SRGBColorSpace;lcd.magFilter=T.NearestFilter;
const defaults=k=>({level:100,mode:"Solid",colors:{edge:"#1fc4ff",left:"#ea293d",right:"#ea293d",profile:"#ffa645",home:"#f03c28",q0:"#ff2348",q1:"#ffd664",q2:"#37fda7",q3:"#3486ff",...Object.fromEntries(Array.from({length:24},(_,i)=>["r"+i,"#2de2ee"]))},dockMode:0,dockLevel:100,screen:false});
let settings=defaults();
function fit(){
 const w=stage.clientWidth,h=stage.clientHeight;
 if(!w||!h)return;
 const ratio=Math.min(pixelBudget,Math.sqrt((inline||hud?1800000:12582912)/(w*h)),renderer.capabilities.maxTextureSize/Math.max(w,h));
 renderer.setDrawingBufferSize(w,h,ratio);
 const half=Math.max(81*h/w,59)/zoom;
 cam.left=-half*w/h;cam.right=-cam.left;cam.top=half;cam.bottom=-half;cam.updateProjectionMatrix();
 wake()
}
new ResizeObserver(fit).observe(stage);fit();
const ease=(a,b,t)=>a+(b-a)*t;
function view(i){
 const [x,y]=[[-.39,.22],[0,0],[0,Math.PI],[Math.PI/2,0],[-Math.PI/2,0],[0,Math.PI/2],[0,-Math.PI/2]][i];
 cam.position.x=cam.position.y=0;tx=x;ty=y;zoom=1;fit();[...$("bar").children].forEach((b,j)=>b.classList.toggle("active",i===j));wake()
}
for(const [i,n]of ["Studio","Front","Rear","Top","Base","Right","Left"].entries())add($("bar"),"button",{textContent:n,onclick:()=>view(i)});
view(inline||hud?1:0);
const canvas=renderer.domElement;
let suppressPick=false;
canvas.oncontextmenu=e=>{e.preventDefault();e.stopPropagation()};
canvas.onpointerdown=e=>{
 if(pinMap||drag||!e.isPrimary||![0,2].includes(e.button))return;
 canvas.setPointerCapture(e.pointerId);
 suppressPick=e.button===2;
 drag={id:e.pointerId,x:e.clientX,y:e.clientY};
 canvas.style.cursor=e.button===2?"grabbing":"move";
 wake();
};
function release(e){
 if(!drag||drag.id!==e.pointerId)return;
 drag=null;canvas.style.cursor="";wake();
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=release;
canvas.onpointermove=e=>{
 if(!drag||drag.id!==e.pointerId)return;
 const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
 drag.x=e.clientX;drag.y=e.clientY;
 if(Math.hypot(e.clientX-startX,e.clientY-startY)>5)suppressPick=true;
 if(e.buttons&1){
  canvas.style.cursor="move";tx+=dy*.011;ty+=dx*.011;
 }else if(e.buttons&2){
  canvas.style.cursor="grabbing";suppressPick=true;
  const units=2*cam.top/Math.max(1,stage.clientHeight);
  cam.position.x=T.MathUtils.clamp(cam.position.x-dx*units,-74,74);
  cam.position.y=T.MathUtils.clamp(cam.position.y+dy*units,-49,49);
 }else return;
 wake();
};
canvas.ondblclick=()=>!pinMap&&view(1);canvas.onwheel=e=>{if(pinMap)return;e.preventDefault();zoom=T.MathUtils.clamp(zoom*Math.exp(-e.deltaY*.001),.54,6);fit()};
function dispose(){
 if(!model)return;
 model.group.traverse(m=>{if(m.isMesh){m.material.dispose();m.geometry.dispose()}});
 for(const t of model.images)t.dispose();rigRoot.remove(model.group);model=null
}
const finishLight={"x20pro_0": [1.125, 1.134, 1.157], "x20pro_1": [1.008, 1.0, 0.992], "cyclone_0": [1.089, 0.913, 0.943], "cyclone_1": [1.311, 1.32, 1.316], "royal_0": [0.957, 0.978, 1.0], "u2_0": [0.793, 0.822, 0.856], "u2_1": [1.238, 1.231, 1.289], "u2_2": [1.263, 1.065, 1.32], "d10_0": [0.787, 0.828, 0.863], "d10_1": [1.32, 1.32, 1.03], "d10_2": [1.32, 1.253, 1.32], "dune_0": [1.211, 1.248, 1.32], "dune_1": [1.158, 1.233, 1.303], "p2_0": [0.792, 0.819, 0.851], "p2_1": [1.056, 1.073, 1.121], "p2_2": [1.22, 1.231, 1.201], "p2_3": [0.76, 1.034, 0.76], "p2_4": [0.788, 0.76, 1.166], "p2_5": [0.76, 0.856, 1.32], "u24_0": [0.771, 0.797, 0.831], "u2c_0": [0.916, 0.847, 0.849], "u3_0": [0.76, 0.764, 0.825], "u3_1": [0.76, 0.843, 0.76], "u3_2": [1.082, 1.081, 1.08], "ubt_0": [0.761, 0.764, 0.822], "pro_0": [0.785, 0.799, 0.831], "pro_1": [1.17, 1.179, 1.157], "se_0": [1.192, 1.32, 1.165], "se_1": [1.136, 1.294, 1.32], "se_2": [1.32, 1.32, 1.234], "se_3": [1.09, 1.089, 1.08], "tarantula_0": [1.32, 1.32, 1.29], "tarantula_1": [0.941, 1.204, 1.214], "tarantula_2": [0.878, 0.902, 0.919], "tarantula_3": [1.163, 1.172, 1.171], "x01_0": [0.76, 0.76, 0.82], "x01_1": [1.137, 1.127, 1.098], "x05_0": [0.822, 0.851, 0.859], "x05_1": [0.876, 1.32, 1.32], "x05_2": [1.119, 1.127, 1.108], "x10_0": [1.32, 1.292, 1.226], "x10_1": [1.315, 1.313, 1.309], "x15_0": [0.786, 0.815, 0.853], "x15_1": [1.089, 1.072, 1.063], "x15_2": [1.046, 1.046, 1.071], "x20_0": [0.761, 0.79, 0.828], "x20_1": [1.148, 1.137, 1.126]};
function paint(part,map){
 const {style,tex,tint}=part, hasPrint=tex>=0;
 const optics={roughness:part.r,metalness:part.m,vertexColors:true,side:T.DoubleSide};
 let m=part.l?new T.MeshBasicMaterial({side:T.DoubleSide}):new T.MeshStandardMaterial(optics);
 if(part.l){m.toneMapped=false;return m;}
 if(part.status&&["x20pro","x05"].includes(part.model)){
  // Keep a neutral lens when unpowered. Drive the actual emission uniform for charging.
  return new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.45,color:0x3f4247,
   emissive:part.model==="x05"?0x36f29d:0x6acbff,emissiveIntensity:part.e})
 }
 m.emissiveIntensity=part.e;
 if(tint){m.transparent=true;m.depthWrite=true;m.side=T.DoubleSide}
 if(hasPrint)m.map=map;
 if(part.role==="LCD"&&hasPrint){
   const glass=new T.MeshBasicMaterial({map,color:0xffffff});return glass
 }
 if(part.name.startsWith('Display')&&hasPrint){
   const display=new T.MeshBasicMaterial({map,color:0xffffff});
   display.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',"vec3 sampleInk=texture2D(map,vMapUv).rgb;diffuseColor.rgb=vec3(.010,.011,.016);if(vMapUv.x>.432 && vMapUv.x<.57 && vMapUv.y>.756 && vMapUv.y<.818) diffuseColor.rgb=mix(diffuseColor.rgb,sampleInk,smoothstep(.057,.162,sampleInk.r));")};
   return display
 }
 const face=part.model==="x20pro"&&["Satin polycarbonate","Satin outer skin"].includes(part.name);
 if(face&&part.name==="Satin outer skin"){
   m.transparent=true;m.opacity=.54;m.side=T.FrontSide;m.depthWrite=false;m.roughness=.39;
 }
 if(part.clearShell||part.smoke){
   m.transparent=true;m.depthWrite=false;m.side=T.FrontSide;m.roughness=.26;
   if(part.clearShell)m.opacity=.48;
  }
 const dish=part.graphite&&part.model==="x20pro"&&part.name==="Eight-way dish";
 if(part.smoke)m.userData.glow={left:{value:new T.Color(0)},right:{value:new T.Color(0)}};
 const detail=style!=="solid";
 m.customProgramCacheKey=()=>[part.clearShell,part.smoke,dish,face,part.name.includes("rubber cap"),style,tint,hasPrint,part.e,part.model,part.carbon,part.role].join("-");
 m.onBeforeCompile=s=>{
  s.vertexShader="attribute float weight;attribute float opacityMask;varying float vWeight;varying float vTint;varying vec3 pLocal;\n"+s.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\npLocal=position; vWeight=weight; vTint=opacityMask;");
  s.fragmentShader="varying float vWeight;varying float vTint;varying vec3 pLocal;\nfloat fleck(vec3 p){p=fract(p*vec3(.1031,.103,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}\n"+s.fragmentShader;
  s.fragmentShader=s.fragmentShader.replace("#include <map_fragment>","");
  let printLayer=hasPrint?"vec4 printInk=texture2D(map,vMapUv);diffuseColor.rgb=mix(diffuseColor.rgb,printInk.rgb,vWeight*printInk.a);":"";
  if(part.role==="ABXY")printLayer="vec3 ink=texture2D(map,vMapUv).rgb; float transfer=smoothstep(.19,.72,ink.g);ink=mix(.76*ink,vec3(.90,.90,.92),transfer);diffuseColor.rgb=mix(diffuseColor.rgb,ink,vWeight);";
  if(part.role==="Key")printLayer+="diffuseColor.rgb*=.95;";
  if(part.role==="Optics")printLayer+="diffuseColor.rgb*=.96;";
  if(part.carbon)printLayer+="diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(printInk.rgb,vec3(.22,.72,.06))*.046),vWeight*printInk.a);";
  let grain="";
  if(style==="grip"||style==="shell"&&["x10","se","pro","royal","u3","x20","x05","d10","cyclone"].includes(part.model)){
    grain+="vec2 ds=vec2(pLocal.z*.83-abs(pLocal.x)*.74,pLocal.y+.17*pLocal.z);vec2 cg=mat2(.707,.707,-.707,.707)*ds*1.90;vec2 dent=fract(cg)-.5;float tip=smoothstep(.09,.53,length(dent));float atten=1.-smoothstep(.39,.94,length(fwidth(cg)));diffuseColor.rgb*=1.+(.73-tip)*.58*atten*" + (style==="grip"?"1.":"smoothstep(42.,52.,abs(pLocal.x)-pLocal.y*.72)") + ";";
  }
  if(detail)grain+="float cell=fleck(floor(pLocal*10.));diffuseColor.rgb*=.972+cell*.056;";
  if(style==="star")grain+="vec3 g=pLocal*1.18;float fl=fleck(floor(g));float spot=1.-smoothstep(.07,.19+min(.33,length(fwidth(g))*.18),length(fract(g)-.5));diffuseColor.rgb+=step(.865,fl)*spot*smoothstep(2.,10.,pLocal.z)*vec3(.32,.31,.27);";
  if(style==="grip"||style==="rubber"||style==="shell"&&["pro","royal","u3","x05"].includes(part.model)){
   const mask=style==="shell"?"smoothstep(35.,39.,abs(pLocal.x)-pLocal.y*.6)":"1.";
   grain+="float lines=sin(10.*(pLocal.x+pLocal.y+pLocal.z*.42))*sin(10.*(pLocal.x-pLocal.y+pLocal.z*.41));diffuseColor.rgb*=1.+.149*lines*"+mask+"*(1.-smoothstep(.14,.62,length(fwidth(pLocal))));"
  }
  if(face){
   grain+="float shade=1.;";
   for(const [x,y,r] of [[-39.36,29.08,13],[19.39,7.19,13],[-19.58,7.38,11],[40.13,19.09,5],[40.13,37.91,5],[30.14,28.5,5],[50.1,28.5,5],[0.,46.,14.]]){
    grain+="shade*=.28+.72*smoothstep("+(.72*r).toFixed(2)+","+(r+6).toFixed(2)+",length(pLocal.xy-vec2("+x.toFixed(2)+","+(y-1.82).toFixed(2)+")));";
   }
   grain+="diffuseColor.rgb*=shade*mix(.61,1.18,smoothstep(-62.,52.,pLocal.y-.53*pLocal.x));";
  }
  if(part.model==="x20pro"&&part.name.includes("rubber cap")){
   grain+="diffuseColor.rgb*=.94+.12*fleck(floor(pLocal*8.));";
  }
  if(dish){
    grain+=`vec2 padUV=(pLocal.xy-vec2(-19.584,7.38))/12.8;
    vec2 facet=sign(padUV)*step(vec2(.317),abs(padUV));
    float sheen=dot(facet,vec2(.55,-.49));
    if(min(abs(padUV.x),abs(padUV.y))>.317){
      sheen=padUV.x>0.?(padUV.y>0.?(padUV.x>padUV.y?.57:-.34):.38):(padUV.y<0.?(abs(padUV.x)>abs(padUV.y)?-.36:.38):-.65);
    }
    diffuseColor.rgb*=max(.55,1.28+sheen);`;
    s.fragmentShader=s.fragmentShader.replace("#include <opaque_fragment>","outgoingLight+=vec3(.031,.031,.032)*max(0.,.18+sheen);\n#include <opaque_fragment>");
  }
  if(part.smoke){
   s.uniforms.gripLeft=m.userData.glow.left;s.uniforms.gripRight=m.userData.glow.right;
   s.fragmentShader="uniform vec3 gripLeft,gripRight;\n"+s.fragmentShader.replace("#include <opaque_fragment>",`
    vec2 q=vec2(abs(pLocal.x)-55.,pLocal.y+3.7);
    vec2 uv=abs(vec2(dot(q,vec2(.9,.436)),dot(q,vec2(-.436,.9))));
    float dist=length(max(uv-vec2(12.,1.1),0.));
    float glow=.66*exp(-dist*dist*.105)+.22*exp(-dist*dist*.018);
    outgoingLight+=(pLocal.x<0.?gripLeft:gripRight)*glow*smoothstep(-6.,4.,pLocal.z);
    #include <opaque_fragment>`);
  }
  if(part.smoke)grain+="diffuseColor.a*=1.-.23*smoothstep(39.,54.,abs(pLocal.x)-.54*pLocal.y);";
  if(tint)grain+="diffuseColor.a*=1.-vTint;";
  s.fragmentShader=s.fragmentShader.replace("#include <color_fragment>","#include <color_fragment>\n"+printLayer+grain);
  if(part.e)s.fragmentShader=s.fragmentShader.replace("#include <emissivemap_fragment>","totalEmissiveRadiance=diffuseColor.rgb*"+Number(part.e).toFixed(4)+";");
 };
 return m;
}
function decode(bytes){
 const len=new DataView(bytes).getUint32(0,true),h=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,len)));
 let offset=4+len;
 function take(ctor,n){const val=new ctor(bytes,offset,n);offset=(offset+val.byteLength+3)&~3;return val}
 const images=h.textures.map(src=>{const t=new T.TextureLoader().load(src);t.colorSpace=T.SRGBColorSpace;t.anisotropy=renderer.capabilities.getMaxAnisotropy();return t});
 const group=new T.Group(),body=new T.Group(),dock=new T.Group(),cable=new T.Group(),joints={},lamps=[],status=[];
 group.add(body,dock);body.add(cable);
 for(const [id,[kind,x,y,z]] of Object.entries(h.rig)){
  const joint=new T.Group();joint.position.set(x,y,z);body.add(joint);joints[id]={joint,kind,origin:joint.position.clone(),value:0,x:0,y:0};
 }
 const lut=Float32Array.from({length:256},(_,i)=>(i/255)**2.2);
 for(const p of h.parts){
  const n=p.n,g=new T.BufferGeometry(),pos=h.full?take(Float32Array,n*3):Float32Array.from(take(Int16Array,n*3),v=>v/220);
  const normal=h.full?take(Float32Array,n*3):take(Int8Array,n*3),rgb=h.full?take(Float32Array,n*3):Float32Array.from(take(Uint8Array,n*3),v=>lut[v]);
  g.setAttribute("position",new T.BufferAttribute(pos,3));
  g.setAttribute("normal",new T.BufferAttribute(normal,3,!h.full));
  g.setAttribute("color",new T.BufferAttribute(rgb,3));
  if(p.tint)g.setAttribute("opacityMask",new T.BufferAttribute(take(Uint8Array,n),1,true));
  if(p.tex>=0){
   g.setAttribute("uv",new T.BufferAttribute(take(h.full?Float32Array:Uint16Array,n*2),2,!h.full));g.setAttribute("weight",new T.BufferAttribute(take(Uint8Array,n),1,true))
  }
  g.setIndex(new T.BufferAttribute(take(n<65536?Uint16Array:Uint32Array,p.t*3),1));
  p.model=h.k;
  p.clearShell=p.style==="shell"&&((h.k==="p2"&&h.i>=3)||(h.k==="u3"&&h.i===1));
  p.smoke=p.style==="shell"&&h.k==="cyclone";
  if(h.k==="tarantula"&&h.i===3&&p.style==="shell")p.tex=-1;
  p.graphite=h.i===0;p.carbon=h.k==='dune'&&h.i===1&&p.style==='shell'&&p.tex>=0&&!p.role;
  const mat=p.name==="LCD | brand mark"&&images[p.tex]?new T.MeshBasicMaterial({map:images[p.tex],transparent:true,alphaTest:.25}):paint(p,images[p.tex]),obj=new T.Mesh(g,mat);obj.name=p.name;
  const gain=finishLight[h.k+"_"+h.i];
  if(gain&&mat.isMeshStandardMaterial&&!p.l&&!p.status&&!p.g){
   mat.color.multiply(new T.Color(...gain));
   if(p.style==="shell")mat.roughness=Math.max(.38,mat.roughness);
  }
  if(mat.userData.glow)body.userData.glow=mat.userData.glow;
  obj.castShadow=!!p.a&&!p.l&&!p.tint;
  obj.receiveShadow=!p.l&&!p.status;
  if(p.a){const j=joints[p.a];j.joint.add(obj);obj.position.copy(j.origin).negate()}
  else (p.g==="Dock"?dock:p.g==="Cable"?cable:body).add(obj);
  if(p.l){
   g.computeBoundingBox();const box=g.boundingBox;
   if(p.l==="edge"){
    mat.vertexColors=true;
    const u=Float32Array.from({length:n},(_,i)=>(pos[3*i+1]-box.min.y)/(box.max.y-box.min.y));
    lamps.push({mat,id:p.l,side:box.max.x<0?0:1,u,rgb:g.attributes.color})
   }else lamps.push({mat,id:p.l})
  }
  if(p.status)status.push({mat,base:mat.emissive.clone(),level:mat.emissiveIntensity})
 }
 if(offset!==bytes.byteLength)throw Error("Incomplete geometry");
 let display;
 if(h.k==="x20pro"){
  display=new T.Mesh(new T.PlaneGeometry(26,13),new T.MeshBasicMaterial({map:lcd}));display.position.set(0,43.86,19.34);body.add(display)
 }
 return {group,h,joints,images,lamps,status,body,dock,cable,display,logos:body.children.filter(o=>o.name.startsWith("LCD |"))}
}
function fail(e){if(inline)parent.postMessage({vg:"failed"},location.origin);console.error(e);$("status").textContent="Unable to load this finish. "+e.message}
window.vgData=async(id,data)=>{
 if(id!==queued)return;
 try{
  const rawCache=parent.__vgRaw??=new Map();
  let buf=rawCache.get(id);
  if(!buf){
   const compressed=data,stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
   buf=await new Response(stream).arrayBuffer();if(id!==queued)return;
   if(rawCache.size>=3)rawCache.delete(rawCache.keys().next().value);
   rawCache.set(id,buf);
  }
  dispose();model=decode(buf);rigRoot.add(model.group);charge=plug=0;config();$("status").textContent="";document.body.dataset.ready=id;previous="";if(embedded)parent.postMessage({vg:"loaded",key:lastSlotKey},location.origin);wake();
 }catch(e){fail(e)}
};
function load(k,i){
 const id=k+"_"+i;
 if(queued===id){
  if(model&&embedded)parent.postMessage({vg:"loaded",key:lastSlotKey},location.origin);
  wake();
  return;
 }
 queued=id;document.body.dataset.ready="";$("status").textContent="Loading geometry…";
 const rawCache=parent.__vgRaw??=new Map();
 if(rawCache.has(id)){
  void window.vgData(id,null);
  return;
 }
 const cache=parent.__vgPacks??=new Map();
 if(!cache.has(id)){
  if(cache.size>=6)cache.delete(cache.keys().next().value);
  cache.set(id,loadFinish(id));
 }
 cache.get(id).then(buf=>window.vgData(id,buf)).catch(e=>{cache.delete(id);if(id===queued){queued="";fail(e)}});
}
function opt(elem,id,name){add($(elem),"option",{textContent:name,value:id})}
for(const m of models)opt("model",m.k,m.title);
function select(k,i){
 $("model").value=k;$("finish").replaceChildren();models.find(m=>m.k===k).finishes.forEach((f,j)=>opt("finish",j,f.name));
 $("finish").value=i;load(k,i)
}
$("model").onchange=()=>select($("model").value,0);$("finish").onchange=()=>load($("model").value,+$("finish").value);

const colors=Array.from({length:36},()=>new T.Color()),c=new T.Color(),zero=new T.Color(0x14151a);
function config(){
 const {k,color,power,title,i}=model.h;
 settings=prefs[k]??=defaults(k);if(k==="x20pro"&&!embedded&&!settings.chosen){settings.mode="Factory"}
 if(k==="u2"&&!settings.userSet){for(let j=0;j<24;j++)settings.colors["r"+j]=i===1?"#fb2833":i===2?"#90ed16":"#22caff"}
 if(k==="cyclone"&&!settings.userSet){settings.colors.left=settings.colors.right=i?"#ffcf4d":"#ed2222";settings.colors.profile=settings.colors.left}
 $("title").textContent=title;$("sub").textContent=color;
 lighting.hidden=!["x20pro","royal","cyclone","u2"].includes(k);
 lighting.replaceChildren();add(lighting,"h2",{textContent:"Lighting"});
 const set=(title,input)=>{const lb=add(lighting,"label");add(lb,"span",{textContent:title});lb.append(input);return input};
 function control(title,type,init,oninput){
  const field=document.createElement("input");field.type=type;field.value=init;field.oninput=()=>oninput(field.value);return set(title,field)
 }
 const colorControl=(name,n)=>control(name,"color",settings.colors[n],v=>{settings.colors[n]=v;settings.userSet=true;if(k==="x20pro"&&settings.mode==="Factory"){settings.chosen=true;settings.mode="Solid";lighting.querySelector("select").value="Solid"}});
 const selectMode=(title,items,initial,change)=>{
  const s=document.createElement("select");items.forEach(t=>add(s,"option",{textContent:t}));s.value=initial;s.onchange=()=>change(s.value);return set(title,s)
 };
 if(k==="x20pro"){
  selectMode("Mode",["Factory","Solid","Breathe","Rainbow","Cycle","Battery","Off"],settings.mode,v=>{settings.mode=v;settings.chosen=true});
  colorControl("Grip strips","edge")
 }
 if(k==="cyclone"){
  for(const [id,title] of Object.entries({left:"Left grip",right:"Right grip",home:"Home ring",profile:"Profile bars"}))colorControl(title,id)
 }
 if(k==="royal"){
  selectMode("Mode",["Solid","Rainbow","Colorful","Off"],settings.mode,v=>settings.mode=v);
  ["Upper right","Lower right","Lower left","Upper left"].forEach((t,i)=>colorControl(t,"q"+i));
  selectMode("Dock",["Follow battery","Follow animation"],settings.dockMode?"Follow animation":"Follow battery",v=>settings.dockMode=+(v==="Follow animation"));
  control("Dock brightness","range",settings.dockLevel,v=>settings.dockLevel=+v)
 }
 if(k==="u2"){
  selectMode("Theme",["Solid","Dynamic","Hotwheel","Off"],settings.mode,v=>settings.mode=v);
  add(lighting,"p",{textContent:"Left ring above, right ring below. Each starts at twelve o’clock and runs clockwise."});
  const sw=add(lighting,"div",{id:"swatches"});
  for(let j=0;j<24;j++){const t=add(sw,"input",{type:"color",title:(j<12?"Left ":"Right ")+(j%12+1),value:settings.colors["r"+j]});t.oninput=()=>{settings.colors["r"+j]=t.value;settings.userSet=true}}
 }
 if(k!=="u2")control("Brightness","range",settings.level,v=>settings.level=+v);
 $("display").hidden=k!=="x20pro";
 $("power").replaceChildren();const wired=["wired","fixed"].includes(power);
 opt("power","rest",power==="fixed"?"Fixed USB cable":power==="wired"?"Disconnected":"In hand");
 if(power==="dock"){opt("power","dock","Dock • charging");opt("power","dockFull","Dock • full")}
 if(power!=="fixed")opt("power","usb",wired?"USB • powered":"USB-C • charging");
 if(!wired)opt("power","usbFull","USB-C • full");
 $("hint").textContent=wired?"Wired power only. No battery animation.":"Preview the accessory here. Voltgeist follows reported charging status.";
 $("keys").replaceChildren();
 for(const v of Object.keys(frameButtons))delete frameButtons[v];
 for(const id of [...Object.keys(model.joints).filter(n=>!["LS","RS","Dpad"].includes(n)),"L3","R3","Up","Down","Left","Right"]){
  const b=add($("keys"),"button",{textContent:id==="View"?"− View":id==="Menu"?"+ Menu":id});
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);held[id]=1};b.onlostpointercapture=b.onpointercancel=b.onpointerup=()=>held[id]=0;
  b.onkeydown=e=>{if(e.key===" "||e.key==="Enter")held[id]=1};b.onkeyup=b.onblur=()=>held[id]=0;
  frameButtons[id]=b
 }
 if(k==="x20pro"&&settings.content&&!embedded)drawText();
}
function drawText(){
 ctx.fillStyle="#06080f";ctx.fillRect(0,0,160,80);ctx.textAlign="center";ctx.textBaseline="middle";
 ctx.fillStyle=$("ink").value;ctx.font="bold 18px Segoe UI";ctx.fillText($("message").value,80,40,150);lcd.needsUpdate=true;
 settings.screen=!!$("message").value;settings.content=$("message").value
}
$("message").oninput=$("ink").oninput=drawText;
$("reset").onclick=()=>{$("image").value=$("message").value="";settings.screen=false;settings.content=""};
$("image").onchange=()=>{
 const f=$("image").files[0];if(!f||!f.type.startsWith("image/"))return;
 const img=new Image(),url=URL.createObjectURL(f);
 img.onload=()=>{ctx.drawImage(img,0,0,160,80);URL.revokeObjectURL(url);prefs.x20pro.screen=true;prefs.x20pro.content="";lcd.needsUpdate=true};img.onerror=()=>URL.revokeObjectURL(url);img.src=url
};
function lights(t){
 const k=model.h.k,live=embedded?app:{},p=live.lighting??settings,mode=p.mode,level=mode==="Off"||live.off?0:p.level*.01;
 const full=power().endsWith("Full"),pulse=.18+.82*(.5+.5*Math.sin(t*2.58)),base=mode==="Breathe"?level*pulse:level;
 const h=(v)=>c.setHSL((v+100)%1,.93,.5,T.SRGBColorSpace);
 if(model.display){model.display.visible=Boolean(embedded?live.screen||live.offScreen:settings.screen);model.display.material.color.setScalar(live.offScreen?0:1);for(const logo of model.logos)logo.visible=!model.display.visible}
 for(const l of model.lamps){
  let b=base;
  if(l.id==="dock"){
   b=1;c.set("#f5f9ff");
   if(k==="royal"){
    b=(p.dockLevel??100)/100;
    if(p.dockMode){b*=base;if(mode==="Rainbow"||mode==="Colorful")h(t*.29);else c.set(p.colors.q0)}
    else if(!full)b*=pulse
   }
   if(k==="cyclone")c.set(full?"#36ed7a":"#ff3026");
   if(k==="dune")c.set("#ffbd25");
   if(k==="d10")c.set("#73eaff");
   if(k==="x05")h(t*.25);
   if(["u2","ubt","u24","u3"].includes(k)&&full)b=0
  }else if(l.id==="edge"){
   const frame=live.strips?.[l.side];
   for(let j=0;j<18;j++){
    const a=frame?.[j];
    if(a&&!live.off&&level>0){c.setRGB(a[0]/255,a[1]/255,a[2]/255,T.SRGBColorSpace).multiplyScalar(a[3])}
    else{
     if(mode==="Factory")c.setRGB(Math.min(1,j/9),1-.78*Math.max(0,(j-6)/10),1,T.SRGBColorSpace);
     else if(mode==="Rainbow")h(t/3+j*.043+.25*l.side);
     else if(mode==="Cycle")h(t*.14);
     else if(mode==="Battery"){const b=live.battery??65;c.set((p.batteryColors??["#ff2828","#f59b14","#3393ff","#42e19c"])[b<=20?0:b<=50?1:b<=80?2:3])}
     else c.set(p.colors.edge);
     c.multiplyScalar(b)
    }
    colors[j].copy(c).add(zero)
   }
   for(let j=0;j<l.u.length;j++){
    const v=l.u[j]*16.99;
    c.copy(colors[v|0]).lerp(colors[1+(v|0)],v%1);l.rgb.setXYZ(j,c.r,c.g,c.b)
   }
   l.rgb.needsUpdate=true;continue
  }else{
   c.set(p.colors[l.id]??settings.colors[l.id]);
   const ix=+l.id.slice(1)||0;
   if(mode==="Rainbow"||mode==="Dynamic")h(t*.29+ix/(mode==="Rainbow"?4:12));
   else if(mode==="Hotwheel")h(Math.floor(t*4+ix*.25)/4);
   else if(mode==="Colorful")h(Math.floor(t*3+ix)/5)
  }
  const glow=model.body.userData.glow;
  if(glow?.[l.id])glow[l.id].value.copy(c).multiplyScalar(b);
  l.mat.color.copy(c).multiplyScalar(glow?.[l.id]?b*.22:b).add(zero)
 }
 if(["x20pro","x05"].includes(k))for(const l of model.status){
  if(charge||plug){
   const awake=embedded&&app.connected&&!app.off;
   l.mat.emissive.set(k==="x05"?(full?"#12e249":"#ff1610"):awake?"#44c9ff":"#ff2110");
   l.mat.emissiveIntensity=full?(awake||k==="x05"?1:0):pulse
  }
  else{l.mat.emissive.copy(l.base);l.mat.emissiveIntensity=l.level}
 }
}
const standard=["A","B","X","Y","LB","RB","LT","RT","View","Menu","L3","R3","Up","Down","Left","Right","Home"];
const aliases={"D-pad Up":"Up","D-pad Down":"Down","D-pad Left":"Left","D-pad Right":"Right",Start:"Menu",Back:"View",Guide:"Home",Plus:"Menu",Minus:"View",M1:"R5",M2:"L5",M3:"R6",M4:"L6"};
let deviceList="",lastSnapshot=0,lastSource="";
const binding=add(stage,"details",{id:"bindings"}),summary=add(binding,"summary",{textContent:"Extra inputs"}),box=add(binding,"div");
add(box,"p",{textContent:"Assign an extra button reported separately by the gamepad. Press it after selecting a control."});
const target=add(box,"select",{ariaLabel:"Extra control"}),learn=add(box,"button",{textContent:"Listen"}),resetMap=add(box,"button",{textContent:"Clear"}),msg=add(box,"p");
let listening=false,mapping={},deviceKey="",armed=false;
learn.onclick=()=>{listening=!listening;armed=false;learn.textContent=listening?"Cancel":"Listen";msg.textContent=listening?"Release buttons, then press the extra control.":""};
resetMap.onclick=()=>{mapping={};listening=false;learn.textContent="Listen";msg.textContent="Cleared";saveBindings()};
function saveBindings(){try{localStorage.setItem(deviceKey,JSON.stringify(mapping))}catch{}}
function extras(gp){
 const key="vg3/"+model.h.k+"/"+gp?.id;
 if(deviceKey!==key){
  deviceKey=key;listening=false;learn.textContent="Listen";msg.textContent="";target.replaceChildren();
  for(const id of Object.keys(model.joints))if(!standard.includes(id)&&!["Dpad","RS","LS"].includes(id))add(target,"option",{value:id,textContent:id});
  try{mapping=JSON.parse(localStorage.getItem(key)||"{}")}catch{mapping={}}
 }
 binding.hidden=!gp||gp.buttons.length<=17||!target.options.length;
 if(binding.hidden)return;
 const active=[];
 for(let j=17;j<gp.buttons.length;j++)if(gp.buttons[j].pressed||gp.buttons[j].value>.5)active.push(j);
 if(listening&&!active.length)armed=true;
 if(listening&&active.length&&armed){
  const j=active[0];mapping[j]=target.value;listening=false;learn.textContent="Listen";msg.textContent="Button "+j+" → "+target.value;saveBindings()
 }
 for(const j of active)if(model.joints[mapping[j]])pad[mapping[j]]=gp.buttons[j].value||1
}
function poll(){
 const pads=Array.from(navigator.getGamepads?.()||[]).filter(g=>g&&!g.id.includes("Voltgeist Virtual Gamepad"));
 const key=pads.map(g=>g.index+g.id).join("|");
 if(key!==deviceList){
  deviceList=key;$("device").replaceChildren();
  for(const g of pads)opt("device",g.index,g.id)
 }
 $("device").hidden=pads.length<2;
 const gp=pads.find(g=>g.index===(embedded?app.slot-1:+$("device").value));
 const native=embedded&&app.input?.connected;
 pad={};
 if(native&&app.connected){
  const v=app.input;
  pad={lx:v.left_stick_x,ly:v.left_stick_y,rx:v.right_stick_x,ry:v.right_stick_y,LT:v.left_trigger,RT:v.right_trigger};
  for(const name of v.pressed_buttons??[])if(name!=="LT"&&name!=="RT"){
   const map=model.h.k==="x20pro"?{M1:"R6",M2:"L6",M3:"R5",M4:"L5",M5:"L4",M6:"R4"}:model.h.k==="dune"?{M3:"L4",M4:"R4"}:model.h.k==="x05"?{M1:"L4",M2:"R4"}:{};
   pad[map[name]??aliases[name]??name]=1
  }
  source="Voltgeist · P"+app.slot
 }else if(gp?.connected&&gp.mapping==="standard"&&(!embedded||app.connected)){
  pad={lx:gp.axes[0],ly:-gp.axes[1],rx:gp.axes[2],ry:-gp.axes[3]};
  gp.buttons.forEach((b,j)=>{if(standard[j])pad[standard[j]]=b.value||+b.pressed});
  source=gp.id
 }else source=gp?"Non-standard layout · use Voltgeist":"Waiting for a controller";
 if(model.h.k==='p2'||model.h.k==='ubt'){
  [pad.A,pad.B,pad.X,pad.Y]=[pad.B,pad.A,pad.Y,pad.X]
 }
 extras(!embedded||app.connected?gp:null);
 if(embedded&&app.connected&&app.extra)Object.assign(pad,app.extra);
 if(!embedded){
  for(const [k,v]of Object.entries(held))if(v)pad[k]=v;
  for(const [axis,plus,minus] of [["lx","d","a"],["ly","w","s"],["rx","l","j"],["ry","i","k"]])if(keys[plus]||keys[minus])pad[axis]=+!!keys[plus]-+!!keys[minus];
  for(const n of ["Left","Right","Up","Down"])if(keys["arrow"+n.toLowerCase()])pad[n]=1;
 }
 for(const [id,b]of Object.entries(frameButtons))b.classList.toggle("active",!!pad[id]);
 if(source!==lastSource){$("source").textContent=source;lastSource=source}
}
function power(){return embedded?(app.power??"rest"):$("power").value}
function step(dt){
 poll();
 const {body,dock,cable,h}=model,delta=1-Math.exp(-dt*38),p=power();
 const easeState=(v,active)=>{const x=ease(v,+active,1-Math.exp(-dt*6));return x<.001?0:x>.999?1:x};
 charge=easeState(charge,p.startsWith("dock")&&h.power==="dock");plug=easeState(plug,p.startsWith("usb")&&h.power!=="fixed");
 body.rotation.x=charge*h.angle*Math.PI/180;
 dock.rotation.x=body.rotation.x;dock.visible=!!charge;dock.position.y=-9*charge-60*(1-charge);dock.position.z=-68*(1-charge);
 body.position.y=-9*charge+Math.sin(charge*Math.PI)*12;
 cable.visible=!!plug;cable.position.y=35*(1-plug);
 for(const [id,j]of Object.entries(model.joints)){
  const v=j.joint,oldValue=j.value,oldX=j.x||0,oldY=j.y||0;
  j.value=ease(j.value,pad[id==="LS"?"L3":id==="RS"?"R3":id]||0,delta);
  v.position.copy(j.origin);v.rotation.set(0,0,0);
  const f=j.value;
  if(inline){
   const key=app.highlight;
   const focused=key&&((id==="Dpad"&&key.startsWith("D-pad"))||id===({L3:"LS",R3:"RS"}[key]||key));
   const lit=!!(focused||f>.1||(id==="Dpad"&&(pad.Up||pad.Down||pad.Left||pad.Right)));
   if(j.lit!==lit){
    j.lit=lit;
    for(const mesh of v.children){
     const mat=mesh.material;
     if(!mat?.emissive)continue;
     mat.userData.rest??=[mat.emissive.clone(),mat.emissiveIntensity];
     mat.emissive.copy(mat.userData.rest[0]);
     mat.emissiveIntensity=mat.userData.rest[1];
     if(lit){mat.emissive.set(0x168aff);mat.emissiveIntensity=.85}
    }
   }
  }
  if(j.kind==="stick"||j.kind==="rocker"){
   const isPad=id==="Dpad",side=id==="LS"?"l":"r";
   const x=isPad?(pad.Right||0)-(pad.Left||0):(pad[side+"x"]||0),y=isPad?(pad.Up||0)-(pad.Down||0):(pad[side+"y"]||0);
   const len=Math.max(1,Math.hypot(x,y)),span=isPad?-.092:.32;
   j.x=ease(j.x,x/len,delta);j.y=ease(j.y,y/len,delta);
   v.rotation.set(-span*j.y,span*j.x,0);v.position.z-=f*.92
  }else if(j.kind==="trigger"){v.rotation.x=-.235*f;v.position.y-=.36*f}
  else if(j.kind==="bumper")v.position.y-=1.12*f;
  else if(j.kind==="rear")v.position.z+=1.24*f;
  else if(j.kind==="slideX")v.position.x-=2.6*f;
  else if(j.kind==="lockDown")v.position.y-=2.6*f;
  else if(j.kind==="slider")v.position.x-=(j.origin.x<0?-1:1)*2.1*f;
  else if(j.kind==="lock")v.position.y+=2.15*f;
  else if(j.kind==="chin")v.position.y+=.85*f;
  else v.position.z-=1.08*f;
  j.moving=Math.abs(oldValue-f)+Math.abs(oldX-(j.x||0))+Math.abs(oldY-(j.y||0))>.0001;
 }
 pitch=ease(pitch,tx,1-Math.exp(-dt*13));turn=ease(turn,ty,1-Math.exp(-dt*13));
 // Keep the charging base level when orbiting a seated controller.
 model.group.rotation.x=-Math.PI*.5*charge;
 rigRoot.rotation.set(pitch+.95*charge,turn,0,"XYZ");
 rigRoot.scale.setScalar(1-.13*charge-.28*plug);rigRoot.position.y=8*charge-21*plug;
}
window.addEventListener("keydown",e=>{if(!embedded&&!/INPUT|SELECT/.test(e.target.tagName)){keys[e.key.toLowerCase()]=true;if(e.key.startsWith("Arrow"))e.preventDefault()}});
window.addEventListener("keyup",e=>delete keys[e.key.toLowerCase()]);
window.onblur=()=>{for(const o of [keys,held])for(const k of Object.keys(o))delete o[k]};
if(embedded){
 window.addEventListener("message",e=>{
  if(e.source!==parent||e.origin!==location.origin||!e.data?.vg)return;
  const d=e.data;
  if(d.vg==="highlight"){app.highlight=d.key;wake();return}
  if(d.vg==="pose"){
   renderer.shadowMap.needsUpdate=true;
   pinMap=d.mapping;view(d.rear?2:1);
   scene.environmentIntensity=({"Bright":1.5,"White":1.1,"Warm Sun":.84,"Shadow Light":.53})[d.light]??.79;
   scene.children.filter(o=>o.isDirectionalLight).forEach(o=>o.color.set(d.light==="Warm Sun"?0xffdfbb:d.light==="Shadow Light"?0xd7e7ff:0xfffefe));
   wake();
   return
  }
  if(d.vg==="slot"){
   const signature=JSON.stringify(d);
   if(app.signature===signature)return;
   const m=models.find(m=>m.model===d.model);
   if(!m)return;
   const i=Math.max(0,m.finishes.findIndex(f=>f.id===d.finish));
   lastSlotKey=d.model+"/"+(d.finish||"native");
   if(app.slot!==d.slot||app.model!==d.model)app={};
   Object.assign(app,d,{signature});if(!d.connected)app.input=null;
   if(queued!==m.k+"_"+i)select(m.k,i);
   else if(model)parent.postMessage({vg:"loaded",key:lastSlotKey},location.origin);
   wake();
  }else if(d.slot===app.slot){
   if(d.vg==="input"){app.input=d.input;lastSnapshot=performance.now();wake()}
   if(d.vg==="light"){app.lighting=d.lighting;wake()}
   if(d.vg==="strips"){const sig=JSON.stringify(d.strips);if(sig!==app.rgbSignature){app.rgbSignature=sig;app.strips=d.strips;wake()}}
   if(d.vg==="frame"){ctx.putImageData(d.frame,0,0);lcd.needsUpdate=true;app.screen=true;wake()}
  }
 });
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)wake()});
 parent.postMessage({vg:"ready"},location.origin)
}else select("x20pro",0);
if(!hud)add($("bar"),"button",{textContent:"4K PNG",onclick:()=>{
 const w=stage.clientWidth,h=stage.clientHeight;
 if(!model||!w||!h)return;
 const ratio=4096/Math.max(w,h);
 try{
  renderer.setDrawingBufferSize(w,h,ratio);
  renderer.render(scene,cam);
  const name=model.h.k+"-"+model.h.i+".png";
  canvas.toBlob(blob=>{if(!blob)return;
   const link=document.createElement("a");link.download=name;link.href=URL.createObjectURL(blob);link.click();
   setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  });
 }finally{fit()}
}});
function projectInputs(){
 model.group.updateWorldMatrix(true,true);cam.updateMatrixWorld();
 const points={};
 for(const [id,j] of Object.entries(model.joints)){
  const v=j.joint.getWorldPosition(new T.Vector3()).project(cam);
  const x=(1+v.x)/2,y=(1-v.y)/2;
  if(id==="Dpad"){
   for(const [key,dx,dy] of [["Up",0,-1],["Down",0,1],["Left",-1,0],["Right",1,0]])
    points["D-pad "+key]=[x+dx*7/(cam.right*2),y+dy*7/(cam.top*2)]
  }else points[({LS:"L3",RS:"R3"})[id]||id]=[x,y]
 }
 return points
}
canvas.onclick=e=>{
 if(suppressPick||e.button!==0||!inline||!model||pinMap||Math.hypot(e.clientX-startX,e.clientY-startY)>5)return;
 const r=canvas.getBoundingClientRect();
 const nearest=Object.entries(projectInputs()).map(([k,[x,y]])=>[k,Math.hypot(e.clientX-r.left-x*r.width,e.clientY-r.top-y*r.height)]).sort((a,b)=>a[1]-b[1])[0];
 if(nearest&&nearest[1]<r.height*.08)parent.postMessage({vg:"pick",key:nearest[0]},location.origin)
};
let startX=0,startY=0;
canvas.addEventListener("pointerdown",e=>{startX=e.clientX;startY=e.clientY});
function isContinuous(t){
 if(!inline)return true;
 if(drag||t-wakeTime<95)return true;
 if(Math.abs(turn-ty)>.0005||Math.abs(pitch-tx)>.0005)return true;
 if((charge>0&&charge<1)||(plug>0&&plug<1))return true;
 
 const p=embedded?app.lighting??settings:settings;
 const mode=p?.mode,level=mode==="Off"||app.off?0:(p?.level??100);
 if(!app.strips&&level>0&&["Breathe","Rainbow","Cycle","Dynamic","Hotwheel","Colorful"].includes(mode))return true;
 const pw=power(),full=pw.endsWith("Full"),k=model.h.k;
 if(charge>0&&(k==="x05"||(k==="royal"&&(!full||(p?.dockMode&&["Rainbow","Colorful"].includes(mode))))))return true;
 if((charge>0||plug>0)&&!full&&["x20pro","x05"].includes(k))return true;
 for(const j of Object.values(model.joints)){
  if(j.moving)return true;
 }
 return false;
}
function animate(t){
 if(document.hidden){running=false;return}
 if(t+.6<due){requestAnimationFrame(animate);return}
 due=due<t-30?t+1000/60:due+1000/60;

 const dt=Math.min(.5,(t-last)/1000);last=t;
 if(model){
  const oldPose=[pitch,turn,charge,plug];
  step(dt);
  if(inline&&(model.shadowPending!==false||oldPose.some((v,i)=>v!==[pitch,turn,charge,plug][i])||Object.values(model.joints).some(j=>j.moving))){
   renderer.shadowMap.needsUpdate=true;model.shadowPending=false;
  }
  lights(t*.001*((app.lighting?.speed??55)/55));
  renderer.render(scene,cam);
  count++;
  if(pinMap){
   const sig=[queued,cam.top,cam.right].join("/");
   if(previous!==sig){previous=sig;parent.postMessage({vg:"points",points:projectInputs()},location.origin)}
  }
  if(t-stamp>=1000){
   $("badge").textContent=(power().startsWith("dock")?"Dock · ":"")+Math.round(count*1000/(t-stamp))+" FPS";
   count=0;stamp=t
  }
  if(!isContinuous(t)){
   running=false;count=0;stamp=t;return
  }
 }
 requestAnimationFrame(animate)
}
wake();



