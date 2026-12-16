// Offline tests against the production Vite bundle. No controller traffic.
const { chromium } = require("playwright");
const path = require("node:path"), fs = require("node:fs"), assert = require("node:assert/strict");
const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"voltgeist-catalog-"));
console.log("Screenshots",dir);
const brands={
  eightbitdo:["ultimate_2_wireless","ultimate_bt","ultimate_24g","pro_2","ultimate_2c","ultimate_3mode"].map(s=>"eightbitdo_"+s),
  easysmx:["x20_pro","x20","x05_pro","x01","x10","d10","x15","dune"],
  generic:["generic_xinput","generic_keylinker"],
  gamesir:["g7_pro_8k","g7_pro","cyclone_2","tarantula_pro_8k","g7_se"].map(s=>"gamesir_"+s)
};
(async()=>{
  const browser=await chromium.launch();
  try {
    const p=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:"reduce"});
    const errors=[];
    p.setDefaultTimeout(11000);
    p.on("pageerror",e=>errors.push(e.message));
    await p.route("**/*",r=>{
      const u=new URL(r.request().url());
      if(u.hostname!=="localhost"||u.pathname.startsWith("/cf-workshop"))return r.abort();
      const file=path.join(__dirname,"../../dist",u.pathname==="/"?"index.html":u.pathname);
      if(!fs.existsSync(file)){
        if(u.pathname.startsWith("/controllers/")) errors.push(u.pathname);
        return r.abort();
      }
      return r.fulfill({path:file});
    });
    await p.addInitScript(()=>{
      localStorage.setItem("voltgeist_intro_at_launch","0");
      localStorage.setItem("voltgeist.welcome.complete","1");
      localStorage.setItem("voltgeist_handle_prompt_never_v1","1");
    });
    const by=id=>p.getByTestId(id).first();
    const press=async id=>{await by(id).click();await p.waitForTimeout(160)};
    const button=name=>p.getByRole("button",{name,exact:true}).first();
    const cap=async file=>{await p.waitForTimeout(470);await p.screenshot({path:path.join(dir,file+".jpg"),quality:93})};
    const open=async (brand,id)=>{
      await p.goto("http://localhost:1438/");
      await press("horizon-bottom-controller-pill");await press("popover-add-first-btn");
      await press("picker-brand-"+brand);await press("picker-model-"+id);
      await press("ps5-picker-assign-offline-"+id);
      await press("ps5-nav-studio");await press("ps5-cat-profiles");
      await by("ps5-overview-workbench").waitFor();
    };
    try {
      for(const [brand,models] of Object.entries(brands)){
        if(process.argv[2] && process.argv[2]!==brand)continue;
        for(const id of models){
          console.log("Checking",id);
          await open(brand,id);
          if(brand==="eightbitdo"){
            const panel=by("eight-studio");

            const input=p.locator("[aria-label=\"Profile name\"]");
            assert(!(await input.inputValue()).startsWith("Test-"));
            await press("ps5-cat-onboard");await panel.waitFor();
            const isRing=id.endsWith("_2_wireless");
            const v1=/_bt$|_24g$|pro_2$/.test(id);
            if(isRing||v1){
              const det = panel.locator("details").first();
              if (!(await det.evaluate(d => d.open))) {
                await panel.locator("summary").click();
              }
              if(isRing){
                assert.equal(await panel.locator("[aria-label^='LED ']").count(),24);
                await button("LED 15").click();
                await panel.locator("input[type=color]").fill("#e3b874");
                await button("Fill ring").click();
                await button("Bank 2").click();
                assert.notEqual(await panel.locator("input[type=color]").inputValue(),"#e3b874");
                await button("Bank 1").click();
                assert.equal(await panel.locator("input[type=color]").inputValue(),"#e3b874");
                await panel.evaluate(n=>n.scrollIntoView({block:"center"}));await cap("ring");
              }else{
                await button("Macro 4").click();
                for(let i=0;i<18;i++)await button("Add step").evaluate(b=>b.click());
                assert(await button("Add step").isDisabled());
                await panel.getByLabel("Button 1",{exact:true}).selectOption("Y");
                await button("Macro 1").click();
                assert.equal(await panel.locator("select").count(),0);
                await button("Macro 4").click();
                assert.equal(await panel.getByLabel("Button 1",{exact:true}).inputValue(),"Y");
                if(id.endsWith("pro_2")){
                  await panel.evaluate(n=>n.scrollIntoView({block:"center"}));await cap("macro");
                }
              }
              const event=p.waitForEvent("download");
              await button("Export JSON").click();
              const saved=JSON.parse(fs.readFileSync(await (await event).path(),"utf8"));
              assert.equal(saved.model,id); assert.equal(saved.profiles.length,3);
              const imp=panel.locator("input[type=file]");
              await imp.setInputFiles({name:"wrong.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({...saved,model:"x01"}))});
              await panel.getByText(/Choose a Voltgeist/).waitFor();
              p.once("dialog",dialog=>dialog.accept());
              await imp.setInputFiles({name:"own.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(saved))});
              await panel.getByText("Saved locally").waitFor();
            }else{
              assert.equal(await panel.locator("summary").count(),0);
            }
            await press("ps5-cat-pcmode");await p.getByText("Drivers & shared profiles").click();
            await by("input-check").waitFor();
            await button("Check USB").click();
            await p.getByText(/No unique model ID/).waitFor();
            if(isRing) await cap("input");
            await press("ps5-cat-profiles");
            await input.fill("Test-"+id.slice(-8));
            await p.waitForTimeout(260);
            await p.getByRole("button",{name:"Apply Changes",exact:true}).first().click();
            await press("ps5-cat-pcmode");await p.getByText("Drivers & shared profiles").click();await by("input-check").waitFor();
            await p.waitForTimeout(200);
            assert.equal(await p.evaluate(()=>localStorage.getItem("voltgeist_studio_config_v2")),null);
          } else {
            await press("ps5-cat-pcmode");await p.getByText("Drivers & shared profiles").click();
            await by("input-check").waitFor();
          }
          assert.equal(await by("input-progress").innerText().then(t=>t.includes("0 / 18")),true);
          assert.deepEqual(errors,[]);
          console.log("PASS",id);
        }
        if(brand==="eightbitdo"){
          await open(brand,models[0]);
          assert.equal(await p.locator("[aria-label=\"Profile name\"]").inputValue(),"Test-"+models[0].slice(-8));
          console.log("PASS independent profile reload");
        }
      }
    }catch(e){await cap("error"); console.error(errors);throw e}
  }finally{ await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1});
