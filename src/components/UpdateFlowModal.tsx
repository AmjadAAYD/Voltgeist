import { useRef, useState } from "react";
import { ArrowUpRight, Download, X } from "lucide-react";
import {backend,type UpdateRelease} from "../bridge";
import {ConsoleSheet} from "./ConsoleSheet";

export function UpdateFlowModal({canInstall=true,release,currentVersion,onClose,message,offline}:{
  canInstall?:boolean;release:UpdateRelease|null;currentVersion:string;onClose:()=>void;message:string;offline:boolean;variant?:"ps5"|"v027"
}){
  const [phase,set]=useState<"ready"|"working"|"restart"|"failed">("ready");
  const [reason,explain]=useState("");
  const busy=useRef(false);
  const close=()=>{if(!busy.current)onClose()};
  async function install(){
    if(!canInstall||!release||busy.current||offline)return;
    busy.current=true;
    try{
      if(phase!=="restart"){
        set("working");
        const r=await backend.installGitHubUpdate(release);
        if(!r.ok||!r.sha256_verified||!r.restart_ready||r.installed_version!==release.version)
          throw new Error(r.message||"Installation did not complete.");
        try{ localStorage.setItem("voltgeist.expected.version",release.version); } catch{}
        set("restart");
        await new Promise(resolve=>setTimeout(resolve,1250));
      }
      try{await backend.restartAfterUpdate();}
      catch{explain("Close and reopen Voltgeist to finish the update.")}
    }catch(e){set("failed");explain(String(e instanceof Error?e.message:e))}
    finally{busy.current=false}
  }
  const raw=release?.changelog??"";
  const photos=Array.from(raw.matchAll(/(?:!\[[^\]]*\]\(|<img[^>]*?src=["'])(https:\/\/(?:github\.com\/(?:user-attachments|AmjadAAYD\/voltgeist)\/|raw\.githubusercontent\.com\/AmjadAAYD\/voltgeist\/|(?:www\.)?voltgeist\.app\/)[^\s"')>]+)/gi),m=>m[1]).slice(0,6);
  const notes=raw.replace(/!\[[^\]]*\]\([^)]+\)|<img[^>]*>/gi,"").replace(/\[([^\]]+)\]\([^)]+\)/g,"$1").replace(/[*`]/g,"").replace(/^#+\s*/gm,"").trim();
  return <ConsoleSheet label="Software update" styleName="vg-update" back={close}>
    <section data-testid="update-flow-modal">
      <header>Software update<button disabled={phase==="working"} onClick={close} aria-label="Close"><X/></button></header>
      {release?<><h1>Voltgeist V{release.version}</h1>
        <small>Installed V{currentVersion}   ·   GitHub   ·   {(release.exe_size/1e6).toFixed(1)} MB</small>
        <div className="vg-release-text" tabIndex={0}><h3>What's new</h3>
          {!offline && photos.map((src,i)=><img key={i} src={src} alt={"Release screenshot "+(i+1)} loading="lazy" referrerPolicy="no-referrer" onError={e=>e.currentTarget.hidden=true}/>)}
          {notes || "No release notes supplied."}</div>
        <p role="status">{offline?"Reconnect to download the update.":!canInstall?"Download the appropriate package from GitHub.":phase==="working"?"Downloading from GitHub, verifying SHA-256 and installing…":phase==="restart"?reason||"Installed. Restarting Voltgeist…":phase==="failed"?reason:
        "Save your work first. Voltgeist will install this release and restart automatically. Your settings will be kept."}</p>
        <footer><button onClick={()=>void backend.openExternalUrl("https://github.com/AmjadAAYD/voltgeist/releases")}>View on GitHub<ArrowUpRight size={16}/></button>
          {canInstall && <button data-testid="confirm-update" disabled={phase==="working"||offline} onClick={()=>void install()}><Download size={17}/>{phase==="restart"?"Restart now":phase==="working"?"Installing…":"Download, install and restart"}</button>}</footer>
      </>:<p role="status">{message}</p>}
    </section>
  </ConsoleSheet>
}
