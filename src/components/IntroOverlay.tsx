import {useEffect,useRef} from "react";


import {useEscapeLayer} from "../lib/escapeStack";

export type WakeStage="waking"|"focusing"|"settling"|"done";
type Props={muted?:boolean;onToggleMuted?:()=>void;onStageChange?:(stage:WakeStage)=>void;onFinish:()=>void};

export function IntroOverlay(props:Props){
  const current=useRef(props);
  current.current=props;
  const finished=useRef(false);
  function finish(){
    if(finished.current)return;
    finished.current=true;
    current.current.onFinish();
  }
  useEscapeLayer(true,finish);
  useEffect(()=>{
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches||document.documentElement.classList.contains("a11y-reduced-motion");
    const key=(event:KeyboardEvent)=>{
      if(event.key.toLowerCase()==="m")current.current.onToggleMuted?.();
      if([" ","Enter","Escape"].includes(event.key)){event.preventDefault();finish()}
    };
    window.addEventListener("keydown",key);
    const scene=document.getElementById("vg-arrival")!;
    scene.hidden=false;
    scene.classList.remove("depart");
    scene.addEventListener("click",finish);

    const settle=setTimeout(()=>{
      current.current.onStageChange?.("settling");
      scene.classList.add("depart");
    },2210);
    const stop=setTimeout(finish,reduced?0:3210);
    return ()=>{
      
      clearTimeout(settle);
      clearTimeout(stop);
      window.removeEventListener("keydown",key);
      scene.removeEventListener("click",finish);
      scene.hidden=true;
    };
  },[]);
  return null;
}
export function ArrivalChoice(){
  return <label style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:14,padding:"12px 0"}}>
    Startup animation
    <select aria-label="Startup animation" style={{padding:"9px 16px",background:"#152135",color:"white",border:"1px solid #ffffff38",borderRadius:8}}
      defaultValue={localStorage.getItem("voltgeist.arrival")||"cycle"}
      onChange={e=>localStorage.setItem("voltgeist.arrival",e.target.value)}>
      <option value="cycle">Cycle on launch</option>
      {["Flow","Cascade","Ascent","Crosscurrent","Tide"].map((name,i)=><option key={i} value={i}>{name}</option>)}
    </select>
  </label>
}
