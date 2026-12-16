import {invoke,isTauri} from "@tauri-apps/api/core";
import {useLinuxInput} from "../studio/LinuxRouting";
import {linux} from "../../lib/platform";
import { useEffect, useState } from "react";
import { backend, type PlayerSlot } from "../../bridge";
import { useLiveGamepad } from "../../hooks/useLiveGamepad";

const buttons = ["A","B","X","Y","LB","RB","View","Menu","L3","R3","D-pad Up","D-pad Right","D-pad Down","D-pad Left"];
const controls = [...buttons,"LT","RT","Left stick","Right stick"];
const muted = "#bac6d6";

function Stick({x,y,name}:{x:number;y:number;name:string}) {
  return <div style={{display:"grid",justifyItems:"center",gap:5}}>
    <svg width="82" height="82" viewBox="-50 -50 100 100" role="img" aria-label={name}>
      <circle r="45" fill="#090d1699" stroke="#ffffff45"/>
      <circle r="23" fill="none" stroke="#ffffff22" strokeDasharray="2 4"/>
      <path d="M-45 0H45 M0 -45V45" stroke="#ffffff30"/>
      <circle r="6" cx={x*39} cy={-y*39} fill="#e8f6ff"/>
    </svg>
    <span>{name}</span>
    <small style={{fontVariantNumeric:"tabular-nums",color:muted}}>{Math.round(x*100)} / {Math.round(y*100)}</small>
  </div>;
}

export function InputCheck({slot,enabled}:{slot:PlayerSlot;enabled:boolean}) {
  const pad = useLiveGamepad(slot.slot_index,true,16);
  const [seen, setSeen] = useState<string[]>([]);
  const [output,setOutput] = useState("");
  const [probe,setProbe] = useState("");
  const eight = slot.model_id.startsWith("eightbitdo_");
  const status=useLinuxInput(slot.slot_index);
  const device=status?.device;
  const [directions,setDirections]=useState<string[]>([]);
  const [motor,setMotor]=useState("Untested");
  const hex=(v:number)=>v.toString(16).toUpperCase().padStart(4,"0");
  const identity=device ? (device.model===slot.model_id?"Device ID matches":device.model?"Different model ID":"Unidentified device ID") : "Device ID unconfirmed";
  const axes=[pad.lx,pad.ly,pad.rx,pad.ry];
  const axisKey=axes.map((v,i)=>Math.abs(v)>=.65?["LX","LY","RX","RY"][i]+(v<0?"-":"+"):"").filter(Boolean).join("|");
  function reset(){setSeen([]);setDirections([]);setMotor("Untested");setProbe("");}
  useEffect(reset,[slot.slot_index,slot.model_id,device?.session,pad.connected]);
  useEffect(()=>{
    if(pad.connected && axisKey)setDirections(prev=>Array.from(new Set([...prev,...axisKey.split("|")])));
  },[axisKey,eight,pad.connected,device?.session]);
  async function testRumble(){
    setMotor("Sending…");
    try{
      await backend.sendRumblePulse(slot.slot_index,32,32,220);
      setMotor("Did you feel the pulse?");
    }catch{setMotor("Pulse unavailable");}
  }
  function report(){
    const data={version:"0.29.0",profile:slot.model_id,player:slot.slot_index,connected:pad.connected,
      device:device?{id:hex(device.vendor)+":"+hex(device.product),bus:device.bus,model:device.model,rumble:device.rumble}:null,
      observed:seen,missing:controls.filter(c=>!seen.includes(c)),directions,rumble: motor,identity,
      scope:"Session observations only. Firmware and onboard writes unverified."};
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download=slot.model_id+"-input-check.json";a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  const active = [...pad.pressedButtons];
  if (pad.lt >= 0.5) active.push("LT");
  if (pad.rt >= 0.5) active.push("RT");
  if (Math.hypot(pad.lx,pad.ly) >= 0.5) active.push("Left stick");
  if (Math.hypot(pad.rx,pad.ry) >= 0.5) active.push("Right stick");
  const signature = controls.filter(k=>active.includes(k)).join("|");
  useEffect(()=>{
    if (!pad.connected) setSeen([]);
    else if (signature) setSeen(old=>Array.from(new Set([...old,...signature.split("|")])));
  },[pad.connected,signature,device?.session]);
  useEffect(()=>{
    if (!enabled) { setOutput(""); return; }
    let gone=false, timer=0;
    async function update(){
      try {
        const st=await backend.getPcModeRuntimeStatus();
        if (!gone) setOutput(st.running && st.slot_index===slot.slot_index ? st.message : "Waiting for runtime");
      } catch { if(!gone) setOutput("Runtime status unavailable"); }
      if (!gone) timer=window.setTimeout(update,1800);
    }
    void update();
    return ()=>{ gone=true;window.clearTimeout(timer); };
  },[enabled,slot.slot_index]);
  async function checkUsb(){
    setProbe("Checking interfaces…");
    try {
      const list=await backend.eightBitDoProbe();
      const pids=[...new Set(list.filter(v=>v.model===slot.model_id).map(v=>v.pid))];
      setProbe(pids.length ? "Possible match • 2DC8 / "+pids.join(", ")+". Confirm this player by pressing a button." :
        "No unique model ID. Test the selected player below.");
    } catch {setProbe("USB scan unavailable.");}
  }
  return <section data-testid="input-check" className="hz-surface" style={{padding:"16px 20px",display:"grid",gap:14,fontSize:13}}>
    <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
      <strong style={{fontSize:16}}>Input check · P{slot.slot_index}</strong>
      <span role="status" style={{color:pad.connected?"#8de4c0":muted}}>
        {pad.connected ? "Receiving input" : "No input"}
      </span>
      <div style={{flex:1}}/>
      {eight && !linux && <button type="button" className="ps5-chip" onClick={checkUsb}>Check USB</button>}
      <button type="button" className="ps5-chip" onClick={reset}>Reset check</button>
    </div>
    {!linux && !slot.native_supported && isTauri() && <WindowsSource player={slot.slot_index}/>}
    {probe && <span role="status" style={{color:muted}}>{probe}</span>}
    <div style={{display:"flex",gap:18,flexWrap:"wrap",alignItems:"center"}}>
      <Stick name="Left stick" x={pad.lx} y={pad.ly}/>
      <Stick name="Right stick" x={pad.rx} y={pad.ry}/>
      <div style={{display:"grid",gap:10,flex:"1 1 280px"}}>
        <div style={{display:"flex",gap:16}}>
          {[pad.lt,pad.rt].map((v,i)=><label key={i} style={{flex:1,display:"grid",gap:4}}>
            {i?"RT":"LT"} · {Math.round(v*100)}%
            <progress value={v} max={1} style={{width:"100%",height:7,accentColor:"#9edcff"}}/>
          </label>)}
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(64px,1fr))",gap:5}}>
          {buttons.map(k=><span key={k} data-input={k} data-seen={seen.includes(k)}
            style={{padding:"6px 2px",textAlign:"center",fontSize:11.5,borderRadius:7,
              background:active.includes(k)?"#e8f6ff":seen.includes(k)?"#266450":"#ffffff0e",
              color:active.includes(k)?"#0d1723":"#e3ebf6"}}>
            {seen.includes(k)?"✓ ":""}{k.replace("D-pad ","")}
          </span>)}
        </div>
      </div>
    </div>
    <span style={{color:muted}} data-testid="input-progress">
      {seen.length} / {controls.length} observed · {pad.connected ?
        (seen.length===controls.length?"All standard inputs detected.":"Press each button and move both sticks and triggers past halfway.") :
        (linux?"Connect a Linux gamepad and check device permissions.":slot.model_id==="x01"?"Link the wired X01 above.":"Connect a controller in XInput mode for this player.")}
    </span>
    {(eight || !slot.native_supported) && <div data-testid="eight-session" style={{display:"grid",gap:8,borderTop:"1px solid #ffffff20",paddingTop:12}}>
      <strong>{slot.display_name} · P{slot.slot_index}</strong>
      {linux && <span>{identity}{device && (" · "+hex(device.vendor)+":"+hex(device.product)+" · "+(device.bus===5?"Bluetooth":device.bus===3?"USB":"evdev"))}
        {device && !device.paired_axes && " · Check right stick mode"}{device && !device.triggers && " · Check trigger mode"}</span>}
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        <span style={{color:muted}}>Move both sticks in a circle · {directions.length}/8 directions</span>
        <button type="button" className="ps5-chip" disabled={!pad.connected || slot.eco_mode || motor==="Sending…" || (linux && !device?.rumble)} onClick={testRumble}>Test rumble</button>
        <span role="status">{motor}</span>
        {motor==="Did you feel the pulse?" && <>
          <button className="ps5-chip" onClick={()=>setMotor("Felt by player")}>Yes</button>
          <button className="ps5-chip" onClick={()=>setMotor("No response reported")}>No</button>
        </>}
        <button type="button" className="ps5-chip" onClick={report}>Save input report</button>
      </div>
    </div>}
    {enabled && output && <span style={{color:muted}}>PC Mode · {output}</span>}
  </section>;
}

