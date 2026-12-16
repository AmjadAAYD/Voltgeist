import {LiveSurface} from "../../components/LiveController";
import {useState} from "react";
import type {PlayerSlot} from "../../bridge";
import type {StudioConfigState} from "../studio/studioConfig";

interface MapProps {
 slot:PlayerSlot;
 current:string;
 choose:(s:string)=>void;
}
const inputs=[
 ["LT",100,36,14,23],["LB",120,36,14,68],["L3",114,80,14,113],["View",160,57,14,158],
 ["D-pad Up",154,115,14,203],["D-pad Left",138,128,14,248],["D-pad Down",154,144,14,293],
 ["RT",300,36,506,23],["RB",280,36,506,68],["Y",286,60,506,113],["B",309,81,506,158],
 ["A",286,99,506,203],["X",262,81,506,248],["R3",244,121,506,293],["Menu",240,57,325,13],["D-pad Right",170,128,177,303],
] as const;
const easy=[[117,41],[128,45],[112,98],[174,95],[155,122],[138,141],[155,161],[283,41],[272,45],[288,77],[310,99],[288,119],[265,98],[246,142],[225,95],[172,141]];
const labels:Record<string,string>={"D-pad Up":"↑","D-pad Down":"↓","D-pad Left":"←","D-pad Right":"→"};
export function InputPad({slot,current,choose}:MapProps){
 const g7=slot.model_id==="gamesir_g7_pro_8k",generic=!g7&&slot.model_id!=="x20_pro";
 const [pts,setPts]=useState<Record<string,number[]>>({});
 const src=slot.image_path|| (g7?"/controllers/gamesir_g7_pro_8k/front-full.webp":"/controllers/x20_pro/front-full.webp");
 return <svg className="inputPad" viewBox="-10 -10 540 336" aria-label={generic?"Reference controller":slot.display_name}>
 <foreignObject x="60" y="10" width="400" height="300"><LiveSurface model={slot.model_id} finish={slot.finish_id} mapping onPoints={setPts}><img src={src} style={{width:400,height:300}}/></LiveSurface></foreignObject>
 {inputs.map(([k,gx,gy,x,y],i)=>{
 const [px,py]=pts[k]?[pts[k][0]*400,pts[k][1]*300]:g7?[gx,gy]:easy[i],active=k===current;
 const left=x===14,right=x===506;
 const from=left?x+19:right?x-19:x;
 return <g key={k} data-selected={active}
 onClick={()=>choose(k)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose(k)}}}>
 <path d={left||right?"M"+from+" "+y+" H"+(left?85:435)+" L"+(px+60)+" "+(py+10):"M"+x+" "+y+" L"+(px+60)+" "+(py+10)} fill="none" stroke="currentColor" opacity={active?1:.5} strokeWidth={active?2:1}/>
 <circle cx={px+60} cy={py+10} r={active?7:3.5} fill="currentColor" stroke="#13191d"/>
 <circle cx={px+60} cy={py+10} r="14" fill="transparent"/>
 <rect role="button" aria-label={k+" · select input"} aria-pressed={active} tabIndex={0} x={x-22} y={y-15} width="44" height="30" rx="4" stroke="currentColor" fill={active?"white":"#11161e"}/>
 <text pointerEvents="none" x={x} y={y+5} textAnchor="middle" fill={active?"#11161e":"white"}>{labels[k]||k}</text>
 </g>})}</svg>
}

const actions=["Left Click","Right Click","Middle Click","Browser Back","Browser Forward"];
export function MouseDiagram({m,patch,...props}:MapProps&{m:StudioConfigState["mouseMode"];patch:(p:Partial<StudioConfigState["mouseMode"]>)=>void}){
 const key=props.current,hz=m.turboRates[key]||0;
 return <div className="bindingPair"><InputPad {...props}/>
 <div className="mouseShell" aria-label="Mouse buttons">
 {actions.map((action,i)=><button key={action} title={action} aria-label={"M"+(i+1)+" "+action} aria-pressed={m.mappings[key]===action} onClick={()=>patch({mappings:{...m.mappings,[key]:action}})}>M{i+1}</button>)}
 <button className="autoClick" aria-pressed={hz>0} title="Repeat while held" onClick={()=>patch({mappings:{...m.mappings,[key]:actions.includes(m.mappings[key])?m.mappings[key]:"Left Click"},turboRates:{...m.turboRates,[key]:hz?0:10}})}>Turbo</button>
 </div></div>
}
export function KeyDiagram({assign,bound,...props}:MapProps&{assign:(s:string)=>void;bound:string}){
 return <div className="bindingPair typing"><InputPad {...props}/><div className="keyBed">{["1 2 3 4 5 6 7 8 9 0","Q W E R T Y U I O P","A S D F G H J K L","Z X C V B N M","Shift Space Enter"].map(row=><div key={row}>{row.split(" ").map(k=>{
 const val=k==="Shift"?"Left Shift":k;
 return <button key={k} aria-pressed={bound===val} onClick={()=>assign(val)}>{k}</button>
 })}</div>)}</div></div>
}