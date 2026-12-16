const {chromium}=require("playwright");
const assert=require("node:assert/strict"), path=require("node:path");
const {buildSync}=require("esbuild");
const root=path.resolve(__dirname,"../..");
const source=buildSync({stdin:{loader:"tsx",resolveDir:root,contents:`
import {createRoot} from "react-dom/client";
import {InputCheck} from "./src/views/ps5/InputCheck";
import {loadGameSirStudioConfig as load,saveGameSirStudioConfig as save} from "./src/lib/gamesirStorage";
import {backend,buildPcModeConfigPayload} from "./src/bridge";
import {switchEdgeBank} from "./src/views/studio/studioConfig";
const root=createRoot(document.getElementById("mount"));
window.screenFor=(slot,model)=>root.render(<InputCheck key={slot+model} slot={{slot_index:slot,model_id:model}} enabled={false}/>);
window.profiles=async()=>{
 const models=await backend.getControllerCatalog();
 const errors=[];
 for(const [i,m] of models.entries()){
   let c=load(m.id);
   c.edgeSlotNames[1]="test"+i;
   c.remaps.A="RB";
   c.pcMode.x01Buttons=m.id==="x01"?{M:"Y"}:undefined;
   c.turboHz.B=9;
   c=switchEdgeBank(c,2);
   if(c.remaps.A==="RB"||c.turboHz.B||c.pcMode.x01Buttons)errors.push(m.id+" fresh bank");
   c.remaps.A="LT";
   c=switchEdgeBank(c,1);
   if(!save(m.id,c))errors.push("write "+m.id);
 }
 for(const [i,m] of models.entries()){
   let c=load(m.id);
   const first=buildPcModeConfigPayload(c);
   if(c.edgeSlotNames[1]!=="test"+i || first.remaps.A!=="RB"||first.turbo_hz.B!==9)errors.push(m.id+" identity");
   if(m.id==="x01" && first.remaps.M!=="Y")errors.push("missing X01");
   if(switchEdgeBank(c,2).remaps.A!=="LT")errors.push(m.id+" bank 2");
 }
 return [models.length,errors];
};
window.fake=(n,online=true)=>({index:n,connected:online,timestamp:5,axes:[.8,.1,-.2,-.7],buttons:Array.from({length:17},()=>({value:1,pressed:true}))});
window.pads=[window.fake(0),null];
Object.defineProperty(navigator,"getGamepads",{value:()=>window.pads});
`},bundle:true,write:false,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}}).outputFiles[0].text;
(async()=>{
 const browser=await chromium.launch();
 try{
 const p=await browser.newPage(),errors=[];
 p.on("pageerror",e=>errors.push(e.message));
 await p.route("**/*",r=>r.fulfill({contentType:"text/html",body:'<div id="mount"></div>'}));
 await p.goto("http://localhost:1438/");
 await p.addScriptTag({content:source});
 assert.deepEqual(await p.evaluate(()=>window.profiles()),[21,[]]);
 const count=async n=>p.waitForFunction(n=>document.querySelector('[data-testid="input-progress"]')?.textContent.includes(n+" / 18"),n,{timeout:2500});
 for (const model of ["ultimate_2_wireless","ultimate_2c","ultimate_bt","ultimate_24g","pro_2","ultimate_3mode"]){
   await p.evaluate(m=>window.screenFor(2,"eightbitdo_"+m),model);
   await count(0);
   await p.waitForTimeout(150);
   assert.match(await p.getByTestId("input-progress").innerText(),/^0 \/ 18/);
   await p.evaluate(()=>window.pads[1]=window.fake(1));await count(18);
   await p.evaluate(()=>window.pads[1]=null);await count(0);
   assert.equal(await p.locator('[data-seen=true]').count(),0);
   console.log("PASS",model,"P1 ignored, P2 all controls, disconnect");
 }
 assert.deepEqual(errors,[]);
 console.log("PASS 21 independent models and bank restores");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
