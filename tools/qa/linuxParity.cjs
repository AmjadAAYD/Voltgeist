// Run after npm run build. All device inputs are local fixtures.
const {chromium}=require("playwright"),{buildSync}=require("esbuild");
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const root=path.resolve(__dirname,"../..");
const script=buildSync({stdin:{resolveDir:root,loader:"tsx",contents:`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Controller3DMini } from "./src/components/Controller3DMini";
import { StudioShell } from "./src/views/StudioShell";
import { PS5PcModeView } from "./src/views/ps5/PS5SystemViews";
import { backend } from "./src/bridge";
import {loadGameSirStudioConfig} from "./src/lib/gamesirStorage";
backend.linuxInputStatus=async()=>({deck:true,gamescope:true,wayland:true,
 device:{session:1,label:"8BitDo Fixture",bus:5,vendor:0x2dc8,product:0x6007,model:"eightbitdo_ultimate_bt",eligible:true,
 rumble:true,isolated:false,forwarding:false,triggers:true,paired_axes:true}});
const root=createRoot(document.querySelector("#root"));
const noop=()=>{};
function Page({slot,tab}){
 const [cfg,update]=useState(()=>loadGameSirStudioConfig(slot.model_id));
 if(tab==="ps5")return <PS5PcModeView slot={slot} config={cfg} onChange={update}/>;
 return <StudioShell slot={slot} activeTab={tab} games={[]} presets={[]} studioConfig={cfg}
 clock="12:00" onSelectTab={noop} onUpdateConfig={update} onApplyConfig={noop} />;
}
window.openPage=async (model,tab)=>{
 const slot=(await backend.addControllerToSlot(1,model,null,"usb_wired")).slots[0];
 root.render(<Page key={model+tab} slot={slot} tab={tab}/>);
};
window.draw=async active=>{
 const models=["x01","eightbitdo_ultimate_bt","eightbitdo_ultimate_24g"];
 const pads=await Promise.all(models.map(async m=>(await backend.addControllerToSlot(1,m,null,"usb_wired")).slots[0]));
 root.render(<div style={{display:"flex",padding:24,gap:22,background:"#13161c"}}>{pads.map(slot=>
   <div key={slot.model_id} style={{width:330,height:270,textAlign:"center",color:"white"}}>{slot.display_name}
   <div style={{height:243}}><Controller3DMini modelId={slot.model_id} input={{lx:active ? .86:0,ly:0,rx:0,ry:active ? .75:0,
    lt:active ? .65:0,rt:active ? .44:0,pressedButtons:active?["A","RB","D-pad Up","M3"]:[]}}
    imagePath={slot.image_path} compact tilt3d={false}/></div></div>)}</div>);
};
`},bundle:true,loader:{".css":"empty"},write:false,jsx:"automatic",format:"iife",define:{"process.env.NODE_ENV":'"production"'}}).outputFiles[0].text;
(async()=>{
 const browser=await chromium.launch(),errors=[];
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:"reduce"});
 p.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
 p.setDefaultTimeout(5500);
 await p.route("**/*",r=>{
 const url=new URL(r.request().url());
 if(url.hostname!=="localhost")return r.abort();
 if(url.pathname==="/")return r.fulfill({contentType:"text/html",body:'<div id="root"></div>'});
 const file=path.join(root,"public",url.pathname);return fs.existsSync(file)?r.fulfill({path:file}):r.abort();
 });
 const show=async(model,tab,id)=>{
 await p.evaluate(([m,t])=>window.openPage(m,t),[model,tab]);
 if(tab==="ps5")await p.getByText("Drivers & shared profiles").click();
 await p.getByTestId(id).first().waitFor();
 console.log("PASS",model,tab,id);
 };
 const shots=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"voltgeist35-"));
 console.log(shots);
 for(const platform of ["Linux x86_64","Win32"]){
 await p.goto("http://localhost:1438/");
 await p.evaluate(v=>Object.defineProperty(navigator,"platform",{value:v}),platform);
 for(const f of fs.readdirSync(path.join(root,"dist/assets")).filter(f=>f.endsWith(".css")))
   await p.addStyleTag({path:path.join(root,"dist/assets",f)});
 await p.addScriptTag({content:script});
 const linux=platform.startsWith("Linux");
 await show("x01","buttons",linux?"x01-linux":"x01-input");
 await p.getByTestId("physical-hotspot-B").click();
 assert.equal(await p.getByTestId("physical-hotspot-B").getAttribute("aria-pressed"),"true");
 assert.equal(await p.locator('[data-testid="x01-photo-map"] svg').count(),0);
 await show("gamesir_g7_pro_8k","curves","apex-controller-tools");
 const slider=p.locator("#g7-depth");
 await slider.focus();await slider.press("End");assert.equal(await slider.inputValue(),"12");
 await show("eightbitdo_ultimate_2_wireless","dashboard","eight-studio");
 for(const tab of ["pcmode","ps5"]){
   await show("eightbitdo_ultimate_bt",tab,"input-check");
   const text=await p.locator("body").innerText();
   assert.equal(/Set up uinput/.test(text),linux);
   assert.equal(/Repair Bluetooth \/ HidHide/.test(text),!linux);
   assert.equal(await p.getByTestId("pcmode-linux-guide").count(),Number(linux));
   if(linux){
      await p.setViewportSize({width:1280,height:800});
      await p.getByText(/Device ID matches.*6007/).waitFor();
      await p.getByText(/Steam Deck.*Gamescope.*Wayland/).first().waitFor();
      for(const name of ["Prevent double input","Forward game rumble"]){
        const toggle=p.getByRole("switch",{name});
        assert.equal(await toggle.getAttribute("aria-checked"),"true");
        await toggle.click();assert.equal(await toggle.getAttribute("aria-checked"),"false");await toggle.click();
      }
      const report=p.waitForEvent("download");
      await p.getByText("Save input report").click();
      const saved=JSON.parse(fs.readFileSync(await (await report).path()));
      assert.equal(saved.device.id,"2DC8:6007");
      assert.equal(saved.profile,"eightbitdo_ultimate_bt");
      assert.equal(saved.rumble,"Untested");
      await p.getByTestId("pcmode-linux-guide").scrollIntoViewIfNeeded();
   }
   if(linux && tab==="ps5")await p.screenshot({path:path.join(shots,"linux.jpg")});
 }
 }
 const frames=[];
 for(const on of [false,true,false]){
   await p.evaluate(v=>window.draw(v),on);
   await p.waitForTimeout(480);
   await p.evaluate(()=>Promise.all([...document.querySelectorAll("img")].map(i=>i.decode())));
   const counts=await p.locator("canvas").evaluateAll(list=>list.map(c=>[...c.getContext("2d").getImageData(0,0,c.width,c.height).data].filter(Boolean).length));
   assert.equal(counts.length,3);
   assert.ok(counts.every(v=>on?v>0:v===0));
   if(on){assert.equal(await p.getByText("65%",{exact:true}).count(),3);
      await p.screenshot({path:path.join(shots,"hud.png"),clip:{x:0,y:0,width:1090,height:320}})}
   frames.push(counts);
 }
 assert.deepEqual(errors,[]);console.log("PASS animated HUD and neutral reset",frames);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
