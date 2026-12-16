import {useState,useRef,useEffect} from "react"
import {createPortal} from "react-dom"
import {backend,type GameEntry,type PlayerSlot} from "../bridge"
import {useLiveGamepad} from "../hooks/useLiveGamepad"
import {evaluateSplineJS} from "./AnalogStudioModal"
import {loadGameSirStudioConfig,saveGameSirStudioConfig} from "../lib/gamesirStorage"
import {type StudioConfigState as Config,type SavedSetupEntry,type SplinePoint} from "../views/studio/studioConfig"
import {uiText} from "../uiText"
import "./learn.css"

type Props={slot:PlayerSlot|null,cfg:Config,games:GameEntry[],member:boolean,change:(fn:(c:Config)=>Config)=>void,close:()=>void}
const goals=["Improve my aim","Check stick drift","Adjust trigger travel","Remap a button","Compare game profiles","Preview a community curve","Customize lighting","Screen preview"]
const help=["Move the right stick or drag the dot. Reach each target and compare the same motion with a slower curve.","Leave the stick untouched for five seconds. Then move it slightly to see what a larger deadzone hides.","Squeeze RT or drag the slider. A shorter range reaches full output earlier but leaves less room for precise acceleration.","Choose a source and a destination. Press the source or use the test button. The original action is replaced.","Choose a game and try switching profiles. This example changes only the preview. Link a saved profile in Studio to switch automatically.","Choose a compatible curve. Compare it with your own before saving a local copy.","Choose a color and adjust brightness. Compare it with the original before saving.","Try your own artwork. Fill crops the edges while Fit preserves the entire image. This preview never flashes the controller."]
const pct=(v:number)=>Math.round(v*100)+"%"
const targets=[[.22,-.2],[-.34,.18],[.12,.29],[.78,-.38]]
const fine=[{x:0,y:0},{x:.46,y:.28},{x:.74,y:.64},{x:1,y:1}]
function validNodes(value:unknown):value is SplinePoint[]{
 return Array.isArray(value)&&value.length>=2&&value.length<=64&&value.every((p,i)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&(!i||p.x>value[i-1].x))
}
export function PlayLearn(props:Props){
 const {slot,close}=props
 const ref=useRef<HTMLDialogElement>(null)
 const [page,set]=useState(-1)
 const pad=useLiveGamepad(slot?.slot_index??1,!!slot?.connected,32)
 const previous=useRef<string[]>([])
 useEffect(()=>{
  const keys=pad.pressedButtons
  const edge=(s:string)=>keys.includes(s)&&!previous.current.includes(s)
  previous.current=keys
  const controls=Array.from(ref.current?.querySelectorAll<HTMLElement>("button:enabled,select:enabled,input:enabled")??[])
  const i=controls.indexOf(document.activeElement as HTMLElement)
  if(edge("D-pad Down")||edge("D-pad Up"))controls[(i+(edge("D-pad Up")?-1:1)+controls.length)%controls.length]?.focus()
  if(edge("Menu")||(page<0&&edge("A")))controls[i]?.click()
  if(edge("View")||(page<0&&edge("B")))page<0?close():set(-1)
 },[pad,close,page])
 const [initial]=useState(()=>[slot?.model_id,slot?.slot_index,slot?.connected].join())
 useEffect(()=>{if(initial!==[slot?.model_id,slot?.slot_index,slot?.connected].join())close()},[initial,slot,close])
 useEffect(()=>{const d=ref.current!;d.showModal();return()=>d.close()},[])
 useEffect(()=>{ref.current?.querySelector<HTMLElement>("[data-first]")?.focus()},[page])
 return createPortal(<dialog className="lesson" ref={ref} aria-labelledby="learn-title" onCancel={close} onKeyDown={e=>e.stopPropagation()}>
 <header><h2 id="learn-title">{page<0?uiText("Play & Learn"):uiText(goals[page])}</h2><button data-testid="leave-lesson" onClick={close}>Close</button></header>
 {page<0?<><p>Choose a goal. Practice never writes to your controller.</p><div className="goalList">{goals.map((name,i)=>slot&&((i===6&&!slot.has_rgb)||(i===7&&!slot.has_screen))?null:
 <button key={name} data-first={i===0?"":undefined} data-testid={"goal-"+i} onClick={()=>set(i)}><span>{uiText(name)}</span><span>↗</span></button>)}</div></>:
 <Practice live={pad} {...props} page={page} back={()=>set(-1)}/>}
 </dialog>,document.body)
}
function Practice({live,slot,cfg,games,member,change,page,back}:Props&{live:ReturnType<typeof useLiveGamepad>,page:number,back:()=>void}){

 const [sample,manual]=useState(!slot?.connected), [xy,move]=useState([0,0]),[hit,score]=useState(0)
 const [original,compare]=useState(false),[color,tint]=useState("#37c4ff"),[light,dim]=useState(80)
 const [travel,adjust]=useState(50),[zone,setZone]=useState(6),[peak,measure]=useState(0),[remaining,tick]=useState(-1)
 const [from,source]=useState("B"),[to,destination]=useState("A"),[pressed,press]=useState(false)
 const [pairs,pair]=useState<Record<string,number>>({})
 const [game,pick]=useState(""),[bank,select]=useState(1),[title,name]=useState("")
 const [art,image]=useState(""),[fill,crop]=useState(false),[notice,say]=useState("")
 const [items,list]=useState<{title:string,nodes:SplinePoint[]}[]>([]),[index,choose]=useState(0)
 const [record,replay]=useState<number[][]>([]),history=useRef<number[][]>([])
 const [frame,seek]=useState(-1)
 useEffect(()=>{
  if(page!==0&&page!==5)return
  const key=(e:KeyboardEvent)=>{if(e.code==="ShiftLeft"||e.code==="ShiftRight")compare(e.type==="keydown")}
  const release=()=>compare(false)
  window.addEventListener("keydown",key);window.addEventListener("keyup",key);window.addEventListener("blur",release)
  return()=>{window.removeEventListener("keydown",key);window.removeEventListener("keyup",key);window.removeEventListener("blur",release)}
 },[page])
 const sampleOn=sample||!live.connected
 useEffect(()=>{if(remaining>0&&!sample&&!live.connected)tick(-1)},[remaining,sample,live.connected])
 const [x,y]=frame>=0&&record[frame]?record[frame]:sampleOn?xy:[live.rx,-live.ry]
 const radius=Math.min(1,Math.hypot(x,y)),input=sampleOn?xy[0]:live.rt
 const current=cfg.curves.r_stick.splineNodes
 const nodes=page===5?items[index]?.nodes??current:fine
 const value=(n:number)=>evaluateSplineJS(original?current:nodes,n)
 const scale=value(radius)/(Math.hypot(x,y)||1)
 const trace=useRef({x,y});trace.current={x,y}
 useEffect(()=>{
  if(page!==0&&page!==5)return
  if(frame<0){history.current.push([x,y]);if(history.current.length>160)history.current.shift()}
  if(page===0&&frame<0&&hit<targets.length&&Math.hypot(x*scale-targets[hit][0],y*scale-targets[hit][1])<.11)score(hit+1)
 },[x,y,scale,hit,page,frame])
 useEffect(()=>{if(frame<0)return;const id=setTimeout(()=>seek(frame+1>=record.length?-1:frame+1),32);return()=>clearTimeout(id)},[frame,record])
 useEffect(()=>{if(remaining<=0)return;const id=setTimeout(()=>{measure(old=>Math.max(old,Math.hypot(trace.current.x,trace.current.y)));tick(remaining-1)},50);return()=>clearTimeout(id)},[remaining])
 useEffect(()=>()=>{if(art)URL.revokeObjectURL(art)},[art])
 useEffect(()=>{
  if(page!==5||!member||document.documentElement.dataset.offline==="true")return
  let stop=false
  backend.communityListItems("Analog Curve","local-device").then(r=>{
   if(stop)return
   const a=r.items.flatMap(i=>{
    if(!["universal","all",slot?.model_id].includes(i.target_model.toLowerCase()))return []
    try{const nodes=JSON.parse(i.payload_json)?.curves?.r_stick?.splineNodes;return validNodes(nodes)?[{title:i.title,nodes}]:[]}catch{return []}
   })
   list(a);if(!a.length)say("No compatible curves found.")
  }).catch(()=>say("Unable to load the Workshop."))
  return()=>{stop=true}
 },[page,member,slot?.model_id])
 const buttons=["A","B","X","Y","LB","RB","L3","R3",...(slot?.macro_slots??[])]
 const save=()=>{
  if(!slot||!title.trim()||original)return
  const values=structuredClone({...cfg,setups:[],dirtyCount:0})
  const c=values.curves.r_stick
  if(page===0||page===5){
   c.splineNodes=nodes.map(({x,y})=>({x,y}))
   if(page===0)Object.assign(c,{preset:"fine",p1x:46,p1y:28,p2x:74,p2y:64})
  }
  if(page===1)c.innerDeadzone=zone
  if(page===2)values.curves.rt.outerFull=travel
  if(page===3)values.remaps[from]=to
  if(page===6)Object.assign(values.rgb,{mode:"Solid",colorHex:color,brightness:light})
  const entry:SavedSetupEntry={id:crypto.randomUUID(),model:slot.model_id,version:1,values,name:title.trim(),author:"Local",gameTag:game||"General",updatedAt:new Date().toLocaleTimeString()}
  const setups=[entry,...cfg.setups]
  if(!saveGameSirStudioConfig(slot.model_id,{...loadGameSirStudioConfig(slot.model_id,cfg),setups})){say("Not enough local storage to save this setup.");return}
  change(prev=>({...prev,setups}));name("");say("Saved to Setups. Your active profile is unchanged.")
 }
 const pos=(v:number)=>150+122*v
 const gameSelect=<select aria-label="Game" value={game} onChange={e=>{pick(e.target.value);select(pairs[e.target.value]??1)}}><option value="">General</option>{games.map(g=><option value={g.title} key={g.id}>{g.title}</option>)}</select>
 return <><button data-first onClick={back}>All lessons</button><p>{uiText(help[page])}</p>
 <div className="lessonRow">{page<4||page===5?<button disabled={!live.connected||remaining>0} onClick={()=>manual(!sample)}>{sampleOn?"Sample input":"Live input"}</button>:null}
 {(page===0||page===5||page===6)&&<button aria-pressed={original} onClick={()=>compare(!original)}>{original?"Original":"Preview"}</button>}
 {page===0&&<span aria-live="polite">{hit} / 4</span>}
 </div>
 {(page===0||page===1||page===5)&&<div className="lessonSplit">
 <svg viewBox="0 0 300 300" role="img" aria-label="Stick movement" style={{touchAction:"none"}} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);manual(true);const r=e.currentTarget.getBoundingClientRect();move([(e.clientX-r.left-r.width/2)*300/r.width/122,(e.clientY-r.top-r.height/2)*300/r.height/122])}} onPointerMove={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))return;const r=e.currentTarget.getBoundingClientRect();move([e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2].map(n=>Math.max(-1,Math.min(1,n*300/r.width/122))))}}>
 <circle cx="150" cy="150" r="122" fill="#071426" stroke="#5e7eaa"/><path d="M28 150H272M150 28V272" stroke="#314663"/>
 {page===1?<circle cx="150" cy="150" r={1.22*zone} fill="#6ae6ff44" stroke="#6ae6ff"/>:<polyline points={history.current.map(([a,b])=>{const k=value(Math.min(1,Math.hypot(a,b)))/(Math.hypot(a,b)||1);return pos(a*k)+","+pos(b*k)}).join(" ")} fill="none" stroke="#81bcff77"/>}
 {page===0&&targets[hit]&&<circle cx={pos(targets[hit][0])} cy={pos(targets[hit][1])} r="14" fill="#ffce7740" stroke="#ffce77"/>}
 <circle cx={pos(x)} cy={pos(y)} r="5" fill="#ffffff88"/><circle cx={pos(x*(page===1?1:scale))} cy={pos(y*(page===1?1:scale))} r="7" fill="#56deff"/></svg>
 <section>{page===1?<><button disabled={remaining>0} onClick={()=>{measure(0);tick(100)}}>Measure drift</button><p>{remaining>0?Math.ceil(remaining/20)+" s":remaining===0?pct(peak):"—"}</p><label>Deadzone <b>{zone}%</b><input type="range" min="0" max="40" value={zone} onChange={e=>setZone(+e.target.value)}/></label><p>{radius*100<=zone?"Inside the deadzone":"Movement detected"}</p></>:<>
 {page===5&&(!member?<p>Claim a handle in Community to compare shared curves.</p>:<select aria-label="Community curve" value={index} onChange={e=>choose(+e.target.value)}>{items.map((i,n)=><option key={n} value={n}>{i.title}</option>)}</select>)}
 <p dir="ltr">{pct(radius)} → {pct(value(radius))}</p>
 <small dir="ltr">Shift · {uiText("Original")}</small> <button disabled={frame>=0} onClick={()=>{replay([...history.current]);seek(0)}}>Replay motion</button>
 {page===0&&<button onClick={()=>{score(0);move([0,0]);history.current=[]}}>Retry</button>}
 <p>Less output near the center makes small corrections slower. Compare full tilt too.</p></>}
 {sampleOn&&["X","Y"].map((key,i)=><label key={key}>{key}<input aria-label={key} type="range" min="-100" max="100" value={xy[i]*100} onChange={e=>move(xy.map((v,j)=>j===i?+e.target.value/100:v))}/></label>)}</section></div>}
 {page===2&&<><label>RT {pct(input)}<input type="range" disabled={!sampleOn} value={input*100} onChange={e=>move([+e.target.value/100,0])}/></label><label>Full output at {travel}%<input type="range" min="15" max="100" value={travel} onChange={e=>adjust(+e.target.value)}/></label><progress max={1} value={Math.min(input*100/travel,1)}/><b>{pct(Math.min(input*100/travel,1))}</b></>}
 {page===3&&<div className="lessonRow"><select aria-label="Select input" value={from} onChange={e=>source(e.target.value)}>{buttons.map(b=><option key={b}>{b}</option>)}</select>→<select aria-label="Assign output" value={to} onChange={e=>destination(e.target.value)}>{buttons.slice(0,8).map(b=><option key={b}>{b}</option>)}</select><button onClick={()=>press(!pressed)}>Test input</button><strong>{pressed||(!sampleOn&&live.pressedButtons.includes(from))?to:"—"}</strong></div>}
 {page===4&&<>{gameSelect}<div className="lessonRow">{Object.entries(cfg.edgeSlotNames).map(([k,n])=><button key={k} aria-pressed={bank===+k} onClick={()=>{select(+k);pair(p=>({...p,[game]:+k}))}}>{n}</button>)}</div><p>{game||uiText("General")} → {cfg.edgeSlotNames[bank as 1|2|3|4]}</p></>}
 {page===6&&<><div className="lamp" style={{background:original?cfg.rgb.colorHex:color,opacity:(original?cfg.rgb.brightness:light)/100}}/><label>Color <input type="color" value={color} onChange={e=>tint(e.target.value)}/></label><label>Brightness {light}%<input type="range" value={light} onChange={e=>dim(+e.target.value)}/></label></>}
 {page===7&&<><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)image(URL.createObjectURL(f))}}/><button onClick={()=>crop(!fill)}>{fill?"Fill":"Fit"}</button>{art&&<img className="lessonArt" alt="" style={{objectFit:fill?"cover":"contain"}} src={art}/>}</>}
 <footer className="lessonRow">{slot&&page!==7&&page!==4&&!original&&(page!==5||!!items[index])&&<>{gameSelect}<input placeholder="Setup name" value={title} maxLength={64} onChange={e=>name(e.target.value)}/><button disabled={!title.trim()} onClick={save}>Save a copy</button></>}
 <button onClick={back}>Discard</button></footer><div role="status">{uiText(notice)}</div></>
}
