import { memo, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, X, Play, ArrowUpRight } from "lucide-react";
import { useControllerNews,channels } from "../../lib/controllerNews";
import { ConsoleSheet } from "../../components/ConsoleSheet";
import {
  backend,
  type CommunityItem,
  type IdentityVaultProfile,
  type NewsroomFeedResponse,
  type UpdateCheckResult,
} from "../../bridge";
import { playCue } from "../../audio";
import { tr } from "../../i18n";
const SESSION_PHRASE_SEED_KEY = "voltgeist_session_phrase_seed_v2";

function getLaunchPhraseSeed(): number {
  if (typeof window === "undefined") return 0;
  try {
    const existing = window.sessionStorage.getItem(SESSION_PHRASE_SEED_KEY);
    if (existing !== null) {
      const parsed = Number.parseInt(existing, 10);
      if (Number.isFinite(parsed)) return parsed;
    }
    const fresh = Math.floor(Math.random() * 1000);
    window.sessionStorage.setItem(SESSION_PHRASE_SEED_KEY, String(fresh));
    return fresh;
  } catch {
    return 0;
  }
}

const GREETING_PHRASES_MORNING = [
  "Good morning, @{h}",
  "Fresh sticks this morning, @{h}",
  "Early warm-up session, @{h}",
  "Zero drift morning, @{h}",
  "Coffee and crisp aim, @{h}",
  "Rise and calibrate, @{h}",
  "Morning lobby is yours, @{h}",
  "Clean input start, @{h}",
  "Ready to roll today, @{h}",
  "Dialed in early, @{h}",
];

const GREETING_PHRASES_AFTERNOON = [
  "Good afternoon, @{h}",
  "Locked in this afternoon, @{h}",
  "Afternoon rank climb, @{h}",
  "Curves primed and ready, @{h}",
  "Queueing up next, @{h}",
  "Peak response mode, @{h}",
  "Sharp triggers this afternoon, @{h}",
  "Good to see you back, @{h}",
  "Horizon Deck is live, @{h}",
  "Time to dominate, @{h}",
];

const GREETING_PHRASES_EVENING = [
  "Good evening, @{h}",
  "Prime time gaming, @{h}",
  "Evening lobby ready, @{h}",
  "Clutch hours begin, @{h}",
  "Haptics armed for tonight, @{h}",
  "Smooth sailing tonight, @{h}",
  "Let's run a few rounds, @{h}",
  "Evening tuning deck, @{h}",
  "Full focus tonight, @{h}",
  "Ready for top frag, @{h}",
];

const GREETING_PHRASES_LATE = [
  "Late night grind, @{h}",
  "Midnight precision mode, @{h}",
  "Still chasing that win, @{h}",
  "Night owl session active, @{h}",
  "Quiet room, loud clutch, @{h}",
  "One more match, @{h}",
  "After-hours arena, @{h}",
  "Zero-latency night shift, @{h}",
  "Deep night focus, @{h}",
  "Lights low, sticks steady, @{h}",
];

function getTimeBucketPhrases(hour: number): string[] {
  if (hour >= 5 && hour < 12) return GREETING_PHRASES_MORNING;
  if (hour >= 12 && hour < 17) return GREETING_PHRASES_AFTERNOON;
  if (hour >= 17 && hour < 22) return GREETING_PHRASES_EVENING;
  return GREETING_PHRASES_LATE;
}

