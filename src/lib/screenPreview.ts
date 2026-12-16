import {drawScreenFrame,type DecodedScreenMedia} from "./screenMedia";
import type {StudioConfigState} from "../views/studio/studioConfig";

// Both displays use the same decoded frames, timing, transforms and templates.
export function drawPreview(ctx:CanvasRenderingContext2D,scr:StudioConfigState["screen"],loadedMedia:DecodedScreenMedia|null,animateOn:boolean,now:number,state:{frameIdx:number;lastFrameAt:number}){
  let {frameIdx,lastFrameAt}=state;
  const t = animateOn ? now * 0.002 * (scr.fps / 12) : 0;

  if (loadedMedia && loadedMedia.frames.length > 0) {
    if (animateOn && loadedMedia.frames.length > 1) {
      const cur = loadedMedia.frames[frameIdx % loadedMedia.frames.length];
      const targetDelay = Math.max(20, cur.delayMs || loadedMedia.defaultDelayMs);
      if (now - lastFrameAt >= targetDelay) {
        frameIdx = (frameIdx + 1) % loadedMedia.frames.length;
        lastFrameAt = now;
      }
    } else {
      frameIdx = 0;
    }
    const activeFrame = loadedMedia.frames[frameIdx % loadedMedia.frames.length];
    drawScreenFrame(ctx, activeFrame, {
      fitMode: scr.fitMode,
      rotationDeg: scr.rotationDeg,
      zoom: scr.zoom,
      panX: scr.panX,
      panY: scr.panY,
      brightness: scr.brightness,
      contrast: scr.contrast,
    });
  } else {
    drawTemplate(ctx,scr,t);
  }

  state.frameIdx=frameIdx;state.lastFrameAt=lastFrameAt;
}

// Render each template at LCD resolution before applying the same framing as imported media.
const scratch=new WeakMap<CanvasRenderingContext2D,CanvasRenderingContext2D>();
export function drawTemplate(output:CanvasRenderingContext2D,scr:StudioConfigState["screen"],t:number){
  let ctx=scratch.get(output);
  if(!ctx){
    const canvas=document.createElement("canvas");
    canvas.width=160;canvas.height=80;
    ctx=canvas.getContext("2d")??undefined;
    if(!ctx)return;
    scratch.set(output,ctx);
  }
    ctx.save();
    ctx.fillStyle = "#040812";
    ctx.fillRect(0, 0, 160, 80);
    const acc = scr.accentHex || "#38BDF8";
    if (scr.template === "cyber_horizon") {
      const g = ctx.createLinearGradient(0, 0, 0, 80);
      g.addColorStop(0, "#0A0F2C");
      g.addColorStop(0.55, "#1E1B4B");
      g.addColorStop(1, "#030612");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 160, 80);
      ctx.strokeStyle = acc;
      for (let y = 44; y < 80; y += 7) {
        const off = (t * 14) % 7;
        ctx.beginPath();
        ctx.moveTo(0, y + off);
        ctx.lineTo(160, y + off);
        ctx.stroke();
      }
    } else if (scr.template === "pulse_wave") {
      ctx.strokeStyle = acc;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x < 160; x += 2) {
        const y = 40 + Math.sin(x * 0.09 + t * 2.5) * 18 * Math.sin(x * 0.02);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else if (scr.template === "studio_ring") {
      ctx.strokeStyle = acc;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(80, 40, 24 + Math.sin(t) * 3, t, t + Math.PI * 1.45);
      ctx.stroke();
    } else if (scr.template === "starfield_warp") {
      ctx.fillStyle = "#FFFFFF";
      for (let i = 0; i < 28; i++) {
        const a = i * 2.39996;
        const d = (i * 7 + t * 28) % 80;
        ctx.fillRect(80 + Math.cos(a) * d, 40 + Math.sin(a) * d * 0.55, 2, 2);
      }
    } else if (scr.template === "plasma_halo") {
      const rad = ctx.createRadialGradient(80 + Math.cos(t) * 20, 40, 4, 80, 40, 74);
      rad.addColorStop(0, acc);
      rad.addColorStop(0.55, "#4F46E5");
      rad.addColorStop(1, "#040812");
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, 160, 80);
    } else {
      const rad = ctx.createLinearGradient(0, 0, 160, 80);
      rad.addColorStop(0, "#0F1D3A");
      rad.addColorStop(1, "#050A18");
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, 160, 80);
      ctx.strokeStyle = acc;
      ctx.strokeRect(4, 4, 152, 72);
      if(t){
        const x=80+70*Math.sin(t);
        const glow=ctx.createRadialGradient(x,40,0,x,40,60);
        glow.addColorStop(0,acc);glow.addColorStop(1,"transparent");
        ctx.globalAlpha=.42;ctx.fillStyle=glow;ctx.fillRect(5,5,150,70);ctx.globalAlpha=1;
      }
    }
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 14px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(scr.labelText || "X20 PRO", 80, 45);
    ctx.restore();
  drawScreenFrame(output,{source:ctx.canvas,width:160,height:80,delayMs:0},scr);
}
