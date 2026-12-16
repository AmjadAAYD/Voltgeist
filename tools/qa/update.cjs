// No external requests or real installations. Test the desktop confirmation dialog in isolation.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const root=require("node:path").resolve(__dirname,"../..");
const script=require("esbuild").buildSync({stdin:{resolveDir:root,loader:"tsx",contents:`
import {createRoot} from "react-dom/client";
import {UpdateFlowModal} from "./src/components/UpdateFlowModal";
import {backend} from "./src/bridge";
window.actions=[];
backend.installGitHubUpdate=async()=>{
 window.actions.push("install");
 await new Promise(r=>setTimeout(r,160));
 return {ok:true,sha256_verified:window.valid,restart_ready:true,installed_version:window.version,message:"Invalid checksum"};
};
backend.restartAfterUpdate=async()=>{window.actions.push("restart")};
const app=createRoot(document.getElementById("app"));
window.start=(offline=false)=>app.render(<UpdateFlowModal key={Math.random()} release={{version:"0.041",exe_size:25000000,changelog:"## Test release"}} currentVersion="0.040" offline={offline} onClose={()=>window.actions.push("dismiss")}/>);
`},format:"iife",bundle:true,write:false,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},loader:{".css":"empty"}}).outputFiles[0].text;
(async()=>{
 const b=await chromium.launch();
 try {
  const page=await b.newPage();
  await page.setContent('<div id="app"></div>');
  await page.addScriptTag({content:script});
  const go=page.getByTestId("confirm-update");
  const actions=()=>page.evaluate(()=>window.actions);
  await page.evaluate(()=>window.start(true));
  await go.waitFor();
  assert(await go.isDisabled());
  assert.deepEqual(await actions(),[]);
  await page.evaluate(()=>{window.valid=false;window.version="0.041";window.start()});
  await go.click();await page.keyboard.press("Escape");
  await page.getByText("Invalid checksum").waitFor();
  assert.deepEqual(await actions(),["install"]);
  await page.evaluate(()=>{window.valid=true;window.version="0.040"});
  await go.click();await page.waitForTimeout(450);
  assert.deepEqual(await actions(),["install","install"]);
  assert(await go.isEnabled());
  await page.evaluate(()=>{window.version="0.041"});
  await go.evaluate(btn=>{btn.click();btn.click()});
  await page.waitForFunction(()=>window.actions.includes("restart"));
  assert.deepEqual(await actions(),["install","install","install","restart"]);
  console.log("PASS offline, verification error, wrong version, retry, duplicate click, restart");
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