function parseHexLuminance(hex: string | undefined | null): number {
  const clean = (hex || "#1E3A8A").replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0.25;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function useWallpaperRegionLuminance(
  _imageSrc: string | null | undefined,
  fallbackAccentHex: string | undefined
): number {
  // Zero-cost deterministic luminance from game accent (avoids re-downloading hero artwork and
  // synchronous canvas ctx.getImageData() GPU-to-CPU pipeline stalls on every game click!)
  return useMemo(() => parseHexLuminance(fallbackAccentHex) * 0.58, [fallbackAccentHex]);
}

interface HorizonRainmeterGreetingProps {
  identity: IdentityVaultProfile | null;
  language: string;
  heroImageSrc?: string | null;
  accentHex?: string;
  onOpenClaimHandle: () => void;
}

export function HorizonRainmeterGreeting({
  identity,
  language,
  heroImageSrc,
  accentHex,
  onOpenClaimHandle,
}: HorizonRainmeterGreetingProps) {
  const [nowDate, setNowDate] = useState(() => new Date());
  const [launchSeed] = useState<number>(() => getLaunchPhraseSeed());

  useEffect(() => {
    const id = window.setInterval(() => setNowDate(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const regionLum = useWallpaperRegionLuminance(heroImageSrc, accentHex);
  const brightBackdrop = regionLum > 0.58;

  const { compactDate, weekdayUpper } = useMemo(() => {
    const locale = language==="PT"?"pt-BR":language==="AR"?"ar-EG":language==="EN"?"en-GB":language.toLowerCase();
    return {
      compactDate: nowDate.toLocaleDateString(locale,{day:"numeric",month:"short",year:"numeric"}).toLocaleUpperCase(locale),
      weekdayUpper: nowDate.toLocaleDateString(locale,{weekday:"long"}).toLocaleUpperCase(locale),
    };
  }, [nowDate, language]);

  const greetingText = useMemo(() => {
    const hour = nowDate.getHours();
    if(language!=="EN"){
      const hello:Record<string,string>={AR:"أهلًا بك",FR:"Bienvenue",ES:"Te damos la bienvenida",DE:"Willkommen",PT:"Boas-vindas",PL:"Witaj",IT:"Ciao",JA:"ようこそ",ZH:"欢迎回来",KO:"환영합니다",TR:"Hoş geldin",RU:"Добро пожаловать"};
      return hello[language]+(identity?.handle?" @"+identity.handle:"");
    }
    const pool = getTimeBucketPhrases(hour);
    const template = pool[launchSeed % pool.length];
    if (!identity?.handle) {
      return template.replace(", @{h}", "").replace("@{h}", "Player");
    }
    return template.replace("{h}", identity.handle);
  }, [identity?.handle, launchSeed, nowDate, language]);

  // Ambient soft contrast: harmonizes effortlessly with busy wallpapers without harsh blazing colors
  const primaryInk = brightBackdrop
    ? "rgba(18, 28, 48, 0.82)"
    : "rgba(235, 243, 255, 0.86)";
  const secondaryInk = brightBackdrop
    ? "rgba(28, 42, 68, 0.68)"
    : "rgba(210, 224, 246, 0.72)";
  const greetingInk = brightBackdrop
    ? "rgba(16, 26, 46, 0.78)"
    : "rgba(226, 236, 252, 0.82)";
  const ambientVeil = brightBackdrop
    ? "radial-gradient(ellipse at 72% 54%, rgba(240, 246, 255, 0.34) 0%, rgba(240, 246, 255, 0.12) 48%, transparent 76%)"
    : "radial-gradient(ellipse at 72% 54%, rgba(5, 10, 22, 0.48) 0%, rgba(5, 10, 22, 0.2) 50%, transparent 78%)";
  const primaryShadow = brightBackdrop
    ? "0 1px 16px rgba(255, 255, 255, 0.62), 0 0 26px rgba(255, 255, 255, 0.35)"
    : "0 4px 22px rgba(4, 8, 20, 0.62), 0 0 18px rgba(180, 210, 255, 0.14)";
  const subtleShadow = brightBackdrop
    ? "0 1px 10px rgba(255, 255, 255, 0.56)"
    : "0 2px 14px rgba(4, 8, 20, 0.58)";

  return (
    <motion.div
      data-testid="ps5-greeting-banner"
      data-contrast-mode={brightBackdrop ? "ambient-dark" : "ambient-light"}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        textAlign: "right",
        gap: 3,
        padding: "10px 4px 6px 26px",
        maxWidth: 480,
        userSelect: "none",
        pointerEvents: "none",
        background: ambientVeil,
        transition: "color 280ms ease",
      }}
    >
      {/* Line 1: 5 DEC 2026 */}
      <div
        data-testid="horizon-full-date"
        style={{
          fontFamily: "var(--font-futuristic)",
          fontSize: 12.5,
          fontWeight: 400,
          letterSpacing: "0.26em",
          textTransform: "uppercase",
          color: secondaryInk,
          textShadow: subtleShadow,
        }}
      >
        {compactDate}
      </div>

      {/* Line 2: SATURDAY (Wide Futuristic Sci-Fi Display) */}
      <div
        data-testid="horizon-weekday-hero"
        style={{
          fontFamily: "var(--font-futuristic)",
          fontSize: "clamp(30px, 3.2vw, 44px)",
          fontWeight: 700,
          letterSpacing: "0.18em",
          marginRight: "-0.18em",
          lineHeight: 1.04,
          textTransform: "uppercase",
          color: primaryInk,
          textShadow: primaryShadow,
        }}
      >
        {weekdayUpper}
      </div>

      {/* Line 3: FULL FOCUS TONIGHT, @VOLTGEIST */}
      <div
        style={{
          marginTop: 2,
          fontFamily: "var(--font-futuristic)",
          fontSize: "clamp(12px, 1.15vw, 15.5px)",
          fontWeight: 500,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          lineHeight: 1.25,
          color: greetingInk,
          textShadow: subtleShadow,
        }}
      >
        {greetingText.includes("@") ? (
          <>
            <span>{greetingText.split("@")[0]}</span>
            <strong style={{ fontWeight: 700, color: primaryInk }}>@{greetingText.split("@")[1]}</strong>
          </>
        ) : (
          <strong style={{ fontWeight: 600 }}>{greetingText}</strong>
        )}
      </div>

      {!identity?.handle && (
        <button
          type="button"
          data-testid="ps5-news-claim-handle-btn"
          onClick={() => {
            playCue("enter");
            onOpenClaimHandle();
          }}
          className="vg-claim"
        >
          {tr(language, "claimHandle")}
        </button>
      )}
    </motion.div>
  );
}

interface ReviewCommentHighlight {
  author: string;
  text: string;
}

interface ParsedReviewData {
  author: string;
  source: string;
  score: string;
  pros: string[];
  cons: string[];
  gallery: string[];
  comments: ReviewCommentHighlight[];
  body: string;
}

function formatSourceButtonLabel(url: string | undefined): string {
  if (!url) return "Open Original";
  const low = url.toLowerCase();
  if (low.includes("reddit.com") || low.includes("redd.it")) return "Open on Reddit";
  if (low.includes("youtube.com") || low.includes("youtu.be")) return "Open on YouTube";
  if (low.includes("github.com")) return "Open on GitHub";
  return "Open Original Post";
}


import reviews from "../../lib/controllerReviews.json";
import versions from "../../lib/releaseHistory.json";
function BrandIcon({name}:{name?:string}) {
  const key=channels.find(c=>name?.startsWith(c))?.toLowerCase();
  return key?<i aria-hidden="true" className={"vg-maker vg-maker-"+key} style={{backgroundImage:"url(/brands/"+key+"-logo.png)"}}/>:null;
}
const sections=["News","Reviews","Community","Release notes"];
const readKey="voltgeist.news.read.v1";
const runtime=(s:number)=>Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
type Story={clip?:string;model?:string;id:string; title:string; by:string; date?:string; body?:string; photo?:string; video?:string; link?:string; review?:ParsedReviewData};
function readIds():string[]{
  try { const v=JSON.parse(localStorage.getItem(readKey)||"[]");return Array.isArray(v)?v:[]; }catch{return []}
}
function storyKey(s:Story){return s.video || s.id+"@"+(s.date||s.title)}
function prettyDate(value?:string){
  return value && Number.isFinite(Date.parse(value)) ? "   ·   "+new Date(value).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}):"";
}
function cover(s:Story,offline:boolean){
  if(s.photo?.startsWith("/controllers/"))return s.photo;
  if(!offline && s.photo && /^(https:\/\/|\/[^/])/i.test(s.photo)) return s.photo;
  if(!offline && s.video)return "https://i.ytimg.com/vi/"+s.video+"/hqdefault.jpg";
  return /gamesir/i.test(s.title+s.by)?"/controllers/gamesir_g7_pro/wallpaper.webp":"/controllers/x20_pro/wallpaper.webp";
}
export const HorizonNewsHub = memo(function HorizonNewsHub({
  newsroom,offline,topCommunityItems,spotlightItem,updateInfo,onOpenCommunity,onOpenUpdateModal,onRefreshNewsroom
}:{newsroom:NewsroomFeedResponse|null; offline:boolean;topCommunityItems?:CommunityItem[];spotlightItem?:CommunityItem|null;
  updateInfo?:UpdateCheckResult|null;language:string;onOpenCommunity:()=>void;onOpenUpdateModal:()=>void;onRefreshNewsroom?:()=>void}) {
  const [open,show]=useState(false),[page,select]=useState(0),[article,read]=useState<Story|null>(null);
  const [seen,setSeen]=useState(readIds);
  const videos=useControllerNews(offline);
  const pages:Story[][]=[[],[],[],[]];
  const [limit,setLimit]=useState(40);
  const release=updateInfo?.available;
  if(release)pages[3].push({id:"available-"+release.version,title:"Voltgeist V"+release.version+" is available",
    by:"Download from GitHub",date:release.published_at,body:release.changelog});
  pages[3].push(...versions);
  const [day,setDay]=useState(()=>Math.floor(Date.now()/86400000));
  useEffect(()=>{const t=setInterval(()=>setDay(Math.floor(Date.now()/86400000)),60000);return ()=>clearInterval(t)},[]);
  for (const item of reviews) {
    const {model,id,video,reddit,author,topic,body,writer,title,seconds,summary}=item;
    const photo="/controllers/"+id+"/front-full.webp";
    if(reddit && body && writer) pages[1].push({id:id+"-post",model,photo,link:reddit,title:topic,
      by:"u/"+writer+"   ·   Reddit",body});
    if(video && seconds>0 && seconds<=600 && summary) pages[1].push({id:id+"-video",model,video,title,
      by:author+"   ·   YouTube   ·   "+runtime(seconds),body:summary});
  }
  pages[0]=videos.map(v=>({id:v.id,model:v.channel,video:v.id,title:v.title,body:v.summary,
    by:v.channel+"   ·   YouTube   ·   "+runtime(v.seconds),date:v.date}));
  for(const n of newsroom?.notes||[])pages[2].push({id:n.id,title:n.title,date:n.createdAt,body:n.body,by:"Workshop"});
  for(const c of newsroom?.challenges||[])pages[2].push({id:c.id,title:c.title,body:c.description,by:"Community challenge"});
  const uploads=[...new Map([spotlightItem,...(topCommunityItems||[])].flatMap(it=>it?.asset_url?[[it.id,it] as const]:[])).values()]
    .sort((a,b)=>a.id.localeCompare(b.id));
  const daily=uploads[day%uploads.length];
  if(daily){
    const feed=[daily,...uploads.filter(x=>x.id!==daily.id).sort((a,b)=>b.created_at.localeCompare(a.created_at))];
    const stories=feed.map((it,i)=>{
      const media=it.media_type?.toLowerCase()||"";
      const video=/video|mp4|webm/.test(media);
      const type=video?"a video":media.includes("gif")?"an animation":"an image";
      const model=it.target_model.replace(/[-_]/g," ").toUpperCase();
      const raw=it.asset_url!;
      const src=raw.startsWith("/api/")?"https://api.voltgeist.app"+raw:raw;
      const by="@"+it.author.replace(/^@/,"")+" shared "+type+" for "+model;
      return {id:"upload-"+it.id,by:i?by:"Daily feature   ·   "+by,title:it.title,date:it.created_at,
        body:it.description,photo:video?undefined:src,clip:video&&src.startsWith("https://")?src:undefined};
    });
    pages[2].unshift(...stories);
  }
  const readSet=new Set(seen);
  const unseen=pages.map(p=>p.some(s=>!readSet.has(storyKey(s))));
  const mark=(stories:Story[])=>{
    const ids=Array.from(new Set([...stories.map(storyKey),...seen])).slice(0,20000);
    setSeen(ids);
    try{localStorage.setItem(readKey,JSON.stringify(ids))}catch{/* session only */}
  };
  const choose=(i:number)=>{
    if(open)document.querySelectorAll<HTMLButtonElement>(".vg-news nav button")[i]?.focus();
    setLimit(40);select(i);read(null);mark(pages[i]);playCue("nav")};
  useEffect(()=>{
    if(open && article) document.querySelector<HTMLButtonElement>(".vg-news header button")?.focus();
    if(open && !article) document.querySelector<HTMLButtonElement>(".vg-news nav [aria-current]")?.focus();
  },[open,article]);
  const [closing,close]=useState<"dismiss"|"community"|"update"|null>(null);
  function finishExit(){
    if(!closing)return;
    show(false);read(null);close(null);
    if(closing==="community")onOpenCommunity();
    if(closing==="update")onOpenUpdateModal();
  }
  useEffect(()=>{
    if(!closing)return;
    const still=matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("a11y-reduced-motion");
    // The actual animation drives dismissal. The fallback also handles disabled CSS.
    const t=setTimeout(finishExit,still?0:800);
    return ()=>clearTimeout(t);
  },[closing]);
  const back=()=>{if(closing)return;if(article)read(null);else close("dismiss");playCue("back")};
  const [brand,filterBrand]=useState("");
  const [model,filterModel]=useState("");
  const stories=pages[page].filter(s=>page===0?!brand||s.model===brand:page===1?!model||s.model===model:true);
  const active=article;
  const link=active?.link || (active?.video?"https://www.youtube.com/watch?v="+active.video:"");
  const jump=()=>close(page===2?"community":"update");
  const dot=<i aria-hidden="true" className="vg-unread"/>;
  function product(s:Story){
    if(s.photo?.startsWith("/controllers/"))return s.photo;
    if (/\bX01\b/i.test(s.title))return "/controllers/x01/finishes/white/front-full.png";
    if (/X20 Pro/i.test(s.title))return "/controllers/x20_pro/front-full.webp";
    return "";
  }
  const imageFor=(s:Story,hero=false)=>s.clip&&!offline?<video src={s.clip+"#t=0.1"} muted playsInline preload="metadata"/>:<img alt="" loading={hero?"eager":"lazy"} src={hero&&s.video&&!s.photo&&!offline?"https://i.ytimg.com/vi/"+s.video+"/maxresdefault.jpg":cover(s,offline)} referrerPolicy="no-referrer"
    onError={e=>{const img=e.currentTarget;const fallback=img.src.endsWith("/maxresdefault.jpg")?cover(s,offline):cover(s,true);if(img.getAttribute("src")!==fallback)img.src=fallback;}}/>;
  return <>
    {createPortal(<button className="vg-news-edge x20-no-drag" type="button" data-testid="news-edge" aria-haspopup="dialog" aria-expanded={open}
      aria-label={unseen.some(Boolean)?"News, unread updates":"News"} title="News  ·  D-pad down"
      onClick={()=>{choose(0);show(true);onRefreshNewsroom?.()}}>
      {unseen.some(Boolean)&&dot}<span>News</span><ChevronRight size={17} strokeWidth={1.5}/>
    </button>,document.body)}
    {open&&<ConsoleSheet label="News" styleName={closing?"vg-news vg-leaving":"vg-news"} back={back} cycle={article?undefined:dir=>choose((page+dir+4)%4)}>
      <div className="vg-paper" onAnimationEnd={e=>{if(e.target===e.currentTarget&&e.animationName==="vg-news-out")finishExit()}}>
        <header>
          {active?<button onClick={back}><ChevronLeft size={20}/>{sections[page]}</button>:
          <nav aria-label="News sections">{sections.map((s,i)=><button type="button" key={s} aria-current={page===i?"page":undefined}
            onClick={()=>choose(i)}>{s}{unseen[i]&&dot}</button>)}</nav>}
          <button aria-label="Close news" onClick={()=>close("dismiss")}><X size={22}/></button>
        </header>
        {!active&&page<2&&<div className="vg-sources">
          {page===0?<><button aria-pressed={!brand} onClick={()=>{setLimit(40);filterBrand("")}}>All</button>
            {channels.map(c=><button key={c} aria-pressed={brand===c} onClick={()=>{setLimit(40);filterBrand(c)}}><BrandIcon name={c}/>{c}</button>)}
</>:
            <select aria-label="Review controller" value={model} onChange={e=>filterModel(e.target.value)}>
              <option value="">All controllers</option>
              {Array.from(new Set(pages[1].map(s=>s.model).filter(Boolean))).sort().map(x=><option value={x} key={x}>{x}</option>)}
            </select>}
        </div>}
        {active?<article key={active.id}>
          {active.clip&&!offline?<video src={active.clip} controls playsInline/>:page===3?null:active.video&&!offline?<iframe src={"https://www.youtube-nocookie.com/embed/"+active.video+"?rel=0"}
            title={active.title} allow="encrypted-media; picture-in-picture" allowFullScreen/>:imageFor(active)}
          <small><BrandIcon name={active.model}/>{active.by}{prettyDate(active.date)}</small>
          <h1>{active.title}</h1>
          {link.startsWith("https://")&&!offline&&<button className="vg-source" onClick={()=>void backend.openExternalUrl(link)}>{formatSourceButtonLabel(link)} <ArrowUpRight size={17}/></button>}
          <p>{active.body}</p>
          {active.review&&<>
            {active.review.score&&<h3>{active.review.score}</h3>}
            {[active.review.pros,active.review.cons].map((list,i)=>list.length>0&&<section key={i}><h3>{i?"Limitations":"Highlights"}</h3>
              {list.map((v,n)=><p key={n}>{String(v)}</p>)}</section>)}
            {!offline&&active.review.gallery.slice(active.video?0:1).map(url=><img key={url} alt="" src={url} loading="lazy"/>)}
            {active.review.comments.map((c,i)=><blockquote key={i}>{String(c.text)}<br/>{String(c.author)}</blockquote>)}
          </>}
          {(page===2||page===3)&&<button className="vg-source" onClick={jump}>{page===2?"Open Community":release?"Review and install":"Check for updates"}<ChevronRight size={18}/></button>}
        </article>:<div key={page+"-"+brand+"-"+model} className={"vg-stories vg-stories-"+page}>
          {page===3?stories.map(s=><button className="vg-version" key={s.id} onClick={()=>{if(s.id.startsWith("available-"))jump();else read(s)}}>
            <span><small><BrandIcon name={s.model}/>{s.by}{prettyDate(s.date)}</small><strong>{s.title}</strong><span>{s.body?.split("\n").filter(Boolean).slice(0,2).join(" ")}</span></span><ChevronRight size={20}/>
          </button>):stories.slice(0,limit).map((s,i)=><button className={i?"vg-row":page!==2&&product(s)?"vg-lead vg-product":"vg-lead"} key={s.id} onClick={()=>{mark([s]);read(s);playCue("enter")}}>
            {!i&&page!==2&&product(s)?<img src={product(s)} alt=""/>:imageFor(s,i===0)}
            <span><small><BrandIcon name={s.model}/>{s.by}{prettyDate(s.date)}</small><strong>{s.title}</strong>
              {!i&&<em>{s.video&&!offline?<><Play fill="currentColor" size={14}/>Watch video</>:<>Read more <ChevronRight size={16}/></>}</em>}
            </span>
            {i>0&&(s.video?<Play size={18}/>:<ChevronRight size={20}/>)}
          </button>)}
          {page!==3&&stories.length>limit&&<button className="vg-more" onClick={()=>setLimit(n=>n+40)}>Show more</button>}
          {!stories.length&&<div className="vg-empty">{offline?"Offline. Reconnect for the latest stories.":"No updates here yet."}</div>}
        </div>}
        {!active&&<footer>{offline?"Offline":sections[page]+"   /   "+stories.length}
          {unseen.some(Boolean)&&<button onClick={()=>mark(pages.flat())}>Mark all as read</button>}
          {page===3&&<button onClick={jump}>{release?"Review update":"Check for updates"} <ChevronRight size={16}/></button>}
          {page===2&&<button onClick={jump}>Open Community <ChevronRight size={16}/></button>}
        </footer>}
      </div>
    </ConsoleSheet>}
  </>;
});
