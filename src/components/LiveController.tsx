import {invoke} from "@tauri-apps/api/core";
import {useLiveModel} from "../lib/liveModels";
import {drawPreview} from "../lib/screenPreview";
import {loadScreenMedia,type DecodedScreenMedia} from "../lib/screenMedia";
import {parseHex,stripSamples} from "../lib/stripPreview";
import {loadGameSirWorkspace,hslToHex,rgbToHex} from "../lib/gamesirStorage";
import {useLayoutEffect,useEffect, useRef, useState} from "react";
import "./live.css";
import {backend, isTauriRuntime, type PlayerSlot} from "../bridge";
import type {StudioConfigState} from "../views/studio/studioConfig";

const docks=new Set(["x20_pro","dune","x05_pro","d10","gamesir_cyclone_2","gamesir_g7_pro","gamesir_g7_pro_8k","gamesir_tarantula_pro_8k","eightbitdo_ultimate_2_wireless","eightbitdo_ultimate_24g","eightbitdo_ultimate_bt","eightbitdo_ultimate_3mode"]);

const rgbModels=new Set(["x20_pro","gamesir_cyclone_2","gamesir_g7_pro_8k","eightbitdo_ultimate_2_wireless"]);
type Lighting={speed?:number;mode:string;level:number;colors:Record<string,string>;dockLevel?:number;dockMode?:number;batteryColors?:unknown};
const saved=new Map<string,Lighting>();
const frames=new Map<number,ImageData>();
let target:Window|null=null;
const surfaces=new Set<Window>();
function selectSurface(win:Window){
 surfaces.add(win);
 target=win;
 window.dispatchEvent(new Event("vg-live"));
}
let current:PlayerSlot|null=null;
let primary:HTMLCanvasElement|null=null;
let stripTime=0,screenTime=0,directScreen=-1000,directStrips=-1000;
function initialLight(slot:PlayerSlot):Lighting|undefined{
 const prior=saved.get(id(slot));
 if(prior)return prior;
 if(!slot.has_rgb)return;
 if(slot.model_id==="eightbitdo_ultimate_2_wireless"){
  try{
   const stored=JSON.parse(localStorage.getItem("voltgeist.8bitdo.drafts.v1."+slot.model_id)??"null");
   const colors=stored?.[0]?.colors;
   if(colors?.length===24)return {mode:"Solid",level:100,colors:Object.fromEntries(colors.map((v:string,i:number)=>["r"+i,v]))}
  }catch{return}
 }
 if(slot.model_id==="gamesir_cyclone_2"||slot.model_id==="gamesir_g7_pro_8k"){
  const ws=loadGameSirWorkspace(slot.model_id);
  if(slot.model_id==="gamesir_g7_pro_8k"){
   const r=ws.homeRing;
   return {mode:r.mode===0?"Off":r.mode===3?"Rainbow":r.mode===4?"Colorful":"Solid",level:r.brightness,dockMode:r.dock_led_mode,dockLevel:r.dock_led_brightness,
    colors:Object.fromEntries(r.quadrants.map((q,i)=>["q"+i,hslToHex(q.hue,q.sat,54)]))}
  }
  const a=ws.lightProfile.animations[ws.lightProfile.active_animation];
  const f=a?.frames[ws.lightPlaying?0:Math.max(0,ws.freezeFrame-1)]??a?.frames[0];
  if(f)return {mode:"Solid",level:a.brightness,colors:{left:rgbToHex(f.lower_left),right:rgbToHex(f.lower_right),home:rgbToHex(ws.swapHomeProfileLed?f.home:f.upper_right),profile:rgbToHex(ws.swapHomeProfileLed?f.upper_right:f.home)}}
 }
}
const relay=typeof BroadcastChannel==="function"?new BroadcastChannel("voltgeist.live.029"):null;
let hudUntil=0;
const send=(vg:string,payload:object)=>{
 const data={vg,...payload,slot:current?.slot_index,model:current?.model_id};
 target?.postMessage(data,location.origin);
 if(vg!=="input"&&performance.now()<hudUntil)relay?.postMessage(data);
};
const id=(s:PlayerSlot)=>s.model_id+"/"+s.slot_index;
export function liveLighting(model:string,lighting:Lighting,slotIndex?:number){
 if(!current||current.model_id!==model||!current.has_rgb||!rgbModels.has(model)||(slotIndex!=null&&slotIndex!==current.slot_index))return;
 saved.set(id(current),lighting);send("light",{lighting});
}
export function liveScreen(canvas:HTMLCanvasElement,slot:number,fallback=false){
 if(!fallback){
  if(performance.now()-directScreen>=220)screenTime=0;
  primary=canvas;directScreen=performance.now();
 }
 if((!target&&performance.now()>=hudUntil)||!current?.has_screen||current.slot_index!==slot||current.model_id!=="x20_pro"||current.eco_mode||(fallback&&performance.now()-screenTime<15))return;
 screenTime=performance.now();
 try{
  const frame=canvas.getContext("2d")?.getImageData(0,0,160,80);
  if(frame){
   const before=frames.get(slot);
   if(before){
    const a=new Uint32Array(frame.data.buffer),b=new Uint32Array(before.data.buffer);
    let i=0;
    while(i<a.length&&a[i]===b[i])i++;
    if(i===a.length)return;
   }
   
   frames.set(slot,frame);send("frame",{frame})
  }
 }catch{/* Browser origin restrictions can prevent reading external artwork. */}
}
export function liveStrips(sample:(u:number,side:0|1,t:number)=>number[],time:number,fallback=false){
 if(!fallback){
  if(performance.now()-directStrips>=220)stripTime=0;
  directStrips=performance.now();
 }
 if((!target&&performance.now()>=hudUntil)||!current?.has_rgb||current.model_id!=="x20_pro"||current.eco_mode||performance.now()-stripTime<33)return;
 stripTime=performance.now();
 send("strips",{strips:([0,1] as const).map(side=>Array.from({length:18},(_,i)=>sample(i/17,side,time)))});
}
export function powerState(s:PlayerSlot,accessory:string){
 if(!s.connected||s.model_id==="x01")return "rest";
 if(s.model_id==="gamesir_g7_se")return s.connected?"usb":"rest";
 const charging=/\bcharging\b/i.test(s.battery_label)&&!/not charging/i.test(s.battery_label);
 const full=/\b(?:fully charged|charged|full)\b/i.test(s.battery_label);
 if(!charging&&!(full&&s.connection==="usb_wired")&&!/docked/i.test(s.battery_label))return "rest";
 const dock=docks.has(s.model_id)&&(accessory==="dock"||accessory==="auto"&&s.connection!=="usb_wired");
 return (dock?"dock":"usb")+(full||s.battery_pct===100?"Full":"");
}
export function LiveController({slot,config}:{slot:PlayerSlot|null;config:StudioConfigState}){
 const [session,setSession]=useState(0);
 const ready=!!session, accessory="auto";
 useEffect(()=>{
  const change=()=>setSession(v=>target?v+1:0);
  window.addEventListener("vg-live",change);
  change();
  return ()=>window.removeEventListener("vg-live",change)
 },[]);
 const model=slot?.model_id??"";
 const eligible=useLiveModel(model,slot?.finish_id??null)&&!!slot;
 const [hud,setHud]=useState(0);
 current=slot;
 useEffect(()=>{
  if(!relay)return;
  let timer=0;
  relay.onmessage=e=>{
   if(!eligible||e.data?.watch!==slot?.slot_index||e.data.model!==model)return;
   hudUntil=performance.now()+3000;
   setHud(h=>e.data.init?h+1:h||1);
   clearTimeout(timer);timer=window.setTimeout(()=>setHud(0),3000);
  };
  return ()=>{relay.onmessage=null;clearTimeout(timer);hudUntil=0;setHud(0)};
 },[eligible,model,slot?.slot_index]);
 const active=ready||!!hud;
 useEffect(()=>{
  if(!active||!slot)return;
  const rgb=config.rgb;
  const lighting:Lighting|undefined=model==="x20_pro"?{speed:rgb.speed,level:rgb.brightness,colors:{edge:rgb.colorHex},mode:rgb.mode,batteryColors:rgb.batteryColors}:initialLight(slot);
  send("slot",{model,finish:slot.finish_id,battery:slot.battery_pct,connected:slot.connected,lighting,off:slot.eco_mode||!slot.has_rgb,offScreen:!slot.has_screen||slot.eco_mode||config.screen.mode==="Off",power:powerState(slot,accessory)});
  if(model==="x20_pro"&&frames.has(slot.slot_index))send("frame",{frame:frames.get(slot.slot_index)});
 },[session,hud,model,slot?.slot_index,slot?.finish_id,slot?.battery_pct,slot?.connected,slot?.eco_mode,slot?.has_rgb,slot?.has_screen,slot?.battery_label,slot?.connection,config.rgb,config.screen,accessory]);
 useEffect(()=>{
  if(active&&model==="x20_pro")send("strips",{strips:null});
 },[active,model,slot?.slot_index,config.rgb]);
 useEffect(()=>{
  if(!ready||!slot?.connected||!isTauriRuntime())return;
  const index=slot.slot_index;
  let stopped=false,busy=false,timer=0,lastSig="",lastMovedAt=performance.now();
  function schedule(ms:number){
   if(!stopped)timer=window.setTimeout(tick,ms);
  }
  function tick(){
   if(stopped)return;
   if(document.hidden||busy){schedule(80);return}
   busy=true;
   void backend.pollXinputState(index).then(input=>{
    if(stopped)return;
    const sig=input?`${input.connected?1:0}:${Math.round(input.left_stick_x*100)},${Math.round(input.left_stick_y*100)},${Math.round(input.right_stick_x*100)},${Math.round(input.right_stick_y*100)},${Math.round(input.left_trigger*100)},${Math.round(input.right_trigger*100)}:${(input.pressed_buttons??[]).join(",")}`:"null";
    const now=performance.now();
    if(sig!==lastSig){
     lastSig=sig;
     lastMovedAt=now;
     send("input",{input});
    }
    schedule(now-lastMovedAt<1200?16:55);
   }).catch(()=>{
    if(!stopped&&lastSig!=="null"){lastSig="null";send("input",{input:null})}
    schedule(90);
   }).finally(()=>{busy=false});
  }
  tick();
  return ()=>{stopped=true;clearTimeout(timer)}
 },[ready,model,slot?.slot_index,slot?.connected]);
 // When a settings tab is unmounted, keep playing its selected media and LED effect without burning idle CPU.
 useEffect(()=>{
  if(!active||model!=="x20_pro"||slot?.eco_mode||!slot?.has_screen||config.screen.mode==="Off")return;
  const scr=config.screen,cv=document.createElement("canvas");
  cv.width=160;cv.height=80;
  const ctx=cv.getContext("2d",{willReadFrequently:true});
  const state={frameIdx:0,lastFrameAt:performance.now()};
  let stopped=false,media:DecodedScreenMedia|null=null,raf=0,lastDraw=0;
  const intervalMs=Math.max(33,Math.round(1000/Math.max(8,Math.min(30,scr.fps||12))));
  const isAnimatedNow=()=>Boolean(scr.animated&&(media?media.frames.length>1:true));
  const pushOnce=(now:number)=>{
   if(!ctx||primary?.isConnected||document.hidden||now-directScreen<220)return;
   drawPreview(ctx,scr,media,scr.animated,now,state);
   liveScreen(cv,slot.slot_index,true);
   lastDraw=now;
  };
  const tick=(now:number)=>{
   if(stopped)return;
   if(!isAnimatedNow()){raf=0;return}
   if(now-lastDraw>=intervalMs)pushOnce(now);
   raf=requestAnimationFrame(tick);
  };
  const ensureLoop=()=>{
   pushOnce(performance.now());
   if(isAnimatedNow()&&!raf)raf=requestAnimationFrame(tick);
  };
  if(scr.customImageUrl){
   void loadScreenMedia(scr.customImageUrl).then(m=>{
    if(stopped){m.dispose();return}
    media=m;
    ensureLoop();
   }).catch(()=>ensureLoop());
  }else{
   ensureLoop();
  }
  return ()=>{stopped=true;if(raf)cancelAnimationFrame(raf);media?.dispose()}
 },[active,model,slot?.slot_index,slot?.eco_mode,slot?.has_screen,config.screen]);
 useEffect(()=>{
  if(!active||model!=="x20_pro"||slot?.eco_mode||!slot?.has_rgb)return;
  const r=config.rgb;
  if(r.effect==="none"||r.mode==="Off"||!r.brightness)return;
  if(slot.connected&&isTauriRuntime()){
   let stopped=false,timer=0;
   async function sample(){
    try{
     const frame=await invoke<number[]|null>("live_rgb_preview");
     if(frame){
      if(!stopped)send("strips",{strips:[0,1].map(()=>Array.from({length:18},()=>[...frame.slice(0,3),frame[3]/255]))});
      return;
     }
     if(stopped)return;
     if(r.effect!=="screen_ambient"){
      const [red,green,blue]=parseHex(r.colorHex);
      liveStrips((u,side,t)=>stripSamples({...r,hardwareMode:r.mode,off:r.mode==="Off"},u,side,t,red,green,blue,r.brightness/100),performance.now()/1000*r.speed/55,true);
      return;
     }
     const v=await backend.sampleAmbientScreenRgb();
     const avg=v.hex_left.map((x,i)=>(x+v.hex_right[i])>>1);
     if(!stopped)send("strips",{strips:[avg,avg].map(rgb=>Array.from({length:18},()=>[...rgb,r.brightness/100]))});
    }catch{/* Keep last good sample */}
    finally{if(!stopped)timer=window.setTimeout(sample,r.effect==="screen_ambient"?120:40)}
   }
   void sample();
   return ()=>{stopped=true;clearTimeout(timer)};
  }
  const state={...r,hardwareMode:r.mode,off:false};
  const [red,green,blue]=parseHex(r.colorHex);
  let raf=0;
  const tick=(now:number)=>{
   raf=requestAnimationFrame(tick);
   if(document.hidden||now-directStrips<220||now-stripTime<33)return;
   liveStrips((u,side,t)=>stripSamples(state,u,side,t,red,green,blue,r.brightness/100),now*.001*r.speed/55,true)
  };
  raf=requestAnimationFrame(tick);
  return ()=>cancelAnimationFrame(raf)
 },[active,model,slot?.slot_index,slot?.eco_mode,slot?.has_rgb,slot?.connected,config.rgb]);
 return null;
}

