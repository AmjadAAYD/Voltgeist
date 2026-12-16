import {backend,type GameEntry} from "../bridge";
import {noteDimensions,offlineGallery} from "./gameCovers";

function sceneDims(fastMode:boolean):[number,number]{
  if(fastMode)return [1920,1080];
  if(typeof window==="undefined")return [2560,1440];
  const dpr=Math.min(window.devicePixelRatio||1,2);
  const w=Math.round((window.innerWidth||1920)*dpr);
  if(w<=1920)return [1920,1080];
  if(w<=2560)return [2560,1440];
  return [3840,2160];
}
const session=Math.floor(Math.random()*0xffffffff);
const pending=new Map<string,Promise<HTMLImageElement|null>>();
const decoded=new Map<string,HTMLImageElement>();
const failures=new Map<string,number>();
export function picture(url:string):Promise<HTMLImageElement|null>{
  const cached=decoded.get(url);
  if(cached)return Promise.resolve(cached);
  const key=(offlineGallery()?"offline:":"online:")+url;
  if((failures.get(key)??0)>Date.now())return Promise.resolve(null);
  const started=pending.get(key);
  if(started)return started;
  const task=(async()=>{
    let src=url;
    if(/^(https?:|file:)/i.test(url)){
      if(offlineGallery()&&!("__TAURI_INTERNALS__" in window))return null;
      src=await backend.readCachedArtworkImage(url,offlineGallery());
    }
    if(!src)return null;
    const img=new Image();
    img.decoding="async";
    img.referrerPolicy="no-referrer";
    img.src=src;
    await img.decode();
    if(!img.naturalWidth||!img.naturalHeight)return null;
    noteDimensions(url,img);
    // Limit retained textures even on monitors with large galleries.
    // Count actual decoded pixels, including very large original publisher files.
    const pixels=(el:HTMLImageElement)=>el.naturalWidth*el.naturalHeight;
    let used=[...decoded.values()].reduce((n,entry)=>n+pixels(entry),pixels(img));
    while(decoded.size && (decoded.size>=3||used>24000000)){
      const oldest=decoded.keys().next().value!;
      used-=pixels(decoded.get(oldest)!);
      decoded.delete(oldest);
    }
    decoded.set(url,img);
    return img;
  })().catch(()=>{failures.set(key,Date.now()+60000);return null;}).finally(()=>pending.delete(key));
  pending.set(key,task);
  return task;
}
function randomFor(id:string,rotate:boolean){
  let n=rotate?session:17;
  for(const ch of id)n=Math.imul(n^ch.charCodeAt(0),16777619);
  return ()=>{n=(Math.imul(1664525,n)+1013904223)>>>0;return n/4294967296;};
}

