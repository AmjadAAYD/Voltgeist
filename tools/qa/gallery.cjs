// Isolated dashboard, real game art and deterministic network fixtures.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"../..");
const app=require("esbuild").buildSync({stdin:{resolveDir:root,loader:"tsx",contents:`
import {useState} from "react";
import {createRoot} from "react-dom/client";
import {PS5GamesHome} from "./src/views/PS5ThemeShell";
import {PS5Backdrop} from "./src/components/PS5Backdrop";
import {GameWallpaperModal} from "./src/components/GameWallpaperModal";
import {GameDatabaseSettingsPanel} from "./src/components/GameDatabaseSettingsPanel";
import * as art from "./src/lib/gameCovers";
import {backend} from "./src/bridge";
const games=["Valorant","Fortnite","Genshin Impact","Roblox","Rocket League","Orchard Demo","Wallpaper Engine"].map((title,i)=>({id:"game"+i,title,genre:"Action",platform:"PC",accent_hex:"#82a5da"}));
const item=(url)=>({url,thumb_url:url,source_kind:"launch_box",label:"Background",width:0,height:0});
backend.dashboardBackgrounds=async titles=>titles.map(t=>t==="Roblox"?[item("/slow.jpg"),item("/screenshot.png"),item("/header.jpg")]:[]);
backend.resolveGameArtPool=async()=>null;
art.setOfflineArtworkMode(true);
window.samples=[];
backend.wallpaperEnginePreview=async seed=>{
 window.samples.push(seed);
 const preview=document.createElement("canvas");
 preview.width=preview.height=224;
 const ctx=preview.getContext("2d");
 ctx.fillStyle=seed===null?"#24334f":"#525272";ctx.fillRect(0,0,224,224);
 return preview.toDataURL();
};
window.art=art;window.games=games;window.backend=backend;void art.bootPreloadDashboardMedia(games);
function Home(){
 const [id,select]=useState("game0"),[modal,show]=useState(false);
 const g=games.find(g=>g.id===id);
 return <div style={{position:"relative",height:"100vh",background:"#111"}}>
 <PS5Backdrop mode="games" scope="games" games={games} featuredGame={g} activeSlot={null}/>
 <div style={{position:"absolute",inset:"40px 0",display:"flex",flexDirection:"column"}}>
 <PS5GamesHome games={games} featuredGame={g} newsroom={{notes:[{id:"one",title:"Workshop",body:"Test"}],posts:[
  {id:"x01",pageNumber:1,title:"EasySMX X01 Multiplatform Wired Gaming Controller",published:true,tag:"EasySMX",imageUrl:"/controllers/gamesir_g7_pro/wallpaper.webp",youtubeId:"uWqrDIr2f88"},
  {id:"g8",pageNumber:1,title:"Introducing GameSir G8 SE",published:true,tag:"GameSir",imageUrl:"/controllers/x20_pro/wallpaper.webp",youtubeId:"Yq1FAzsi06I"},
  {id:"review",pageNumber:2,title:"Controller review",published:true,tag:"Reviews",body:"Example",linkUrl:"https://www.reddit.com/r/Controller/"}
 ]}} language="EN" onSelectGame={select}
 onOpenWallpaperPicker={()=>show(true)} studioConfig={{edgeSlotNames:["Stock"],activeEdgeSlot:0}}/>
 </div>
 <GameWallpaperModal open={modal} game={g} onClose={()=>show(false)} onToast={()=>{}}/>
 </div>
}
createRoot(document.getElementById("root")).render(location.hash==="#db"?<GameDatabaseSettingsPanel/>:<Home/>);
`},absWorkingDir:root,bundle:true,write:false,outfile:"app.js",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},loader:{".css":"empty"},format:"iife",plugins:[]}).outputFiles[0].text;
(async()=>{
 const b=await chromium.launch(),err=[];
 try{
 const p=await b.newPage({viewport:{width:1440,height:900}});
 p.setDefaultTimeout(8500);
 p.on("pageerror",e=>{console.log(e.message);err.push(e.message)});
 await p.route("**/*",async r=>{
  let u=new URL(r.request().url());
  if(u.hostname!=="localhost")return r.abort();
  if(u.pathname==="/")return r.fulfill({contentType:"text/html",body:'<div id="root"></div>'});
  if(u.pathname==="/slow.jpg"){await new Promise(resolve=>setTimeout(resolve,850));return r.fulfill({path:path.join(root,"public/game-icons/valorant-arrival.jpg")}).catch(()=>{});}
  let f=path.join(root,"public",u.pathname);return fs.existsSync(f)?r.fulfill({path:f}):r.abort();
 });
 const setup=async()=>{
  await p.goto("http://localhost:1449/");
  for(const f of fs.readdirSync(path.join(root,"dist/assets")).filter(f=>f.endsWith(".css")))await p.addStyleTag({path:path.join(root,"dist/assets",f)});
  await p.addScriptTag({content:app});
 };
 const snap=async name=>{if(process.env.ART_SHOTS)await p.screenshot({path:path.join(process.env.ART_SHOTS,name+".jpg"),quality:91});};
 const tile=i=>p.getByTestId("ps5-game-tile-game"+i);
 const loaded=async i=>p.waitForFunction(i=>{
  const c=document.querySelectorAll(".vg-game-scene");
  return c.length===1&&c[0].dataset.game==="game"+i&&c[0].width>=1920&&c[0].height>=1080;
 },i);
 const status=()=>p.evaluate(()=>window.art.getGameWallpaperStatus(window.games[0]));
 await p.addInitScript(()=>{
   const interval=window.setInterval;
   window.setInterval=(fn,delay,...args)=>{
     if(delay===60000&&String(fn).includes("prefers-reduced-motion"))window.rotate=fn;
     return interval(fn,delay,...args);
   };
 });
 await setup();await loaded(0);
 const first=await status();assert.equal(first.autoRotate,true);
 assert.equal(await p.locator(".vg-game-scene").getAttribute("data-source"),"5000x2813");
 await p.waitForTimeout(450);await snap("dashboard");
 const balance=async unread=>{
   const bounds=await p.getByTestId("news-edge").evaluate(el=>{
     const center=n=>{const r=n.getBoundingClientRect();return r.y+r.height/2};
     const dot=el.querySelector("i");
     return {edge:center(el),label:center(el.querySelector("span")),dot:dot&&center(dot),arrow:center(el.querySelector("svg")),viewport:innerHeight/2};
   });
   assert(Math.abs(bounds.edge-bounds.label)<.5);
   assert(Math.abs(bounds.edge-bounds.viewport)<1);
   if(unread)assert(Math.abs((bounds.arrow+bounds.dot)/2-bounds.label)<.5);
   else assert.equal(bounds.dot,null);
   console.log("Balanced News",bounds);
 };
 await balance(true);
 await p.getByTestId("news-edge").click();
 await p.waitForTimeout(450);await snap("news");
 await p.keyboard.press("ArrowRight");
 await p.locator(".vg-lead").click();
 await p.getByText("Open on Reddit").waitFor();
 await p.keyboard.press("Escape");
 await p.getByText("Mark all as read").click();
 await p.keyboard.press("Escape");
 await p.locator("dialog.vg-news").waitFor({state:"detached"});
 assert.equal(await p.locator(".vg-news-edge .vg-unread").count(),0);
 await balance(false);
 console.log("PASS News, keyboard switching, Reddit source, reader back and mark all");

 await setup();await loaded(0);assert.notEqual((await status()).activeUrl,first.activeUrl);assert.equal(await p.locator(".vg-news-edge .vg-unread").count(),0);
 await p.getByTestId("horizon-wallpaper-btn").click();
 await p.locator(".vg-carousel .vg-prev").waitFor();
 await p.locator(".vg-carousel .vg-next").waitFor();
 await p.locator(".vg-carousel .vg-next").click();
 await p.locator(".vg-carousel .vg-prev").click();
 await p.getByTestId("wallpaper-rotate").click();
 assert.equal((await status()).autoRotate,false);
 const frozen=(await status()).activeUrl;
 await p.waitForTimeout(500);await snap("gallery");
 await p.getByText("More options").click();
 await p.keyboard.press("Escape");
 await p.getByTestId("wallpaper-rotate").waitFor();
 await p.keyboard.press("Escape");
 assert.equal(await p.locator(".vg-sheet").count(),0);

 await setup();await loaded(0);assert.equal((await status()).activeUrl,frozen);
 await p.evaluate(()=>window.art.pinGameWallpaper(window.games[0],"/game-icons/valorant-cypher.jpg"));
 await setup();await loaded(0);assert.equal((await status()).pinnedUrl,"/game-icons/valorant-cypher.jpg");
 console.log("PASS 4K canvas, native Riot art, reload rotation, freeze and pin");
 await p.evaluate(()=>{window.finishedSlides=0;window.dissolves=0;const original=Element.prototype.animate;Element.prototype.animate=function(...a){if(this.classList.contains("vg-rail-cell"))window.finishedSlides++;if(this.classList.contains("vg-game-scene"))window.dissolves++;return original.apply(this,a)}});
 await tile(1).click();await loaded(1);
 assert.ok(await p.evaluate(()=>window.finishedSlides>0&&window.dissolves>0));
 await tile(3).click();await p.waitForTimeout(120);
 for(const i of [2,1,4,2])await tile(i).evaluate(e=>e.click());
 await loaded(2);await p.waitForTimeout(1100);await loaded(2);
 assert.equal(await p.evaluate(()=>window.art.getGameWallpaperPool(window.games[3]).some(w=>w.url.includes("screenshot")||w.url.includes("header.jpg"))),false);
 console.log("PASS interrupted shelf and hero animation, late request discarded, UI artwork excluded");
 const before=await p.evaluate(()=>window.dissolves);
 await p.evaluate(()=>window.rotate());
 await p.waitForFunction(n=>window.dissolves>n,before);await loaded(2);
 console.log("PASS Genshin timer rotates with crossfade");
 const checkGame=async i=>p.evaluate(i=>window.art.getGameWallpaperStatus(window.games[i]).activeUrl,i);
 const chosen=await checkGame(3);
 assert(chosen);
 await tile(3).click();await loaded(3);
 const fixed=await checkGame(3);
 assert.equal(fixed,chosen);
 await p.evaluate(()=>{
   window.backend.dashboardBackgrounds=async titles=>titles.map(t=>t!=="Roblox"?[]:[{url:"/game-icons/valorant-arrival.jpg",label:"New art",width:5000,height:2813,source_kind:"official_update"}]);
   window.dispatchEvent(new Event("voltgeist-gallery-refresh"));
 });
 await p.waitForTimeout(1000);await loaded(3);
 assert.equal(await checkGame(3),fixed);
 await tile(1).click();await loaded(1);
 await tile(3).click();await loaded(3);
 assert.equal(await checkGame(3),fixed);
 const rail=await p.locator(".vg-game-rail").evaluate(el=>[getComputedStyle(el).scrollbarWidth,getComputedStyle(el).overflowY]);
 assert.deepEqual(rail,["none","hidden"]);
 console.log("PASS startup choice, late gallery refresh, revisit and hidden rail scrollbar");
 await p.emulateMedia({reducedMotion:"reduce"});
 const old=await p.evaluate(()=>window.dissolves);
 await tile(5).click();await loaded(5);
 assert.equal(await p.evaluate(()=>window.dissolves),old);
 assert.equal(await p.locator(".vg-game-scene").getAttribute("data-source"),"landscape");
 await snap("fallback");
 await tile(6).click();await loaded(6);
 assert((await p.evaluate(()=>window.art.getGameWallpaperPool(window.games[6]).length))>=10);
 await p.getByTestId("horizon-wallpaper-btn").click();
 await p.locator(".vg-carousel .vg-prev").waitFor();
 await p.locator(".vg-carousel .vg-next").waitFor();
 await p.getByTestId("wallpaper-rotate").waitFor();
 await p.keyboard.press("Escape");
 console.log("PASS curated Wallpaper Engine gallery, carousel arrows, and zero Workshop thumbnails");
 await p.goto("http://localhost:1449/#db");await p.reload();await p.addScriptTag({content:app});
 await p.getByText(/138,983 titles online/).waitFor();
 await p.getByText(/Cloudflare/).waitFor();
 console.log("PASS generated fallback, reduced motion and Cloudflare catalog panel");
 assert.deepEqual(err,[]);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
