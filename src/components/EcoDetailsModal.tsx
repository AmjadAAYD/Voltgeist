import {useEffect,useRef} from "react";
import {createPortal} from "react-dom";
import type { ControllerModelId } from "../bridge";
import {useEscapeLayer} from "../lib/escapeStack";
interface EcoDetailsModalProps {
  ecoActive: boolean;
  modelId?: ControllerModelId | null;
  onToggleEco: () => void;
  onClose: () => void;
}

export function EcoDetailsModal({ecoActive,onToggleEco,onClose}:EcoDetailsModalProps){
 const ref=useRef<HTMLDialogElement>(null)
 useEscapeLayer(true,onClose)
 useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[])
 return createPortal(<dialog ref={ref} data-testid="eco-details-modal" className="ecoSheet" aria-labelledby="power-title" onCancel={e=>{e.preventDefault();onClose()}}>
 <header>Power settings<button aria-label="Close" onClick={onClose}>×</button></header>
 <h2 id="power-title">Eco mode</h2>
 <p>Save power while you play. Your settings stay saved.</p>
 {["Controller lighting","Vibration and tests","Display uploads","Onboard profile writes"].map(label=><div key={label}>{label}<span>{ecoActive?"Paused":"Available if supported"}</span></div>)}
 <footer><button onClick={onClose}>Close</button><button onClick={()=>{onToggleEco();onClose()}}>Turn {ecoActive?"off":"on"} Eco mode</button></footer>
 </dialog>,document.body)
}
