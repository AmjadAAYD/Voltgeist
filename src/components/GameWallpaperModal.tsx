import { useEffect, useState, useRef, type ChangeEvent } from "react";
import {X,Shuffle,Check,ChevronLeft,ChevronRight,SlidersHorizontal,RefreshCw,Search,Upload} from "lucide-react";
import {WallpaperSubmission} from "./WallpaperSubmission";
import {ConsoleSheet} from "./ConsoleSheet";

import {picture} from "../lib/dashboardScene";
import {
  backend,
  type ArtworkCacheStats,
  type GameEntry,
  type GameWallpaperItem,
} from "../bridge";
import { playCue } from "../audio";
import {
  clearCustomWallpaper,
  getCustomWallpaper,
  getGameWallpaperPool,
  getGameWallpaperStatus,
  pinGameWallpaper,
  requestGameArtPool,
  setCustomWallpaper,
  setGameAutoRotate,
  measuredSize,
  noteDimensions,
  offlineGallery,
  shuffleNextGameWallpaper,
  useCustomWallpaperVersion,
} from "../lib/gameCovers";

interface GameWallpaperModalProps {
  open: boolean;
  game: GameEntry | null;
  onClose: () => void;
  onToast: (message: string) => void;
}

function formatResTag(item: GameWallpaperItem): string {
  const size=measuredSize(item.url)??(item.url.startsWith("/")?[item.width,item.height]:null);
  if(!size)return "Original";
  const [w,h]=size;
  return (w>=3840 && h>=2160 ? "4K+ · ":"")+w+" × "+h;
}

function formatBytesMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function GameWallpaperModal({
  open,
  game,
  onClose,
  onToast,
}: GameWallpaperModalProps) {
  useCustomWallpaperVersion();
  const [submitting,submit]=useState(false);
  const [,updateSizes]=useState(0);
  const [urlInput, setUrlInput] = useState("");
  const [loadingPool, setLoadingPool] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [cacheStats, setCacheStats] = useState<ArtworkCacheStats | null>(null);
  const [failedThumbUrls, setFailedThumbUrls] = useState<Record<string, boolean>>({});
  const [dbQuery, setDbQuery] = useState("");
  const [dbSearching, setDbSearching] = useState(false);
  const [dbExtraItems, setDbExtraItems] = useState<GameWallpaperItem[]>([]);

  useEffect(() => {
    if (!open || !game) return;
    setUrlInput(getCustomWallpaper(game.id)?.startsWith("https:")?getCustomWallpaper(game.id)!:"");
    submit(false);
    setDbQuery(game.title);
    setDbExtraItems([]);
    setFailedThumbUrls({});
    setLoadingPool(true);
    void requestGameArtPool(game, false).finally(() => setLoadingPool(false));
    void backend
      .getArtworkCacheStats()
      .then(setCacheStats)
      .catch(() => {});
  }, [open, game?.id]);

  async function handleSearchDatabases() {
    const q = dbQuery.trim();
    if (!q || dbSearching || offlineGallery()) return;
    playCue("button");
    setDbSearching(true);
    try {
      const hits = await backend.searchGameDatabases(q);
      const found: GameWallpaperItem[] = [];
      const seen = new Set<string>();
      for (const h of hits) {
        for (const w of h.wallpapers) {
          if (!/screenshot|gameplay|\/ss_|background_raw|storepagebackground|fanart/i.test(w.url+" "+w.label) && !seen.has(w.url)) {
            seen.add(w.url);
            found.push(w);
          }
        }
      }
      setDbExtraItems(found);
      onToast(
        found.length > 0
          ? `Found ${found.length} artwork match${found.length === 1 ? "" : "es"} across game databases.`
          : `No extra artwork hits for "${q}". Try the full title or connect another provider.`
      );
    } finally {
      setDbSearching(false);
    }
  }

  const basePool = game ? getGameWallpaperPool(game) : [];
  const pool = [
    ...basePool,
    ...dbExtraItems.filter((item) => !basePool.some((b) => b.url === item.url)),
  ];
  const status = game ? getGameWallpaperStatus(game) : null;

  async function handleForceCheckUpdate() {
    if (!game || checkingUpdate) return;
    playCue("button");
    setCheckingUpdate(true);
    try {
      const fresh = await requestGameArtPool(game, true);
      void backend
        .getArtworkCacheStats()
        .then(setCacheStats)
        .catch(() => {});
      if (fresh?.has_fresh_update) {
        onToast(
          fresh.update_title
            ? `New update artwork detected for ${game.title}: ${fresh.update_title}`
            : `Updated artwork and icon refreshed for ${game.title}.`
        );
      } else {
        onToast(
          `Checked ${game.title} (${fresh?.wallpapers.length ?? pool.length} curated wallpapers ready).`
        );
      }
    } finally {
      setCheckingUpdate(false);
    }
  }

  function handleShuffleNext() {
    if (!game) return;
    playCue("nav");
    const nextUrl = shuffleNextGameWallpaper(game);
    if (nextUrl) {
      onToast(`Switched ${game.title} to next curated wallpaper.`);
    }
  }


  const [more,expand]=useState(false);
  const options=useRef<HTMLButtonElement>(null);
  const closeOptions=()=>{submit(false);expand(false);requestAnimationFrame(()=>options.current?.focus())};
  const [hover,preview]=useState("");
  const [src,display]=useState("");
  const film=useRef<HTMLDivElement>(null);
  const url=hover||status?.activeUrl||"";
  const scroll=(direction:number)=>{
    const el=film.current;
    if(!el)return;
    const dest=el.scrollLeft+direction*el.clientWidth*.78;
    el.scrollTo({left:direction<0&&el.scrollLeft<2?el.scrollWidth:direction>0&&el.scrollLeft+el.clientWidth>=el.scrollWidth-2?0:dest,
      behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  };
  useEffect(()=>{
    if(open)film.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:"nearest",inline:"center"});
  },[open,game?.id,status?.activeUrl]);
  const chosen=pool.find(w=>w.url===url);
  useEffect(()=>{expand(false);preview("");display("")},[open,game?.id]);
  useEffect(()=>{
    let live=true;
    if(!open||!url){ display("");return; }
    const timeout=setTimeout(()=>{
      void picture(url).then(img=>{if(live){display(img?.src||"");updateSizes(n=>n+1)}});
    },hover?95:0);
    return ()=>{live=false;clearTimeout(timeout)};
  },[url,open,hover]);
  if(!open||!game||!status)return null;
  const rotating=!status.customUrl&&!status.pinnedUrl&&status.autoRotate;
  function reset(){
    if(!game)return;
    clearCustomWallpaper(game.id);setUrlInput("");setGameAutoRotate(game,true);preview("");
  }
  function upload(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];
    if(!file||!game)return;
    const reader=new FileReader();
    reader.onload=()=>{setCustomWallpaper(game.id,String(reader.result));onClose()};
    reader.readAsDataURL(file);
  }
  return <ConsoleSheet label="Wallpaper" styleName="vg-gallery" back={()=>more?closeOptions():onClose()}>
    <div data-testid="custom-wallpaper-modal" className="vg-gallery-body">
      {src&&<img key={src.slice(-90)} className="vg-full" src={src} alt=""/>}
      <header inert={more||undefined}>Wallpaper<button onClick={onClose} aria-label="Close wallpaper"><X size={24}/></button></header>
      <section inert={more||undefined}>
        <h1>{game.title}</h1>
        <p>{chosen?chosen.label+"   ·   "+formatResTag(chosen):status.customUrl?"Custom wallpaper":"Dynamic background"}</p>
        <div className="vg-carousel">
          {pool.length>1&&<button aria-label="Scroll wallpapers left" className="vg-prev" onClick={()=>scroll(-1)}><ChevronLeft/></button>}
          <div ref={film} className="vg-film" onMouseLeave={()=>preview("")}>
          {pool.map((item,i)=>{
            const remote=/^https?:/.test(item.url);
            const visible=!(remote&&offlineGallery())&&!failedThumbUrls[item.url];
            return <button type="button" key={item.url} aria-label={"Pin "+item.label} aria-pressed={item.url===status.activeUrl}
              onMouseEnter={()=>preview(item.url)} onFocus={()=>preview(item.url)} onBlur={()=>preview("")}
              onClick={()=>{
                if(!basePool.some(w=>w.url===item.url))setCustomWallpaper(game.id,item.url);
                else pinGameWallpaper(game,item.url);
                preview("");playCue("enter")
              }}>
              {visible?<img alt="" loading="lazy" referrerPolicy="no-referrer" src={item.thumb_url||item.url}
                onError={()=>setFailedThumbUrls(v=>({...v,[item.url]:true}))}
                onLoad={e=>{if(!item.thumb_url||item.thumb_url===item.url){noteDimensions(item.url,e.currentTarget);updateSizes(n=>n+1)}}}/>:
                <span>{offlineGallery()?"Offline":"Unavailable"} · {i+1}</span>}
              {item.url===status.activeUrl&&<Check size={18}/>}
            </button>
          })}
        </div>
          {pool.length>1&&<button aria-label="Scroll wallpapers right" className="vg-next" onClick={()=>scroll(1)}><ChevronRight/></button>}
        </div>
        <div className="vg-actions">
          {<button title="Change on launch and every minute while browsing" data-testid="wallpaper-rotate" role="switch" aria-checked={rotating}
            onClick={()=>{if(rotating)setGameAutoRotate(game,false);else reset()}}>
            <Shuffle size={18}/>Auto-rotate <b>{rotating?"On":"Off"}</b>
          </button>}
          {basePool.length>1&&!status.customUrl&&<button onClick={()=>{preview("");handleShuffleNext()}}>Next wallpaper<ChevronRight size={17}/></button>}
          <button ref={options} aria-expanded={more} onClick={()=>expand(true)}><SlidersHorizontal size={17}/>More options</button>
        </div>
      </section>
      {more&&<div className="vg-shade" onClick={closeOptions}>
        <aside onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Tab")e.stopPropagation()}}>
          {submitting?<WallpaperSubmission title={game.title} back={()=>submit(false)}/>:<>
          <header>More options<button autoFocus onClick={closeOptions} aria-label="Back to wallpapers"><X/></button></header>
          <button disabled={offlineGallery()} onClick={()=>submit(true)}><Upload size={17}/>Submit a wallpaper for review</button>
          <button disabled={offlineGallery()||checkingUpdate||loadingPool} onClick={()=>void handleForceCheckUpdate()}>
            <RefreshCw size={17}/>{checkingUpdate?"Checking…":"Check for official artwork"}</button>
          <form onSubmit={e=>{e.preventDefault();void handleSearchDatabases().then(closeOptions)}}>
            <label htmlFor="vg-db">Search artwork databases</label>
            <div><input id="vg-db" value={dbQuery} onChange={e=>setDbQuery(e.target.value)}/>
              <button aria-label="Search databases" disabled={offlineGallery()||dbSearching||!dbQuery.trim()}><Search size={19}/></button></div>
          </form>
          <button onClick={()=>document.getElementById("vg-art-file")?.click()}><Upload size={17}/>Choose a local image</button>
          <input id="vg-art-file" hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={upload}/>
          <form onSubmit={e=>{e.preventDefault();if(/^https:\/\//i.test(urlInput.trim())){setCustomWallpaper(game.id,urlInput.trim());onClose()}}}>
            <label htmlFor="vg-url">Image URL</label>
            <div><input id="vg-url" type="url" placeholder="https://" value={urlInput} onChange={e=>setUrlInput(e.target.value)}/>
              <button disabled={offlineGallery()||!/^https:\/\//i.test(urlInput.trim())}>Apply</button></div>
          </form>
          <button onClick={()=>{reset();closeOptions()}}>Restore rotation</button>
          {cacheStats&&<small>Cache   {formatBytesMb(cacheStats.total_bytes)} / {formatBytesMb(cacheStats.budget_bytes)}</small>}
          </>}
        </aside>
      </div>}
    </div>
  </ConsoleSheet>
}
