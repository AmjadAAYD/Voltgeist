import {useEffect,useRef,useState} from "react";
import {backend} from "../bridge";
import {ChevronLeft,ImagePlus,Check} from "lucide-react";
import {offlineGallery} from "../lib/gameCovers";

export async function prepareWallpaper(file:File){
 if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>24*1024*1024)throw Error("Choose a PNG, WebP or JPEG up to 24 MB.");
 const bmp=await createImageBitmap(file);
 try{
 const {width:w,height:h}=bmp;
 if(w<960||h<540||w<=h||w/h>3)throw Error("Use landscape artwork at least 960 × 540 and no wider than 3:1.");
 const c=document.createElement("canvas");
 for(let scale=Math.min(3840/w,2160/h,1);w*scale>=960&&h*scale>=540;scale*=.8){
 c.width=Math.round(w*scale);c.height=Math.round(h*scale);
 const ctx=c.getContext("2d",{alpha:false})!;
 ctx.imageSmoothingQuality="high";ctx.drawImage(bmp,0,0,c.width,c.height);
 for(const quality of [.92,.8,.68]){
 const url=c.toDataURL("image/webp",quality);
 if(!url.startsWith("data:image/webp;")) {
 if(file.type==="image/webp"&&file.size<=1572864&&w<=3840&&h<=2160){
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(String.fromCharCode(...bytes.slice(12,16))==="VP8 "){
 let result="";for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.slice(i,i+8192));
 return "data:image/webp;base64,"+btoa(result)
 }}
 throw Error("This system needs an opaque, still WebP file under 1.5 MiB.");
 }
 if(url.length<=2097175)return url;
 }
 }
 throw Error("Choose a smaller picture.");
 }finally{bmp.close()}
}
export function WallpaperSubmission({title,back}:{title:string;back:()=>void}){
 const [q,type]=useState(title),[selected,select]=useState(""),[names,list]=useState<string[]>([]),[image,show]=useState(""),[busy,block]=useState(false),[status,note]=useState(""),[sent,done]=useState(false);
 const submitted=useRef(false);
 useEffect(()=>{
 let active=true;
 const t=setTimeout(async()=>{
 if(!q.trim())return;
 const hits=await backend.searchGameDatabases(q.trim()).catch(()=>[]);
 if(active)list([...new Set([title,...hits.map(g=>g.title)])].filter(n=>n.toLowerCase().includes(q.trim().toLowerCase())).slice(0,7));
 },300);
 return ()=>{clearTimeout(t);active=false}
 },[q,title]);
 async function send(){
 if(submitted.current||!selected||!image)return;
 submitted.current=true;block(true);
 try{note(await backend.submitWallpaper(selected,image.split(",")[1]));done(true)}catch(e){note(String(e));submitted.current=false}finally{block(false)}
 }
 return <div className="artSubmit">
 <button onClick={back} disabled={busy}><ChevronLeft size={16}/> Wallpaper options</button>
 <h2>Share a wallpaper</h2>
 {sent?<p role="status">{status}</p>:<>
 <label htmlFor="vg-game-search">Game</label>
 <input id="vg-game-search" autoFocus value={q} onChange={e=>{type(e.target.value);select("");list([])}} disabled={busy}/>
 <div className="gameMatches">{(selected?[selected]:names).map(n=><button key={n} disabled={busy} aria-pressed={selected===n} onClick={()=>{select(n);type(n)}}>{n}{selected===n&&<Check size={15}/>}</button>)}</div>
 {image&&<img src={image} alt="Submission preview"/>}
 <label className="artChoose"><ImagePlus size={18}/>{image?"Change image":"Choose artwork"}<input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={async e=>{
 const f=e.currentTarget.files?.[0];e.currentTarget.value="";if(!f)return;
 block(true);note("");show("");try{show(await prepareWallpaper(f))}catch(e){note(String(e))}finally{block(false)}
 }}/></label>
 <p>Submit artwork you have permission to share. An admin reviews it before it appears in the game’s gallery.</p>
 <button className="artSend" disabled={!selected||busy||offlineGallery()||!image} onClick={()=>void send()}>{busy?"Working…":"Submit for review"}</button>
 <p role="status">{status}</p></>}
 </div>
}