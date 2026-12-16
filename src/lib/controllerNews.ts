import { backend } from "../bridge";
import { useEffect, useState, useMemo } from "react";

import seed from "./officialVideos.json";
export const channels = ["EasySMX", "GameSir", "8BitDo"] as const;
export const channelIDs = {GameSir:"UCNDccbcXX0SqzXNLShdBK2g",EasySMX:"UC22V9yNxi2VxSpvzm9xA7dQ","8BitDo":"UCq8DaEJTsIzrh0O6nIVzKoQ"};
type Channel = typeof channels[number];
type Video = { channel: Channel; id: string; title: string; date: string; seconds:number; summary:string };
const interval = 15 * 60_000;
const key = "voltgeist.controller.video.v4";
type Feed = Partial<Record<Channel, { checked: number; videos: Video[] }>>;
export function parseVideos(xml: string, channel: Channel): Video[] {
  if (!xml || xml.length>1048576 || /<!DOCTYPE/i.test(xml)) return [];
  const doc = new DOMParser().parseFromString(xml,"application/xml");
  if (doc.querySelector("parsererror")) return [];
  const seen = new Set<string>(), videos: Video[] = [];
  for (const entry of Array.from(doc.getElementsByTagName("entry"))) {
    const text = (tag:string) => entry.getElementsByTagName(tag)[0]?.textContent?.trim() ?? "";
    const id = text("yt:videoId"), title=text("title").slice(0,180), date=text("published");
    if (!/^[\w-]{11}$/.test(id) || !title || !Number.isFinite(Date.parse(date)) || seen.has(id)) continue;
    if(text("yt:channelId")!==channelIDs[channel])continue;
    if(stream.test(title)) continue;
    const known=(seed[channel].videos as Video[]).find(v=>v.id===id);
    videos.push({channel,id,title,date,seconds:known?.seconds??0,summary:known?.summary??""});
    seen.add(id);
  }
  return videos.slice(0,15);
}

const stream=/\b(?:live|livestreams?|streams?|streaming|rebroadcast|replay|premiere|vod|playthrough)\b|直播/i;
const valid=(v:Video)=>Number.isInteger(v.seconds)&&v.seconds>0&&v.seconds<=600&&typeof v.summary==="string"&&!!v.summary.trim()&&!stream.test(v.title);
async function enrich(entries:Video[],prior:Video[],active:()=>boolean){
  const results:Video[]=[];
  let checks=0;
  for(const v of entries){
    if(!active()||document.hidden||!navigator.onLine)break;
    const saved=prior.find(p=>p.id===v.id&&p.title===v.title);
    if(valid(v))results.push(v);
    else if(saved&&valid(saved))results.push(saved);
    else if(checks++<4){
      const data=await backend.videoDetails(v.channel,v.id).catch(()=>null);
      if(data){
        const next={...v,...data};
        if(valid(next))results.push(next);
      }
    }
    if(results.length===5)break;
  }
  return newest([...results,...prior.filter(v=>!entries.some(e=>e.id===v.id))]);
}
function newest(videos:Video[]){
  const seen=new Set<string>();
  videos=videos.filter(valid).filter(v=>{
    const k=v.title.trim().toLowerCase().replace(/\s+/g," ");
    if(seen.has(k))return false;seen.add(k);return true;
  });
  return videos.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,5);
}

function cached():Feed {
  try {
    const data=JSON.parse(localStorage.getItem(key) || "{}");
    return Object.fromEntries(channels.filter(c=>Array.isArray(data?.[c]?.videos) &&
      data[c].videos.every((v:Video)=>v?.channel===c && Number.isFinite(Date.parse(v.date)) && typeof v.title==="string" && /^[\w-]{11}$/.test(v.id)))
      .map(c=>[c,{checked:data[c].checked,videos:newest(data[c].videos)}]));
  } catch { return {}; }
}

export function useControllerNews(offline:boolean) {
  const [feed,setFeed]=useState<Feed>(()=>{
    const initial:Feed=cached();
    for(const c of channels){
      const prior=initial[c];
      const videos=Array.from(new Map([...(seed[c].videos as Video[]),...(prior?.videos||[])].map(v=>[v.id,v])).values());
      initial[c]={checked:prior?.checked||0,videos:newest(videos)};
    }
    return initial;
  });
  useEffect(()=>{
    if (offline) return;
    let live=true;
    const pending=new Set<Channel>();
    const attempts=new Map<Channel,number>();
    const tick=()=>{
      if (document.hidden || !navigator.onLine) return;
      const previous=cached();
      for (const channel of channels) {
        const elapsed=Date.now()-(previous[channel]?.checked||0);
        if (pending.has(channel) || (elapsed>=0 && elapsed<interval) || Date.now()-(attempts.get(channel)||0)<300000) continue;
        attempts.set(channel,Date.now());
        pending.add(channel);
        void backend.controllerFeed(channel).catch(()=>"").then(async xml=>{
          if(!live) return;
          const entries=parseVideos(xml,channel);
          if(!entries.length)return;
          const videos=await enrich(entries,previous[channel]?.videos??seed[channel].videos as Video[],()=>live);
          if(!live)return;
          if(!videos.length)return;
          const saved=cached();
          const next={...saved,[channel]:{checked:Date.now(),videos}};
          try { localStorage.setItem(key,JSON.stringify(next)); } catch { /* memory only */ }
          setFeed(old=>({...old,[channel]:next[channel]}));
        }).catch(()=>{}).finally(()=>pending.delete(channel));
      }
    };
    const timer=setTimeout(tick,850), repeat=setInterval(tick,60_000);
    document.addEventListener("visibilitychange",tick);
    window.addEventListener("online",tick);
    return ()=>{live=false;clearTimeout(timer);clearInterval(repeat);
      document.removeEventListener("visibilitychange",tick);window.removeEventListener("online",tick);};
  },[offline]);
  return useMemo(()=>channels.flatMap(c=>feed[c]?.videos||[])
    .sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)),[feed]);
}
