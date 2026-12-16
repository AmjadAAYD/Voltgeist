import {useEffect,useState} from "react";
import {backend,type LinuxInputStatus} from "../../bridge";
import {linux} from "../../lib/platform";
import type {StudioConfigState} from "./studioConfig";

export function useLinuxInput(slot:number){
  const [status,setStatus]=useState<LinuxInputStatus|null>(null);
  useEffect(()=>{
    setStatus(null);
    if(!linux)return;
    let gone=false,timer=0;
    async function poll(){
      const result=await backend.linuxInputStatus(slot).catch(()=>null);
      if(!gone){setStatus(result);timer=window.setTimeout(poll,1150);}
    }
    void poll();
    return ()=>{gone=true;window.clearTimeout(timer);};
  },[slot]);
  return status;
}

type Pc=StudioConfigState["pcMode"];
export function LinuxRouting({slot,pc,patch}:{slot:number;pc:Pc;patch:(p:Partial<Pc>)=>void}){
  const status=useLinuxInput(slot);
  const d=status?.device;
  const rows=[
    {key:"hidePhysicalPad",label:"Prevent double input",on:pc.hidePhysicalPad??true,
      note:d?.isolated?"Isolated until pause or disconnect":!d?.eligible&&d?"Shared device · isolation unavailable":
        pc.enabled&&d?"Physical input shared":"Isolate this gamepad during PC Mode"},
    {key:"linuxRumble",label:"Forward game rumble",on:pc.linuxRumble??true,
      note:d?.forwarding?"Sending game effects to this pad":d&&!d.rumble?"No writable rumble interface":"Requires rumble support and Eco Saver off"}
  ] as const;
  return <section data-testid="pcmode-linux-guide" style={{display:"grid",gap:10,fontSize:12,lineHeight:1.45,color:"#d4dde8",padding:"12px 0",borderTop:"1px solid #ffffff20"}}>
    <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
      <strong style={{color:"white",fontSize:14}}>P{slot} · {d?.label || "Gamepad routing"}</strong>
      <span style={{marginLeft:"auto",color:"#aecbe2"}}>{status?.deck?"Steam Deck · ":""}{status?.gamescope?"Gamescope · ":""}{status?(status.wayland?"Wayland":"X11"):"Linux"}</span>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(228px,1fr))",gap:8}}>
    {rows.map(r=><button type="button" key={r.key} role="switch" aria-checked={r.on} aria-label={r.label}
      onClick={()=>patch({[r.key]:!r.on})}
      style={{display:"flex",gap:8,alignItems:"center",justifyContent:"space-between",textAlign:"left",color:"white",padding:"12px 14px",background:"#ffffff09",border:"1px solid #ffffff22",borderRadius:12}}>
      <span><strong>{r.label}</strong><span style={{display:"block",fontSize:11.5,marginTop:4,color:"#bac6d6"}}>{r.note}</span></span>
      <span style={{borderRadius:20,padding:3,width:34,flexShrink:0,background:r.on?"#bce0fa":"#46505e"}}>
        <span style={{display:"block",width:14,height:14,borderRadius:"50%",background:r.on?"#162131":"white",marginLeft:r.on?"auto":0}}/>
      </span>
    </button>)}
    </div>
    <div>Choose <strong>Voltgeist Virtual Gamepad</strong> in your game. Mouse and keyboard bindings use uinput on Wayland and X11.</div>
    {(status?.deck||status?.gamescope)&&<div>Open Steam’s controller settings and put the virtual pad first. If inputs repeat, disable Steam Input for this game only. Keep the built-in controls available for navigation.</div>}
  </section>;
}
