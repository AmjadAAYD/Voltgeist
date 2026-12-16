const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"../..");
const app=require("esbuild").buildSync({stdin:{resolveDir:root,loader:"tsx",contents:`
import {createRoot} from "react-dom/client";
import {GameWallpaperModal} from "./src/components/GameWallpaperModal";
import {ProfilePicture,MemberPortrait} from "./src/components/ProfilePicture";
import * as art from "./src/lib/gameCovers";
import {backend} from "./src/bridge";
const game={id:"vgtest",title:"Forza Horizon 5",genre:"Racing",steam_appid:"1551360"};
const user={uid:"abc",handle:"editor"};
backend.searchGameDatabases=async q=>[{title:"Rocket League"}]
backend.resolveGameArtPool=async()=>null
backend.submitWallpaper=async(title,base64)=>{ window.submitted={title,base64};return "Submitted to review" }
backend.communityUpdatePicture=async(uid,bytes)=>{window.sent={uid,bytes};return user}
window.art=art;window.game=game
art.setOfflineArtworkMode(false)
createRoot(document.getElementById("root")).render(location.hash==="#avatar"?<><ProfilePicture user={user} updated={()=>{}}/><MemberPortrait uid="abc"/><MemberPortrait uid="other"/></>:<GameWallpaperModal open={true} game={game} onClose={()=>{}} onToast={()=>{}}/>);
`},absWorkingDir:root,bundle:true,write:false,outfile:"app.js",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},loader:{".css":"empty"},format:"iife"}).outputFiles[0].text;
(async()=>{
 const b=await chromium.launch(),err=[];
 try{
 const p=await b.newPage({viewport:{width:1366,height:768}});
 p.setDefaultTimeout(8000);
 p.on("pageerror",e=>{console.log(e.message);err.push(e.message)});
 await p.route("**/*",async r=>{
  let u=new URL(r.request().url());
  if(u.hostname==="api.voltgeist.app"&&u.pathname.endsWith("/catalog"))return r.fulfill({json:{items:[{id:"approved",gameTags:["Forza Horizon 5"],author:"jane"},{id:"different",gameTags:["Other"]}]},headers:{"access-control-allow-origin":"*"}});
  if(u.hostname!=="localhost")return r.abort();
  if(u.pathname==="/")return r.fulfill({contentType:"text/html",body:'<div id="root"></div>'});
  let f=path.join(root,"public",u.pathname);return fs.existsSync(f)?r.fulfill({path:f}):r.abort();
 });
 const start=async hash=>{await p.goto("http://localhost:1438/"+hash);await p.addScriptTag({content:app})}
 await start("#avatar");
 await p.getByLabel("Edit profile picture").click();
 await p.locator(".vgPictureDialog input").setInputFiles("src-tauri/icons/128x128.png")
 await p.locator(".vgMemberPortrait img").waitFor()
 await p.locator(".vgPictureDialog").waitFor({state:"detached"})
 assert.equal(await p.locator(".vgMemberPortrait svg").count(),1)
 assert.deepEqual(await p.evaluate(()=>[window.sent.uid,document.querySelector(".vgMemberPortrait img").naturalWidth,window.sent.bytes.slice(0,4)]),["abc",64,[137,80,78,71]])
 await p.reload();await p.addScriptTag({content:app})
 assert.equal(await p.locator(".vgMemberPortrait img").count(),1)
 console.log("PASS instant 64px avatar, automatic sync call, public portrait, fallback, reload")
 await p.goto("about:blank");await start("")
 await p.getByText("More options",{exact:true}).click()
 await p.getByText("Submit a wallpaper for review").click()
 await p.locator("#vg-game-search").fill("Rocket")
 await p.locator(".gameMatches button").getByText("Rocket League",{exact:true}).first().count()
 await p.locator(".gameMatches button").first().click()
 const upload=p.locator(".artChoose input")
 await upload.setInputFiles("src-tauri/icons/128x128.png")
 await p.locator(".artSubmit [role=status]").getByText(/landscape/).count()
 await p.waitForFunction(()=>document.querySelector(".artSubmit [role=status]").textContent.includes("landscape"))
 assert(await p.locator(".artSend").isDisabled())
 await upload.setInputFiles("public/game-icons/valorant-arrival.jpg")
 await p.locator(".artSubmit img").waitFor()
 await p.locator(".artSend").click()
 await p.getByText("Submitted to review").waitFor()
 assert(await p.evaluate(()=>submitted.title==="Rocket League"&&submitted.base64.startsWith("UklGR")&&atob(submitted.base64).length<=1572864))
 await p.evaluate(()=>art.refreshWorkshopArt(game.title,true))
 assert.deepEqual(await p.evaluate(()=>art.getGameWallpaperPool(game).filter(i=>i.source_kind==="workshop").map(i=>i.label)),["Workshop · @jane"])
 assert.deepEqual(err,[])
 console.log("PASS search, selection, invalid image refused, JPEG scaled for submission, matching approved gallery only")
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
