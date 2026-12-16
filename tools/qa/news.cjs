// Production bundle with synthetic network and navigator.gamepads for offline regression checks.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
const path=require("node:path"),root=path.resolve(__dirname,"../..");
const parser=require("esbuild").buildSync({
 stdin:{resolveDir:root,loader:"tsx",contents:'import {parseVideos} from "./src/lib/controllerNews";window.videos=parseVideos;'},
 bundle:true,write:false,format:"iife",define:{"process.env.NODE_ENV":'"production"'},loader:{".css":"empty"}
}).outputFiles[0].text;
(async()=>{
 const b=await chromium.launch(),errors=[];
 try{
 const p=await b.newPage();
 p.on("pageerror",e=>errors.push(String(e)));
 p.setDefaultTimeout(12000);
 await p.route("**/*",r=>{
   const u=new URL(r.request().url());
   if(["members","requests","leaderboard"].some(k=>u.pathname==="/cf-workshop/api/community/"+k))return r.fulfill({json:{success:true}});
    if(u.pathname==="/cf-workshop/api/community/catalog")return r.fulfill({json:{success:true,items:[
     {id:"demo",creator:{handle:"Luna"},title:"Moonlight",assetUrl:"https://api.voltgeist.app/api/demo.gif",mediaType:"gif",modelId:"x20-pro",category:"screen"}
   ]}});
   if(u.pathname==="/cf-workshop/api/community/news")return r.fulfill({json:{success:true,posts:[]}});
   if(u.hostname!=="localhost"||u.pathname.startsWith("/cf-workshop"))return r.abort();
   return r.fulfill({path:path.join(root,"dist",u.pathname==="/"?"/index.html":u.pathname)}).catch(()=>r.abort());
 });
 await p.addInitScript({content:parser});
 await p.addInitScript(()=>{
   const buttons=Array.from({length:17},()=>({pressed:false,value:0}));
   window.pad=buttons;
   Object.defineProperty(navigator,"getGamepads",{value:()=>[{connected:true,buttons,index:0,id:"QA",axes:[0,0,0,0],mapping:"standard"}]});
   localStorage.setItem("voltgeist_intro_at_launch","0");
   localStorage.setItem("voltgeist.welcome.complete","1");
   localStorage.setItem("voltgeist_handle_prompt_never_v1","1");
 });
 await p.goto("http://localhost:1438/");
 const btn=p.getByTestId("news-edge");
 await btn.waitFor();
 await p.waitForTimeout(700);
 const sample=await p.evaluate(()=>{
   const entry=(id,title)=>"<entry><yt:channelId>UCNDccbcXX0SqzXNLShdBK2g</yt:channelId><title>"+title+"</title><published>2026-12-01T00:00:00Z</published><yt:videoId>"+id+"</yt:videoId></entry>";
   const xml='<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015">'+entry("a1234567890","GameSir G7 &amp; X01")+
     entry("b1234567890","GameSir G7 &amp; X01")+entry("c1234567890","Racing stream")+entry("short","Controller")+"</feed>";
   const many=xml.replace("</feed>",[3,4,5,6,7].map(n=>entry(n+"1234567890","Test")).join("")+"</feed>");
   return [window.videos(xml,"GameSir"),window.videos("<entry>","EasySMX"),window.videos(xml,"8BitDo"),window.videos(many,"GameSir")];
 });
 assert.equal(sample[0].length,2);
 assert.equal(sample[0][0].title,"GameSir G7 & X01");
 assert.equal(sample[1].length,0);
 assert.equal(sample[2].length,0);
 assert.equal(sample[3].length,7);
 const brand=await p.getByTestId("horizon-brand-logo").evaluate(el=>{
   const s=getComputedStyle(el);return [s.backgroundColor,s.boxShadow,s.borderTopWidth,el.querySelector("img").getAttribute("src")];
 });
 assert.deepEqual(brand,["rgba(0, 0, 0, 0)","none","0px","/brand/voltgeist-mark.png"]);
 for(const [width,height] of [[1920,1080],[1280,720],[1060,680],[1440,900]]){
   await p.setViewportSize({width,height});
   const [label,dot,arrow]=await btn.evaluate(el=>{
     const mid=s=>{const r=el.querySelector(s).getBoundingClientRect();return r.top+r.height/2};
     return [mid("span"),mid("i"),mid("svg")];
   });
   assert(Math.abs(label-height/2)<.5 && Math.abs((dot+arrow)/2-label)<.5);
 }
 console.log("PASS channel parsing, filtering, logo and centered News at four sizes");
 const press=async i=>{
   await p.evaluate(n=>{window.pad[n].pressed=true},i);
   await p.waitForTimeout(150);await p.evaluate(n=>{window.pad[n].pressed=false},i);await p.waitForTimeout(150);
 };
 await press(13);
 await p.locator("dialog.vg-news").waitFor();
 assert.equal(await p.locator(".vg-stories button").count(),15);
 assert.equal(await p.locator(".vg-stories .vg-maker").count(),15);
 assert.equal(await p.locator(".vg-sources .vg-maker").count(),3);
 assert.equal(await p.locator(".vg-paper").evaluate(el=>getComputedStyle(el).animationName),"vg-news-in");
 for(const name of ["GameSir","EasySMX","8BitDo"]){
   await p.locator(".vg-sources").getByText(name,{exact:true}).click();
   assert.equal(await p.locator(".vg-stories button").count(),5);
 }
 await press(15);
 assert.equal(await p.locator(".vg-news nav [aria-current]").innerText(),"Reviews");
 const reviewList=require("../../src/lib/controllerReviews.json");
 const menu=p.getByLabel("Review controller");
 assert.equal(await menu.locator("option").count(),reviewList.length+1);
 assert.equal(await p.getByText(/search youtube/i).count(),0);
 for(const model of reviewList){
   await menu.selectOption(model.model);
   const expected=(model.reddit&&model.body&&model.writer?1:0)+(model.video&&model.seconds>0&&model.seconds<=600&&model.summary?1:0);
   assert.equal(await p.locator(".vg-stories button").count(),expected);
   if(model.video){
     assert.match(model.video,/^[A-Za-z0-9_-]{11}$/);
     assert(model.seconds>0&&model.seconds<=600);
     assert(model.summary.trim().length>20);
     assert(model.reddit.startsWith("https://www.reddit.com/r/")&&model.reddit.includes("/comments/"));
   }
 }
 await p.locator(".vg-news nav").getByText("Community").click();
 await p.getByText(/Daily feature.*@Luna shared an animation for X20 PRO/).waitFor();
 await p.locator(".vg-news nav").getByText("Release notes").click();
 assert((await p.locator(".vg-version").count())>=30);
 assert.match(await p.locator(".vg-version").first().innerText(),/V0\.029/);
 await p.waitForTimeout(400);
 await p.evaluate(()=>{
   window.motion=[];
   const node=document.querySelector(".vg-paper");
   function sample(){
     if(!node.isConnected)return;
     const s=getComputedStyle(node);
     if(s.animationName==="vg-news-out")window.motion.push([s.opacity,s.transform]);
     requestAnimationFrame(sample);
   }
   sample();
 });
 await press(1);await p.locator("dialog.vg-news").waitFor({state:"detached"});
 const frames=await p.evaluate(()=>window.motion);
 console.log("News exit",frames.slice(0,5));
 assert(frames.some(([o,t])=>+o>0&&+o<1&&t!=="none"));
 await p.getByTestId("horizon-support-trigger").click();
 await p.getByTestId("horizon-support-modal").waitFor();
 await p.keyboard.press("Escape");
 assert.equal(await p.locator(".vg-sheet").count(),0);
 await p.goto("http://localhost:1438/?mockUpdate=1");
 await p.getByTestId("update-alert-pill").click();
 const prompt=p.getByTestId("update-flow-modal");
 assert.match(await prompt.innerText(),/0.030/);
 assert.match(await prompt.innerText(),/Wayland/);
 await p.getByTestId("confirm-update").click();
 await prompt.getByText(/Installed. Restarting/).waitFor();
 console.log("PASS update offer, release details and simulated download/restart");
 const fresh=await b.newPage();
 await fresh.route("**/*",r=>{
   const u=new URL(r.request().url());
   if(u.hostname!=="localhost"||u.pathname.startsWith("/cf-workshop"))return r.abort();
   return r.fulfill({path:path.join(root,"dist",u.pathname==="/"?"/index.html":u.pathname)}).catch(()=>r.abort());
 });
 await fresh.addInitScript(()=>localStorage.setItem("voltgeist_intro_at_launch","0"));
 await fresh.goto("http://localhost:1438/");
 await fresh.locator(".vg-welcome").waitFor();
 await fresh.waitForFunction(()=>localStorage.getItem("voltgeist.welcome.complete")==="1");
 await fresh.reload();await fresh.getByTestId("news-edge").waitFor();
 await fresh.waitForTimeout(900);
 assert.equal(await fresh.locator(".vg-welcome").count(),0);
 await fresh.evaluate(()=>window.dispatchEvent(new Event("voltgeist:welcome")));
 await fresh.locator(".vg-welcome").waitFor();
 console.log("PASS first welcome, interrupted close, relaunch and manual replay");
 assert.deepEqual(errors,[]);
 console.log("PASS D-pad down, next section, B, Support and Escape");
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