type SurfaceProps={only3D?:boolean;split?:boolean;highlight?:string;model:string;finish?:string|null;rear?:boolean;flat?:boolean;children:React.ReactNode;picker?:boolean;mapping?:boolean;select?:(key:string)=>void;onPoints?:(points:Record<string,number[]>)=>void};
export function LiveSurface({only3D,split,highlight,model,finish,rear,flat,children,picker,mapping,select,onPoints}:SurfaceProps){
 const allowed=useLiveModel(model,finish??null);
 const preference="voltgeist.view."+(flat?"dashboard":picker?"picker":"studio");
 const [chosen,setShow]=useState(()=> (localStorage.getItem(preference)??(flat?"2d":"3d"))==="3d");
 const show=only3D||split||chosen;
 const [failed,setFailed]=useState("");
 const light="Bright";
 const [loaded,setLoaded]=useState("");
 const ref=useRef<HTMLIFrameElement>(null);
 const readyRef=useRef(false);
 const callbacks=useRef({select,onPoints});
 callbacks.current={select,onPoints};
 const key=model+"/"+(finish||"native");
 const active=allowed&&show&&failed!==key;
 const latestSlot=useRef({key,model,finish,picker});
 latestSlot.current={key,model,finish,picker};
 const latestPose=useRef({rear,light,mapping});
 latestPose.current={rear,light,mapping};
 const pose=()=>ref.current?.contentWindow?.postMessage({vg:"pose",...latestPose.current},location.origin);
 useLayoutEffect(()=>{
  if(!active)return;
  const win=ref.current?.contentWindow;
  if(!win)return;
  function receive(e:MessageEvent){
   if(e.origin!==location.origin||e.source!==win)return;
   const d=e.data;
   if(d?.vg==="ready"){
    readyRef.current=true;
    const s=latestSlot.current;
    if(s.picker)win?.postMessage({vg:"slot",slot:-1,model:s.model,finish:s.finish||"native",power:"rest"},location.origin);
    else {selectSurface(win!)}
    pose();
   }
   if(d?.vg==="loaded"){setLoaded(d.key||latestSlot.current.key);pose()}
   if(d?.vg==="failed")setFailed(latestSlot.current.key);
   if(d?.vg==="points")callbacks.current.onPoints?.(d.points);
   if(d?.vg==="pick")callbacks.current.select?.(d.key)
  }
  window.addEventListener("message",receive);
  return ()=>{
   window.removeEventListener("message",receive);
   readyRef.current=false;
   surfaces.delete(win);
   if(target===win){target=Array.from(surfaces).pop()??null;window.dispatchEvent(new Event("vg-live"))}
   setLoaded("");
  }
 },[active]);
 useEffect(()=>{
  if(!active||!readyRef.current)return;
  const win=ref.current?.contentWindow;
  if(!win)return;
  if(picker){
   win.postMessage({vg:"slot",slot:-1,model,finish:finish||"native",power:"rest"},location.origin);
  }else if(target!==win){
   selectSurface(win);
  }
  pose();
 },[active,key,model,finish,picker]);
 useEffect(pose,[rear,light,mapping]);
 useEffect(()=>{
  if(loaded)ref.current?.contentWindow?.postMessage({vg:"highlight",key:highlight},location.origin)
 },[highlight,loaded]);
 if(allowed===false&&!only3D&&!split)return <>{children}</>;
 const visible=active&&loaded===key;
 return <div className={"vgSurface"+(split?" vgSplit":"")+(mapping?" vgMap":"")} data-light={visible?light:""}>
  {!only3D&&<div className="vgFallback" style={{visibility:show&&!split?"hidden":"visible"}}>{children}</div>}
  {show&&!visible&&<span className="vgWait" role="status">{allowed===undefined||active?"Loading controller…":"3D model unavailable"}</span>}
  {active&&<iframe title="Live 3D controller" ref={ref} style={{opacity:visible?1:0}} src="/live/index.html?inline"/>}
  {visible&&!flat&&!mapping&&<small className="vgMouseHint">Left-drag to tilt · Right-drag to move</small>}
  <div className="vgViews">
   {!only3D&&!split&&<button type="button" onClick={()=>{localStorage.setItem(preference,show?"2d":"3d");setFailed("");setShow(!show);callbacks.current.onPoints?.({})}}>{show?"View in 2D":"View in 3D"}</button>}
  </div>
 </div>
}
