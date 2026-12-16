import {useState,useEffect} from "react"
import {backend} from "../bridge"

const bundled:[RegExp,string][]=[
 [/forza|horizon 5|sim racing/i,"1551360"],[/valorant|competitive fps/i,"valorant"],[/rocket league/i,"252950"],
 [/esports/i,"730"],[/apex/i,"1172470"],[/counter.strike|\bcs2\b/i,"730"],[/elden ring|souls/i,"1245620"],[/cyberpunk/i,"1091500"],
 [/fortnite/i,"fortnite"],[/genshin/i,"genshin-impact"],[/minecraft/i,"minecraft"],[/overwatch/i,"overwatch-2"],[/witcher/i,"292030"],[/halo infinite/i,"1240440"]
]
const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,"")
const cache=new Map<string,Promise<string>>()
export function SetupCover({name,fallback,custom}:{name:string;fallback?:string;custom?:string}){
 const [loaded,set]=useState({name:"",url:""})
 const [error,bad]=useState("")
 const id=bundled.find(([pattern])=>pattern.test(name))?.[1]
 useEffect(()=>{
  if(custom||id||name.length<3||/^(general|default|bank |profile )/i.test(name))return
  let done=false
  const t=setTimeout(()=>{
   if(!cache.has(name)){
    if(cache.size>100)cache.clear()
    cache.set(name,backend.searchGameDatabases(name).then(rows=>{
     const match=rows.find(row=>normalize(row.title)===normalize(name))
     return match?.wallpapers[0]?.thumb_url||match?.wallpapers[0]?.url||match?.cover_url||""
    }).catch(()=>""))
   }
   cache.get(name)!.then(url=>{if(!done)set({name,url})})
  },500)
  return ()=>{done=true;clearTimeout(t)}
 },[name,id,custom])
 const src=custom||(id?"/game-icons/"+id+"-hero.webp":loaded.name===name?loaded.url:"")||fallback
 return src&&src!==error?<img className="setupCover" src={src} alt="" onError={()=>bad(src)}/>:<span className="artFallback" aria-hidden="true">{name.slice(0,2).toUpperCase()}</span>
}
export async function setupPhoto(f:File){
 if(f.size>12582912||!/^image\/(jpeg|png|webp)$/.test(f.type))throw Error("Choose a JPEG, PNG or WebP up to 12 MB.")
 const b=await createImageBitmap(f)
 try{
  const c=document.createElement("canvas")
  c.width=960;c.height=540
  const scale=Math.max(960/b.width,540/b.height),w=scale*b.width,h=scale*b.height
  c.getContext("2d")!.drawImage(b,(960-w)/2,(540-h)/2,w,h)
  return c.toDataURL("image/jpeg",.8)
 }finally{b.close()}
}