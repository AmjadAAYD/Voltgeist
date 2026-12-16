import {memo,useEffect,useRef,useState} from "react";
import type {GameEntry} from "../bridge";

import {getGameWallpaperStatus,getOrderedHeroCandidates,loadGalleries,markWallpaperShown,offlineGallery,requestGameArtPool,useCustomWallpaperVersion} from "../lib/gameCovers";
import {drawScene,picture} from "../lib/dashboardScene";

const turns=new Map<string,number>();
const delay=(ms:number)=>new Promise<void>(resolve=>window.setTimeout(resolve,ms));
export const DashboardHero=memo(function DashboardHero({game,games=[],fastMode,still,onResolvedSrc}:{
  game:GameEntry;games?:GameEntry[];fastMode:boolean;still:boolean;onResolvedSrc?:(s:string|null)=>void
}){
  useCustomWallpaperVersion();
  const stage=useRef<HTMLDivElement>(null);
  const current=useRef<{game:string;url:string;canvas:HTMLCanvasElement;index:number}|null>(null);
  const animation=useRef<Animation|null>(null);
  const lastTurn=useRef(0);
  const status=getGameWallpaperStatus(game);
  const candidates=getOrderedHeroCandidates(game);
  const first=status.activeUrl??candidates[0];
  const offline=offlineGallery();
  const [turn,cycle]=useState(0);
  const index=games.findIndex(g=>g.id===game.id);
  const custom=status.customUrl||status.pinnedUrl;
  useEffect(()=>{
    if(custom||!status.autoRotate||still)return;
    const timer=setInterval(()=>{
      if(document.hidden || document.querySelector("dialog[open],.vg-welcome,[aria-modal=true]") ||
        document.documentElement.classList.contains("a11y-reduced-motion") || matchMedia("(prefers-reduced-motion: reduce)").matches)return;
      cycle(v=>v+1);
    },60000);
    return ()=>clearInterval(timer);
  },[game.id,first,custom,still,status.autoRotate]);
  useEffect(()=>{
    void loadGalleries([game]);
    const t=setTimeout(()=>void requestGameArtPool(game),600);
    return ()=>clearTimeout(t);
  },[game.id,game.title,offline]);
  useEffect(()=>{
    let cancelled=false;
    const host=stage.current!;
    const rotate=lastTurn.current!==turn && !custom && status.autoRotate && current.current?.game===game.id;
    async function display(url:string,img:HTMLImageElement|null){
      if(cancelled)return;
      // A new request may arrive mid-dissolve. Keep the old pair intact until it
      // settles, then commit only the latest decoded selection.
      if(animation.current){
        if(!rotate)animation.current.finish();
        await animation.current.finished.catch(()=>{});
      }
      if(cancelled)return;
      const prev=current.current;
      if(prev?.game===game.id&&prev.url===url&&!rotate)return;
      lastTurn.current=turn;
      const canvas=document.createElement("canvas");
      canvas.className="vg-game-scene";
      canvas.dataset.game=game.id;
      const variant=(turns.get(game.id)||0)+(rotate?1:0);
      turns.set(game.id,variant);
      drawScene(canvas,game,img,!custom&&status.autoRotate,variant,fastMode);
      const dir=prev&&prev.index>index?-1:1;
      const reduce=still||document.documentElement.classList.contains("a11y-reduced-motion")||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const shouldAnimate=Boolean(prev&&!reduce);
      // Paint hidden before DOM insertion so WebView2 never flashes frame 0 at full opacity.
      if(shouldAnimate)canvas.style.opacity="0";
      host.appendChild(canvas);
      current.current={game:game.id,url,canvas,index};
      onResolvedSrc?.(img?.src??null);
      const retire=()=>{if(prev){prev.canvas.remove();prev.canvas.width=prev.canvas.height=0;}};
      if(!shouldAnimate){retire();return;}
      const effect=canvas.animate([
        {opacity:0,transform:fastMode?"translateZ(0)":"translate3d("+(dir*1.1)+"%,0,0) scale(1.036)"},
        {opacity:1,transform:"translateZ(0)"}
      ],{duration:fastMode?180:rotate?1100:320,easing:"cubic-bezier(0.22, 1, 0.36, 1)",fill:"forwards"});
      animation.current=effect;
      const finish=()=>{
        canvas.style.opacity="1";
        effect.cancel();
        retire();
        if(animation.current===effect)animation.current=null;
      };
      effect.finished.then(finish,finish);
    }
    async function resolve(){
      if(current.current?.game===game.id&&current.current.url===first&&!rotate)return;
      // Skip network work for games passed over while a player holds the D-pad.
      if(current.current&&current.current.game!==game.id&&first?.startsWith("https:"))await delay(65);
      if(cancelled)return;
      const local=candidates.find(u=>u.startsWith("/")||u.startsWith("data:"));
      const list=[...new Set(rotate?[first,...candidates]:[first,local,...candidates])].filter((s):s is string=>!!s);
      if(first===""&&!rotate&&!custom)list.length=0;
      if(rotate && current.current){
        const i=list.indexOf(current.current.url);
        if(i>=0)list.push(...list.splice(0,i+1));
      }
      // Keep the preceding scene until one usable image is decoded. No
      // intermediate placeholder or late upgrade during the same selection.
      const deadline=performance.now()+(rotate?6000:local?1050:1800);
      for(const url of list){
        if(cancelled)return;
        const remote=/^(https?:|file:)/i.test(url);
        const remaining=deadline-performance.now();
        if(remote&&url!==custom&&remaining<=0)continue;
        const img=remote&&url!==custom?await Promise.race([picture(url),delay(remaining).then(()=>null)]):await picture(url);
        if(cancelled)return;
        if(!img)continue;
        if(url!==custom&&(img.naturalWidth<1200||img.naturalHeight<580||img.naturalWidth/img.naturalHeight<1.3))continue;
        await display(url,img);
        if(!cancelled&&!custom)markWallpaperShown(game.id,url);
        return;
      }
      if(!cancelled){
        await display("",null);
        if(!cancelled&&!custom)markWallpaperShown(game.id,"");
      }
    }
    void resolve().catch(()=>{ /* Keep the last good canvas if the webview loses its graphics context. */ });
    return ()=>{cancelled=true;};
  },[game.id,first,custom,offline,still,fastMode,status.autoRotate,index,onResolvedSrc,turn]);
  return <div className="vg-hero-stage" data-testid="ps5-crossfade-hero" ref={stage} aria-hidden="true"/>;
});
