import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { backend, type IdentityVaultProfile as Profile } from "../bridge";
import "./profilePicture.css";
import {badgeIdToIconKey} from "../lib/badgeIcon";
import {invoke} from "@tauri-apps/api/core";
import {isTauriRuntime} from "../bridge";

const firstUse=isTauriRuntime()?invoke<number>("first_local_use").catch(()=>0):Promise.resolve(0);
function ProfileDetails({user}:{user:Profile|null}){
 const [first,setFirst]=useState(0);
 const [joined,setJoined]=useState(0);
 const [badge,setBadge]=useState("");
 const id=user?.equipped_badge;
 useEffect(()=>{
  let live=true;
  void firstUse.then(v=>{if(live)setFirst(v*1000)});
  if(user){
   const key="vg.join."+user.uid;
   setJoined(Number(localStorage.getItem(key))||0);
   if(document.documentElement.dataset.offline!=="true")void backend.communityListItems(null,"local-device").then(feed=>{
    if(!live)return;
    const member=feed.members.find(m=>m.uid===user.uid);
    const raw=member?.created_at??"";
    const ms=/^\d+$/.test(raw)?Number(raw)*(raw.length<=10?1000:1):Date.parse(raw);
    if(ms>0&&ms<=Date.now()){setJoined(ms);localStorage.setItem(key,String(ms))}
    setBadge(feed.badge_catalog?.find(b=>b.id===id)?.name??"");
   }).catch(()=>{});
  }
  return ()=>{live=false};
 },[user,id]);
 const date=(n:number)=>new Date(n).toLocaleDateString(document.documentElement.lang,{dateStyle:"long"});
 return <div className="memberDates">
 <div><span>Equipped badge</span>{id?<strong><img alt="" src={"/badges/"+encodeURIComponent(badgeIdToIconKey(id))+".png"} onError={e=>e.currentTarget.hidden=true}/>{badge||id.replace(/^badge-/,"").replaceAll("-"," ")}</strong>:<span>None</span>}</div>
 {user&&<div><span>Member since</span><bdi>{joined?date(joined):"—"}</bdi></div>}
 {first>0&&<div><span>First recorded use on this PC</span><bdi>{date(first)}</bdi></div>}
 </div>
}

const key = (user: Profile | null) => "voltgeist.avatar.v1." + (user?.uid ?? "guest");
function stored(user: Profile | null) {
  return localStorage.getItem(key(user)) || user?.pfp_url || "";
}
export async function savePicture(user: Profile | null, png: string) {
  localStorage.setItem(key(user), png);
  window.dispatchEvent(new Event("vg-picture"));
  if (!user) return null;
  const bytes = Array.from(atob(png.split(",")[1]), (c) => c.charCodeAt(0));
  return await backend.communityUpdatePicture(user.uid, bytes);
}
async function crop(file: File) {
  if (file.size > 12 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type))
    throw Error("Choose a PNG, JPEG or WebP up to 12 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d")!,
      side = Math.min(bitmap.width, bitmap.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 64, 64);
    return c.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}
function Portrait({ src }: { src: string }) {
  const [failed, setFailed] = useState("");
  return src && src !== failed ? (
    <img src={src} onError={() => setFailed(src)} alt="Profile picture" />
  ) : (
    <svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="16" cy="11" r="4.75" />
      <path d="M7 25c.5-9 17.5-9 18 0" />
    </svg>
  );
}
export function PictureInput({
  src,
  busy,
  change,
  reading,
}: {
  src: string;
  busy: boolean;
  change: (value: string) => void | Promise<void>;
  reading: (isReading: boolean) => void;
}) {
  const [error, setError] = useState("");
  return (
    <div className="vgPictureInput">
      <label>
        <Portrait src={src} />
        {src ? "Change picture" : "Add profile picture"}
        <input
          type="file"
          aria-label="Profile picture"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={async (e) => {
            const f = e.currentTarget.files?.[0];
            if (!f) return;
            e.currentTarget.value = "";
            setError("");
            reading(true);
            try {
              await change(await crop(f));
            } catch (e) {
              setError(e instanceof Error ? e.message : "Could not read this picture.");
            } finally {
              reading(false);
            }
          }}
        />
      </label>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
export function ProfilePicture({
  user,
  updated,
  large = false,
}: {
  user: Profile | null;
  updated: (p: Profile) => void;
  large?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [draft, setDraft] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [, refresh] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const update = () => refresh((i) => i + 1);
    window.addEventListener("vg-picture", update);
    return () => window.removeEventListener("vg-picture", update);
  }, []);
  useEffect(() => {
    if (open) {
      const d = ref.current!;
      d.showModal();
      return () => d.close();
    }
  }, [open]);
  const image = stored(user);
  async function accept(png:string){
    setDraft(png); setBusy(true); setError("");
    try {
      const result=await savePicture(user,png);
      if(result)updated(result);
      setOpen(false);
    }catch(e){setError((stored(user)===png?"Saved locally. ":"")+String(e))}
    finally{setBusy(false)}
  }
  return (
    <>
      <button
        className="vgPortrait"
        data-large={large}
        type="button"
        title="Edit profile picture"
        aria-label="Edit profile picture"
        onClick={() => {
          setDraft("");
          setError("");
          setOpen(true);
        }}
      >
        <Portrait src={image} />
      </button>
      {open &&
        createPortal(
          <dialog
            ref={ref}
            className="vgPictureDialog"
            onKeyDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onCancel={(e) => {
              e.preventDefault();
              if (!busy) setOpen(false);
            }}
          >
            <h2>{user ? "@" + user.handle : "Profile picture"}</h2>
            <ProfileDetails key={user?.uid} user={user}/>
            <PictureInput src={draft || image} change={accept} busy={busy} reading={setBusy} />
            <p>
              {user
                ? "Choosing a picture updates your public Workshop profile immediately."
                : "This picture stays on this device."}
            </p>
            {error && <p role="alert">{error}</p>}
            <footer>
              <button disabled={busy} onClick={() => setOpen(false)}>
                Close
              </button>
              {error&&draft&&<button disabled={busy} onClick={()=>void accept(draft)}>Retry sync</button>}
              {busy&&<span role="status">Saving…</span>}
            </footer>
          </dialog>,
          document.body,
        )}
    </>
  );
}

export function MemberPortrait({uid,url,badge}:{uid:string;url?:string|null;badge?:string|null}){
 const [,refresh]=useState(0);
 useEffect(()=>{const changed=()=>refresh(i=>i+1);window.addEventListener("vg-picture",changed);
 return ()=>window.removeEventListener("vg-picture",changed)},[]);
 const image=localStorage.getItem("voltgeist.avatar.v1."+uid)||url||"";
 return <span className="vgMemberPortrait"><Portrait src={image}/>{badge&&<img key={badge} className="vgPortraitBadge" alt="" src={"/badges/"+badge+".png"} onError={e=>e.currentTarget.hidden=true}/>}</span>
}