// A new landscape is drawn locally when no suitable key art exists. No UI captures.
function horizon(c:CanvasRenderingContext2D,rand:()=>number,accent:string,W:number,H:number){
  const hue=180+Math.floor(130*rand());
  const sky=c.createLinearGradient(0,0,0,H);
  sky.addColorStop(0,"#090f1b");
  sky.addColorStop(.39,"hsl("+hue+" 26% 37%)");
  sky.addColorStop(.66,"#f1caa7");
  sky.addColorStop(1,"#131924");
  c.fillStyle=sky;c.fillRect(0,0,W,H);
  const x=W*(.53+rand()*.28),y=H*(.38+rand()*.2);
  const bloom=c.createRadialGradient(x,y,0,x,y,W*.39);
  bloom.addColorStop(0,"#ffdeb9bc");bloom.addColorStop(.55,accent+"45");bloom.addColorStop(1,"#00000000");
  c.fillStyle=bloom;c.fillRect(0,0,W,H);
  c.fillStyle="#fff1d7c0";c.beginPath();c.arc(x,y,W*(.021+rand()*.032),0,Math.PI*2);c.fill();
  const s=W/3840;
  for(let i=0;i<8;i++){
    const base=H*(.54+i*.047),phase=rand()*7;
    const ink=c.createLinearGradient(0,base-200*s,0,base+370*s);
    ink.addColorStop(0,"hsl("+hue+" 26% "+(55-i*6)+"%)");
    ink.addColorStop(1,"hsl("+hue+" 25% "+(74-i*8)+"%)");
    c.fillStyle=ink;c.beginPath();c.moveTo(0,H);
    let drift=0;
    const step=Math.max(2,Math.round(3*s));
    for(let j=0;j<=W;j+=step){
      drift=drift*.992+(rand()-.5)*9*s;
      const slope=(130*Math.sin(j/(750*s)+phase)+60*Math.cos(j/(292*s)+phase*3)+18*Math.sin(j/(87*s)+phase))*s;
      c.lineTo(j,base+slope+drift);
    }
    c.lineTo(W,H);c.closePath();c.fill();
  }
}
export function drawScene(canvas:HTMLCanvasElement,game:GameEntry,img:HTMLImageElement|null,rotate:boolean,turn=0,fastMode=false){
  const [W,H]=sceneDims(fastMode);
  canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext("2d",{alpha:false})!;
  const rand=randomFor(game.id+(rotate?String(turn):""),rotate);
  const accent=/^#[a-f0-9]{6}$/i.test(game.accent_hex||"")?game.accent_hex!:"#7d92b7";
  if(!img){horizon(ctx,rand,accent,W,H);canvas.dataset.source="landscape";return;}
  const w=img.naturalWidth,h=img.naturalHeight;
  canvas.dataset.source=w+"x"+h;
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";
  // A Workshop preview is often a small square, even for a widescreen scene.
  // Keep the full composition and feather the edges into a low-frequency matte.
  if(!rotate&&(w<1000||w/h<1.3)&&img.src.startsWith("data:")){
    const sample=document.createElement("canvas");
    sample.width=26;sample.height=15;
    sample.getContext("2d")!.drawImage(img,0,0,26,15);
    ctx.drawImage(sample,0,0,W,H);
    ctx.fillStyle="#04071066";ctx.fillRect(0,0,W,H);
    const scale=Math.min(W*.8/w,H*.86/h,Math.max(2,1040/Math.max(w,h)));
    const sw=Math.round(w*scale),sh=Math.round(h*scale);
    const frame=document.createElement("canvas");frame.width=sw;frame.height=sh;
    const fc=frame.getContext("2d")!;
    fc.drawImage(img,0,0,sw,sh);fc.globalCompositeOperation="destination-in";
    for(const gradient of [fc.createLinearGradient(0,0,sw,0),fc.createLinearGradient(0,0,0,sh)]){
      gradient.addColorStop(0,"transparent");gradient.addColorStop(.12,"black");
      gradient.addColorStop(.88,"black");gradient.addColorStop(1,"transparent");
      fc.fillStyle=gradient;fc.fillRect(0,0,sw,sh);
    }
    ctx.drawImage(frame,(W-sw)/2,(H-sh)/2);
    frame.width=frame.height=0;
    return;
  }
  // Preserve wide Steam compositions. Let the artwork itself fill the upper/lower margins.
  const wide=w/h>2.25;
  const zoom=rotate?1+rand()*.036:1;
  const scale=(wide?W/w:Math.max(W/w,H/h))*zoom;
  const dw=w*scale,dh=h*scale;
  if(wide){
    const small=document.createElement("canvas");
    small.width=36;small.height=20;
    small.getContext("2d")!.drawImage(img,0,0,36,20);
    ctx.drawImage(small,0,0,W,H);
    ctx.fillStyle="#03071488";ctx.fillRect(0,0,W,H);
  }
  const dx=(W-dw)*(rotate?.38+rand()*.24:.5),dy=(H-dh)*.5;
  ctx.drawImage(img,dx,dy,dw,dh);
  if(wide){
    for(const [a,b] of [[dy,dy+140],[dy+dh,dy+dh-140]]){
      const edge=ctx.createLinearGradient(0,a,0,b);
      edge.addColorStop(0,"#0a0d15cc");edge.addColorStop(1,"#0a0d1500");
      ctx.fillStyle=edge;ctx.fillRect(0,a,W,b-a);
    }
  }
  if(rotate){
    const x=W*(.25+rand()*.68),y=H*rand()*.65;
    const light=ctx.createRadialGradient(x,y,0,x,y,W*.56);
    light.addColorStop(0,accent+"22");light.addColorStop(1,accent+"00");
    ctx.globalCompositeOperation="screen";ctx.fillStyle=light;ctx.fillRect(0,0,W,H);
    ctx.globalCompositeOperation="source-over";
  }
}
