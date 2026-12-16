import {useLayoutEffect,useRef} from "react";

// Measure the final positions once per selection. Only the compositor moves
// the cells, including when a new input interrupts a previous slide.
export function useGameRail(selection:string|undefined){
  const rail=useRef<HTMLDivElement>(null);
  const positions=useRef(new Map<HTMLElement,number>());
  useLayoutEffect(()=>{
    const host=rail.current;
    if(!host)return;
    const rtl=getComputedStyle(host).direction==="rtl";
    const still=matchMedia("(prefers-reduced-motion: reduce)").matches||
      document.documentElement.classList.contains("a11y-reduced-motion")||
      localStorage.getItem("voltgeist.motion.games")==="Still";
    host.dataset.still=String(still);
    const old=positions.current;
    const next=new Map<HTMLElement,number>();
    const offsets=[...host.querySelectorAll<HTMLElement>(":scope > .vg-rail-cell")].map(el=>{
      const x=el.offsetLeft;
      next.set(el,x);
      const interpolated=new DOMMatrixReadOnly(getComputedStyle(el).transform==="none"?undefined:getComputedStyle(el).transform).m41;
      return {el,delta:(old.get(el)??x)+interpolated-x};
    });
    positions.current=next;
    const focused=host.querySelector<HTMLElement>('[aria-current="true"]')?.parentElement;
    if(focused){
      const start=focused.offsetLeft-host.scrollLeft;
      const end=start+focused.offsetWidth;
      const move=start<32?start-32:end>host.clientWidth-32?end-host.clientWidth+32:0;
      if(rtl)focused.scrollIntoView({block:"nearest",inline:"nearest",behavior:still?"instant":"smooth"});
      else if(move)host.scrollBy({left:move,behavior:still?"instant":"smooth"});
    }
    for(const {el,delta} of offsets){
      el.getAnimations().forEach(anim=>anim.cancel());
      if(!still&&Math.abs(delta)>.5)el.animate([{transform:"translate3d("+delta+"px,0,0)"},{transform:"none"}],
        {duration:280,easing:"cubic-bezier(0.22, 1, 0.36, 1)"});
    }
  },[selection]);
  return rail;
}
