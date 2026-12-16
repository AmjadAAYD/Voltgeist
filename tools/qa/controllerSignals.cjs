/** Offline UI and bridge checks. No device access or persistent app changes. */
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { buildSync } = require("esbuild");

const root = path.resolve(__dirname, "../..");
const script = buildSync({
  stdin: {
    resolveDir:root,
    loader:"tsx",
    contents:`
      import { createRoot } from "react-dom/client";
      import { useState } from "react";
      import { X01Input } from "./src/views/ps5/X01Input";
      import { backend, buildPcModeConfigPayload } from "./src/bridge";
      import { createDefaultWorkspace, bankDepth, buildGameSirFullApplyPayload,
        saveGameSirWorkspace, loadGameSirWorkspace, loadGameSirStudioConfig } from "./src/lib/gamesirStorage";

      const model = "gamesir_g7_pro_8k";
      const hw = createDefaultWorkspace(model);
      const game = loadGameSirStudioConfig(model);
      hw.stickResolutionShared = 10;
      hw.resolutionByBank = {1:8,2:9,3:10,4:11,5:12};
      saveGameSirWorkspace(model, hw);
      const saved = loadGameSirWorkspace(model);
      window.depths = [1,2,3,4,5].map(bank => {
        saved.activeBank = bank;
        game.pcMode.g7OutputBits = bankDepth(saved);
        const physical = buildGameSirFullApplyPayload(model, false, game, saved);
        return [physical.bank,physical.stick_resolution_shared,buildPcModeConfigPayload(game).g7_output_bits];
      });
      delete saved.resolutionByBank;
      window.legacy = bankDepth(saved);
      const id = "test-fixture";
      const state = window.testSignals = {instance:null, held:[], disconnected:false, commands:[]};
      backend.x01Devices = async()=>[id];
      backend.x01Bind = async(slot,instance)=>{
        state.commands.push([slot,instance]);
        state.instance = instance;
      };
      backend.x01Input = async()=>({
        instance:state.instance,
        input:state.instance && !state.disconnected ? {pressed_buttons:state.held} : null
      });
      function Harness(){
        const [config,update]=useState(()=>loadGameSirStudioConfig("x01"));
        window.payload=buildPcModeConfigPayload(config);
        return <X01Input slot={2} config={config} onChange={update} />;
      }
      createRoot(document.getElementById("app")).render(<Harness/>);
    `
  },
  bundle:true, write:false, jsx:"automatic", format:"iife",
  define:{ "process.env.NODE_ENV":'"production"' }
}).outputFiles[0].text;

(async()=>{
  const browser=await chromium.launch();
  try {
    const p=await browser.newPage();
    p.setDefaultTimeout(5000);
    const errors=[];
    p.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
    await p.route("**/*",r=>r.fulfill({contentType:"text/html",body:'<main id="app"></main>'}));
    await p.goto("http://localhost:1438/");
    await p.addScriptTag({content:script});
    assert.deepEqual(await p.evaluate(()=>window.depths),[[1,8,8],[2,9,9],[3,10,10],[4,11,11],[5,12,12]]);
    assert.equal(await p.evaluate(()=>window.legacy),10);
    const button=name=>p.getByRole("button",{name,exact:true});
    await button("Scan USB").click();
    assert(await button("Link as X01").isDisabled());
    await p.getByLabel("X01 USB instance").selectOption("test-fixture");
    await button("Link as X01").click();
    await p.getByText("Receiving input").waitFor();
    const keys=["M","M1","M2","M3","M4"];
    for(const [i,key] of keys.entries()){
      const mapping=p.getByLabel("Map "+key,{exact:true});
      await p.evaluate(k=>window.testSignals.held=[k],key);
      await mapping.locator("..").getByText("Pressed",{exact:true}).waitFor();
      assert.equal(await p.getByText("Pressed",{exact:true}).count(),1);
      await mapping.selectOption(["LT","A","B","X","Y"][i]);
      await p.evaluate(()=>window.testSignals.held=[]);
      await mapping.locator("..").getByText("Seen",{exact:true}).waitFor();
    }
    assert.deepEqual(await p.evaluate(ks=>ks.map(k=>window.payload.remaps[k]),keys),["LT","A","B","X","Y"]);
    await p.evaluate(()=>window.testSignals.disconnected=true);
    await p.getByText("Disconnected",{exact:true}).waitFor();
    await button("Unlink").click();
    await button("Scan USB").waitFor();
    assert.deepEqual(await p.evaluate(()=>window.testSignals.commands),[[2,"test-fixture"],[2,null]]);
    assert.equal(await p.getByText("Unverified",{exact:true}).count(),5);
    assert.deepEqual(errors,[]);
    console.log("PASS: five G7 banks, legacy fallback, X01 link, indicators, mappings, disconnect and unlink");
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
