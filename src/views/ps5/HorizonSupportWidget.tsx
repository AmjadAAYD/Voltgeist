import { useState } from "react";
import { ConsoleSheet } from "../../components/ConsoleSheet";
import {X, ArrowUpRight, Heart} from "lucide-react";

import { backend } from "../../bridge";
import { playCue } from "../../audio";
import { VOLTGEIST_HOME, EASYSMX_HOME } from "../../components/SupportPopover";



export function HorizonSupportWidget(){
  const [open,show]=useState(false);
  const leave=(url:string)=>{playCue("enter");void backend.openExternalUrl(url);show(false)};
  return <>
    <button className="vg-give" data-testid="horizon-support-trigger" onClick={()=>show(true)}><Heart size={16}/>Support</button>
    {open&&<ConsoleSheet label="Support Voltgeist" styleName="vg-support" back={()=>show(false)}>
      <div data-testid="horizon-support-modal">
        <header>Support Voltgeist<button onClick={()=>show(false)} aria-label="Close support"><X/></button></header>
        <p>Help keep Voltgeist free and independent.</p>
        <button data-testid="horizon-support-kofi" onClick={()=>leave(VOLTGEIST_HOME)}>Voltgeist website<ArrowUpRight size={19}/></button>
        <button data-testid="horizon-support-referral" onClick={()=>leave(EASYSMX_HOME)}>EasySMX store<ArrowUpRight size={19}/></button>
        <small>Official links open in your browser.</small>
      </div>
    </ConsoleSheet>}
  </>
}
