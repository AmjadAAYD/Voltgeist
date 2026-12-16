import {useEffect,useRef,useState} from "react"
import {backend,isTauriRuntime,isGameSirModel,type PlayerSlot,type XInputSnapshot} from "../bridge"
import {uiText} from "../uiText"
import "./learn.css"

const issues=[
 "Disconnects and reconnects during play","Receiver stays connected but the controller stops responding","USB cable or port disconnects","Bluetooth pairing fails","Controller is missing from Studio","Wrong player receives input","Both physical and virtual controllers appear","PC Mode produces no input","Controller configuration is unavailable","Battery level is missing or stale","Left stick moves at rest","Right stick moves at rest","Left stick cannot reach the edge","Right stick cannot reach the edge","Left trigger stops early","Right trigger stops early","Buttons fail to register","D-pad directions are missing","Shoulder buttons do not register","Stick clicks do not register","A button stays pressed","Rear buttons repeat a face button","Lighting settings are missing","Screen upload port is missing","Stick resolution differs from the requested value"
]
const groups:Record<number,string[]>={16:["A","B","X","Y"],17:["UP","DOWN","LEFT","RIGHT"],18:["LB","RB"],19:["L3","R3"]}
const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
const percent=(v:number)=>Math.round(v*1000)/10+"%"
export function SmartDiagnosisWizard({activeSlot:slot}:{activeSlot:PlayerSlot|null}){
 const [issue,set]=useState(0),[lines,show]=useState<string[]>([]),[busy,run]=useState(false),[result,report]=useState("")
 const token=useRef(0)
 const id=slot?.model_id??"",player=slot?.slot_index??1
 useEffect(()=>{set(0);show([]);report("");run(false);return()=>{token.current++}},[id,player])
 const motion=issue>=10&&issue<=21
 const instructions=issue===10||issue===11||issue===20?"Rest both sticks and release all buttons for five seconds.":issue===12||issue===13?"Rotate the selected stick fully in both directions for five seconds.":issue===14||issue===15?"Press and release the trigger fully several times.":motion?"Press the affected controls one at a time for five seconds.":"Leave the controller connected. This scan does not change its configuration."
 async function scan(){
  if(busy||!isTauriRuntime())return
  const serial=++token.current
  const active=()=>serial===token.current
  run(true);show([]);report("")
  const log=(label:string,v:unknown)=>{if(active())show(a=>[...a,new Date().toISOString()+"  "+uiText(label)+"  "+String(v)])}
  let status="Insufficient evidence. Check the selected player and connection."
  try{
   log("Player",player+" · "+(slot?.display_name??"—")+" · "+(slot?.connection??"—"))
   if(motion){
    const samples:XInputSnapshot[]=[]
    const start=performance.now()
    while(active()&&performance.now()-start<5000){
     const s=await backend.pollXinputState(player)
     if(s.slot_index!==player||!s.connected){log("No live input",player);return}
     samples.push(s);await pause(32)
    }
    if(!active()||samples.length<20)return
    log("Samples",samples.length)
    if(issue<=13){
     const xs=samples.map(s=>issue%2?s.right_stick_x:s.left_stick_x),ys=samples.map(s=>issue%2?s.right_stick_y:s.left_stick_y)
     const radii=xs.map((x,i)=>Math.hypot(x,ys[i])).sort((a,b)=>a-b)
     log("X",percent(Math.min(...xs))+" … "+percent(Math.max(...xs)))
     log("Y",percent(Math.min(...ys))+" … "+percent(Math.max(...ys)))
     log("Median",percent(radii[Math.floor(radii.length/2)]));log("Peak",percent(radii.at(-1)!))
     status=issue<12?"Compare the resting offset with the configured deadzone. Repeat with the stick untouched.":"Check that both axes approach each endpoint. Repeat slowly before changing calibration."
    }else if(issue<=15){
     const a=samples.map(s=>issue===14?s.left_trigger:s.right_trigger)
     log(issue===14?"LT":"RT",percent(Math.min(...a))+" … "+percent(Math.max(...a)))
     status="Check whether the range starts at zero and reaches full travel. Compare with trigger stops disabled."
    }else{
     const seen=new Set(samples.flatMap(s=>s.pressed_buttons.map(x=>x.toUpperCase().replace(/^D[ _-]?PAD[ _-]?/,""))))
     log("Observed inputs",[...seen].join(", ")||"—")
     if(groups[issue])log("Not observed",groups[issue].filter(b=>!seen.has(b)).join(", ")||"—")
     if(issue===20)log("Held throughout",samples[0].pressed_buttons.filter(b=>samples.every(s=>s.pressed_buttons.includes(b))).join(", ")||"—")
     status=issue===21?"Standard input can expose a paddle as its assigned button. A separate paddle signal cannot be inferred.":"A missed press is inconclusive. Hold each button for half a second and repeat."
    }
   }else{
    const s=await backend.pollXinputState(player)
    log("Selected input",s.connected&&s.slot_index===player?uiText("Connected"):uiText("Offline"))
    log("Battery",s.battery_pct==null?"—":s.battery_pct+"% · "+s.battery_kind)
    if(!active())return
    if(issue<=6||issue===8){
     const hw=await backend.scanLiveHardware()
     log("Connected slots",hw.xinput_slots.filter(x=>x.connected).map(x=>x.slot_index).join(", ")||"—")
     log("USB",hw.usb_links.map(x=>x.label).join(", ")||"—")
     log("BLE",hw.ble_devices.length)
     status=issue===5||issue===6?"Compare the player numbers with the active game. Multiple devices alone do not prove duplicate input.":"Inventory is a snapshot. Compare a direct USB connection with the receiver and record another session."
    }
    if(!active())return
    if(issue<=3){
     const audit=await backend.runDisconnectPowerAudit()
     log("Recorded drops",audit.total_drops)
     for(const ev of audit.events.slice(0,8))log(ev.controller_name,new Date(ev.dropped_at_epoch*1000).toISOString()+" · "+ev.offline_duration_ms+" ms")
     for(const a of audit.audit_checks)log(a.label,a.status+" · "+a.detail)
     for(const e of audit.windows_usb_events.slice(0,5))log(e.provider,e.timestamp+" #"+e.event_id)
     status="Compare timestamps with the disconnect monitor below. System events and power settings are clues, not proof of a controller reboot."
    }
    if(!active())return
    if(issue===6||issue===7){
     const d=await backend.getPcDriverHealth()
     log("PC Mode",d.summary)
     status=d.vigembus_installed?"Virtual output support detected. Verify which device the game uses.":"Virtual output support was not detected. Check PC Mode and driver permissions."
    }
    if(issue===9)status=s.battery_pct==null?"No battery reading was returned. Check again on wireless power.":"This is the latest reported level. A single sample cannot establish battery health."
    if(!active())return
    if(issue===23){
     const ports=await backend.probeScreenFlashPorts()
     log("Ports",ports.detected_ports.join(", ")||"—")
     status=ports.white_flash_ready?"Screen transfer port detected. No image was written.":"No screen transfer port detected. Normal play mode may not expose it."
    }
    if(!active())return
    if([0,1,4,8,9,22,24].includes(issue)){
     if(isGameSirModel(id)||id.startsWith("eightbitdo_")){
      const p=isGameSirModel(id)?await backend.gamesirProbeHid():await backend.eightBitDoHidProbe()
      if(!active())return
      log("HID",JSON.stringify({model:p.model_id,pid:p.pid,interfaces:p.interface_count,firmware:p.firmware,connected:p.connected}))
      if(!p.connected||p.model_id!==id)status="No matching configuration interface responded. Input and configuration can use different connections."
      else if(issue===24)status="Model detected. The HID probe does not measure effective stick resolution. Test virtual output separately."
      else if(issue===8)status="The selected model responded on its configuration interface."
      else if(issue===22&&isGameSirModel(id)&&p.interface_count===1){const light=await backend.gamesirReadLighting();log("Lighting",JSON.stringify(light).slice(0,600));status="Lighting data returned. Compare the values with Studio."}
     }else if(id==="d10"){
      const p=await backend.d10ProbeWinUsb();log("WinUSB",p.link_kind);log("IMU",JSON.stringify(p.sample_imu))
      if(issue===8&&p.has_winusb_device)status="A compatible interface responded."
     }else if(id==="x10"&&issue===8){
      const p=await backend.x10ReadKrlySnapshot();log("KRLY",p.version?.firmware??'—');if(p.connected)status="A compatible interface responded."
     }else if(issue===22&&["x20","x20_pro","generic_keylinker"].includes(id)){
      const p=await backend.bleReadControllerLighting()
      if(p.connected)log("BLE RGB",p.hex+" · "+p.brightness_pct+"% · "+p.mode_label)
      if(p.connected)status="Lighting data returned. Compare the values with Studio."
     }else if(issue===8)status="No dedicated configuration probe for this connection. Check the input test separately."
    }
   }
  }catch(e){log("Error",String(e));status="A check failed. Review the recorded response before retrying."}
  finally{if(active()){report(uiText(status));run(false)}}
 }
 return <section className="evidence" data-testid="smart-diagnosis-wizard">
 <h3>Controller diagnostics</h3><strong>{slot?.display_name??uiText("No controller assigned")}</strong>
 <select aria-label="Choose a problem" value={issue} disabled={busy} onChange={e=>{set(+e.target.value);report("");show([])}}>
 {issues.map((v,i)=>i===23&&!slot?.has_screen||i===22&&!slot?.has_rgb||i===24&&!id.startsWith("gamesir_g7_pro")||i===21&&!slot?.macro_slots.length?null:<option value={i} key={v}>{uiText(v)}</option>)}</select>
 <p>{uiText(instructions)}</p>
 <button disabled={!isTauriRuntime()} data-testid="record-check" onClick={()=>{if(busy){token.current++;run(false);report(uiText("Cancelled"))}else void scan()}}>{busy?"Cancel":"Run check"}</button>
 <p role="status">{result}</p>
 {!!lines.length&&<details open><summary>Recorded evidence</summary><pre dir="ltr">{lines.join("\n")}</pre><button onClick={()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([[uiText(issues[issue]),...lines,result].join("\n")],{type:"text/plain"}));a.download="Voltgeist-diagnostics.txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}}>Save report</button></details>}
 </section>
}