type Source={name:string;id:string;vid:number;pid:number;player:number|null};
function WindowsSource({player}:{player:number}){
  const [devices,setDevices]=useState<Source[]>([]);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function refresh(id?:string){
    setBusy(true);
    try{
      if(id!==undefined) await invoke("windows_bind",{slotIndex:player,id:id||null});
      const list=await invoke<Source[]>("windows_sources");
      setDevices(list);
      setMessage(list.some(d=>d.player===player)?"Bound for this session. Move a stick to verify the player.":list.length?"Select your physical controller to use Windows Gaming Input.":"No Windows gamepad detected. Connect one and refresh.");
    }catch(e){setMessage(String(e))}finally{setBusy(false)}
  }
  useEffect(()=>{void refresh()},[player]);
  return <div style={{display:"grid",gap:8}}>
    <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
      <label>Windows input &nbsp;
        <select disabled={busy} style={{background:"#142030",color:"white",padding:8,borderRadius:6,maxWidth:340}} value={devices.find(d=>d.player===player)?.id??""} onChange={e=>void refresh(e.target.value)}>
          <option value="">Default reader</option>
          {devices.map((d,i)=><option key={d.id} value={d.id} disabled={!!d.player&&d.player!==player}>{i+1}. {d.name||"Gamepad"} · {[d.vid,d.pid].map(v=>v.toString(16).padStart(4,"0")).join(":")}</option>)}
        </select>
      </label>
      <button disabled={busy} className="ps5-chip" onClick={()=>void refresh()}>Refresh</button>
      <button disabled={busy} className="ps5-chip" onClick={()=>void refresh("")}>Reset source</button>
    </div>
    <span role="status" style={{color:muted}}>{message}</span>
  </div>
}
