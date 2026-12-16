const { chromium } = require("playwright"),
  sharp = require("sharp"),
  path = require("path"),
  assert = require("node:assert/strict");
const artifacts = require("node:fs").mkdtempSync(
  path.join(require("node:os").tmpdir(), "voltgeist-qa-"),
);
console.log("Screenshots", artifacts);
(async () => {
  const b = await chromium.launch(),
    p = await b.newPage({ viewport: { width: 1320, height: 800 } }),
    errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  p.on("response", (r) => {
    if (r.status() > 399) console.log(r.status(), r.url().slice(0, 90));
  });
  p.setDefaultTimeout(5500);
  await p.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.hostname !== "localhost" || u.pathname.startsWith("/cf-workshop"))
      return r.abort();
    const f = path.join(
      __dirname,
      "../../dist",
      u.pathname === "/" ? "index.html" : u.pathname,
    );
    return r.fulfill({ path: f }).catch(() => r.abort());
  });
  const click = async (t) => {
    await p.getByText(t, { exact: true }).first().click();
    await p.waitForTimeout(550);
  };
  const cap = async (n) => {
    await p.waitForTimeout(600);
    await sharp(await p.screenshot())
      .resize(1240)
      .toFile(path.join(artifacts, n + ".jpg"));
  };
  try {
    await p.addInitScript(() => {
      localStorage.setItem("voltgeist_intro_at_launch","0");
      localStorage.setItem("voltgeist.welcome.complete","1");
      localStorage.setItem("voltgeist_handle_prompt_never_v1","1");
    });
    await p.goto("http://localhost:1438/");
    p.setDefaultTimeout(13000);
    const press = async id=>{await p.getByTestId(id).first().click();await p.waitForTimeout(400)};
    await press("horizon-bottom-controller-pill");await press("popover-add-first-btn");
    const x01=process.argv.includes("--x01");
    const model=x01?"x01":"gamesir_g7_pro_8k";
    await press("picker-brand-"+(x01?"easysmx":"gamesir"));
    await press("picker-model-"+model);
    if(x01){
      const art=p.getByTestId("picker-art");
      for(const name of ["Black","White"]){
        await click(name);
        for(const side of ["front","rear"]){
          if(side==="rear")await click("Show Rear");
          await p.waitForTimeout(300);
          const url="/controllers/x01/"+(name==="White"?"finishes/white/":"")+side+"-full.png";
          assert.equal(await art.getAttribute("src"),url);
          assert(await art.evaluate(e=>e.naturalWidth===1024));
          await cap(name+"-"+side);
        }
        await click("Inspect Front Face");
      }
    }
    await press("ps5-picker-assign-offline-"+model);
    await press("ps5-nav-studio");
    if(x01){
      await press("ps5-cat-inputs");
      await p.getByTestId("x01-input").waitFor();
      await click("Scan USB");
      await p.getByText(/No wired candidates found/).waitFor();
      for(const [i,k] of ["M","M1","M2","M3","M4"].entries()){
        await p.getByLabel("Map "+k,{exact:true}).selectOption(["LB","A","B","X","Y"][i]);
      }
      await cap("wired");
      await press("ps5-cat-buttons");await press("ps5-cat-inputs");
      assert.equal(await p.getByLabel("Map M4",{exact:true}).inputValue(),"Y");
      const maps=await p.evaluate(()=>JSON.parse(localStorage.getItem("voltgeist.easysmx.studio.v1.x01")).pcMode.x01Buttons);
      assert.deepEqual(maps,{M:"LB",M1:"A",M2:"B",M3:"X",M4:"Y"});
      await p.reload();
      await press("ps5-nav-studio");
      if (await p.getByTestId("ps5-studio-empty-state").count()) {
        await press("ps5-nav-games");await press("horizon-bottom-controller-pill");await press("popover-add-first-btn");
        await press("picker-brand-easysmx");
        await press("picker-model-x01");
        await press("ps5-picker-assign-offline-x01");
        await press("ps5-nav-studio");
      }
      await press("ps5-cat-inputs");
      for (const [key, target] of Object.entries(maps)) {
        assert.equal(await p.getByLabel("Map "+key,{exact:true}).inputValue(), target);
      }
    }else{
      await press("ps5-cat-depth");
      const slider=p.locator("#g7-depth");
      await slider.waitFor();
      const limit=p.getByRole("switch",{name:"Limit PC Mode to this depth"});
      if(await limit.getAttribute("aria-checked")!=="true")await limit.click();
      await slider.focus();
      for(let i=8;i<=12;i++){
        await slider.press(i===8?"Home":"ArrowRight");
        await p.waitForTimeout(140);
        assert.equal(await slider.inputValue(),String(i));
        const levels=(2**i).toLocaleString("en-US");
        assert((await p.locator(".studioBody").innerText()).includes(levels+" levels per axis"));
        assert.equal(await limit.getAttribute("aria-checked"),"true");
      }
      await cap("slider");
      const data=await p.evaluate(()=>JSON.parse(localStorage.getItem("voltgeist.gamesir.hw.v3.gamesir_g7_pro_8k")));
      assert.equal(data.resolutionByBank[data.activeBank],12);
      await press("ps5-cat-triggers");await press("ps5-cat-depth");
      assert.equal(await slider.inputValue(),"12");
      await limit.click();assert.equal(await limit.getAttribute("aria-checked"),"false");await limit.click();
    }
    await p.setViewportSize({width:960,height:580});
    await cap("compact");
    console.log("PASS",model);
    assert.equal(errors.length, 0);
    console.log("PASS");
  } catch (e) {
    console.log(e.message.slice(0, 560));
    await cap("error");
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
