import {linux} from "../../lib/platform";
import { useEffect, useRef, useState } from "react";
import { backend } from "../../bridge";
import type { StudioConfigState } from "../studio/studioConfig";

const keys = ["M", "M1", "M2", "M3", "M4"];
const targets = ["Disabled","A","B","X","Y","LB","RB","LT","RT","L3","R3","View","Menu","D-pad Up","D-pad Down","D-pad Left","D-pad Right"];
type Props = {
  slot: number;
  config: StudioConfigState;
  onChange: (update:(prev: StudioConfigState)=>StudioConfigState)=>void;
};

export function X01Input(props: Props) {
  if (linux) return <section className="hz-surface" data-testid="x01-linux" style={{padding:16,marginBottom:12}}>
    <strong>EasySMX X01 · Linux evdev</strong>
    <p>Connect the wired controller in XInput mode. Standard controls are available through Linux. The independent M button reader requires Windows.</p>
  </section>;
  return <X01Reader {...props}/>;
}
function X01Reader({slot,config,onChange}: Props) {
  const [devices,setDevices]=useState<string[]>([]);
  const [choice,setChoice]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [active,setActive]=useState<string|null>(null);
  const [buttons,setButtons]=useState<string[]|null>(null);
  const [seen,setSeen]=useState<string[]>([]);
  const [revision,refresh]=useState(0);
  const lastDevice=useRef<string|null>(null);
  const linked=active!==null && buttons!==null;
  useEffect(()=>{
    let alive=true;
    let timer=0;
    const poll=async()=>{
      try{
        const data=await backend.x01Input(slot);
        if(!alive)return;
        if (!data.instance && lastDevice.current) {
          setMessage("Device disconnected. Reconnect and scan again.");
          setSeen([]);
        }
        lastDevice.current=data.instance;
        setActive(data.instance);
        const held=data.input?.pressed_buttons ?? null;
        setButtons(held);
        if(held) setSeen(prev=>[...new Set([...prev,...keys.filter(k=>held.includes(k))])]);
        if(data.instance)timer=window.setTimeout(poll,65);
      }catch(e){if(alive){setButtons(null);setMessage(String(e))}}
    };
    void poll();
    return ()=>{alive=false;window.clearTimeout(timer)};
  },[slot,revision]);

  async function scan(){
    setBusy(true);setMessage("");setChoice("");
    try{
      const list=await backend.x01Devices();
      setDevices(list);
      if(!list.length)setMessage("No wired candidates found. Connect the X01 in XInput mode and scan again.");
    }catch(e){setMessage(String(e))}
    finally{setBusy(false)}
  }
  async function bind(id:string|null){
    setBusy(true);setMessage("");
    try{
      await backend.x01Bind(slot,id);
      lastDevice.current=id;
      setSeen([]);setActive(id);setButtons(null);setChoice("");setDevices([]);refresh(n=>n+1);
      if(!id)onChange(p=>({...p,pcMode:{...p.pcMode,enabled:false},mouseMode:{...p.mouseMode,enabled:false}}));
    }catch(e){setMessage(String(e))}
    finally{setBusy(false)}
  }
  return <section className="hz-surface" data-testid="x01-input" style={{padding:"16px 20px",display:"grid",gap:12,borderInlineStart:"3px solid #e9b557",marginBottom:12}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}>
      <strong>Wired input · EasySMX X01</strong>
      <span style={{color:linked?"#83edbc":"#ecd2a0",fontSize:13}}>{linked?"Receiving input":active?"Disconnected":"Choose a device"}</span>
    </div>
    <div style={{fontSize:13,color:"#cdd4de",lineHeight:1.5}}>
      {active ? "Press each extra button to check its signal. The reader stays linked for this session." :
        "Other controllers share this USB ID. Unplug the X01 and scan, then reconnect it and scan again. Choose the new entry."}
    </div>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
      {!active ? <>
        <button type="button" disabled={busy} className="ps5-frosted-pill" style={{padding:"9px 16px"}} onClick={scan}>Scan USB</button>
        {devices.length>0 && <>
          <select aria-label="X01 USB instance" className="hz-select" style={{maxWidth:"100%"}} value={choice} onChange={e=>setChoice(e.target.value)}>
            <option value="">Select USB device</option>
            {devices.map(d=><option key={d} value={d}>{d}</option>)}
          </select>
          <button type="button" disabled={!choice||busy} className="ps5-frosted-pill-primary" style={{padding:"9px 16px"}} onClick={()=>bind(choice)}>Link as X01</button>
        </>}
      </> : <>
        <button type="button" disabled={busy} className="ps5-frosted-pill" style={{padding:"9px 16px"}} onClick={()=>bind(null)}>Unlink</button>
        <span style={{fontSize:12}}>{active}</span>
      </>}
      {message && <span role="status" style={{fontSize:12,color:"#e7c894"}}>{message}</span>}
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(100px,1fr))",gap:9}}>
      {keys.map(key=><label key={key} style={{display:"grid",gap:7,fontWeight:600,fontSize:13,color:buttons?.includes(key)?"#98f9c5":"#f4f5f6"}}>
        <span>{key} <small style={{fontWeight:400}}>{buttons?.includes(key)?"Pressed":seen.includes(key)?"Seen":"Unverified"}</small></span>
        <select className="hz-select" style={{width:"100%",minWidth:0}} aria-label={"Map "+key}
          value={config.pcMode.x01Buttons?.[key]??"Disabled"}
          onChange={e=>{
            const value=e.target.value;
            onChange(p=>({...p,pcMode:{...p.pcMode,x01Buttons:{...p.pcMode.x01Buttons,[key]:value}}}));
          }}>{targets.map(name=><option key={name}>{name}</option>)}</select>
      </label>)}
    </div>
    <small style={{lineHeight:1.5,color:"#bdc6d4"}}>Enable PC Mode for remaps. Stock firmware may mirror ordinary buttons. PadLab observed five independent signals on modified BR25 R1 firmware. Voltgeist leaves firmware untouched.</small>
  </section>;
}
