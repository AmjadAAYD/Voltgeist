import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEscapeLayer } from "../lib/escapeStack";
import "../styles/sheets.css";

export function ConsoleSheet({label,styleName,back,children,cycle}:{
  label:string; styleName:string; back:()=>void; children:ReactNode; cycle?:(dir:number)=>void;
}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEscapeLayer(true,back);
  useLayoutEffect(()=>{
    const el=ref.current!;
    const prior=document.activeElement;
    el.showModal();
    return ()=>{ el.close(); if(prior instanceof HTMLElement && prior.isConnected) prior.focus({preventScroll:true}); };
  },[]);
  return createPortal(<dialog ref={ref} aria-label={label} className={"vg-sheet x20-no-drag "+styleName}
    onCancel={e=>{e.preventDefault();back()}}
    onClick={e=>{if(e.target===ref.current)back()}}
    onKeyDown={e=>{
      e.stopPropagation();
      if(e.key==="Escape"){e.preventDefault();back();return}
      if((e.target as HTMLElement).matches("input,textarea,select,video")) return;
      if(cycle && ["ArrowLeft","ArrowRight"].includes(e.key)){
        e.preventDefault();cycle(e.key==="ArrowLeft"?-1:1);return;
      }
      const step=["ArrowDown","ArrowRight"].includes(e.key)?1:["ArrowUp","ArrowLeft"].includes(e.key)?-1:0;
      if(!step)return;
      e.preventDefault();
      const list=Array.from(ref.current!.querySelectorAll<HTMLElement>("button:enabled, select, [tabindex='0'], input:not([hidden])")).filter(el=>el.offsetWidth&&!el.closest("[inert]"));
      list[(list.indexOf(document.activeElement as HTMLElement)+step+list.length)%list.length]?.focus();
    }}>{children}</dialog>,document.body);
}
