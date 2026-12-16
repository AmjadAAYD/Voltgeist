// Run from the application root after npm run build. Uses the offline bridge and blocks network traffic.
const { chromium, webkit } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const engine=process.env.VG_WEBKIT ? webkit : chromium;
  const b = await engine.launch(process.env.VG_WEBKIT_BINARY?{executablePath:process.env.VG_WEBKIT_BINARY}:{}),
    p = await b.newPage({ viewport: { width: 1366, height: 768 } }),
    err = [];
  p.on("pageerror", (e) => {
    console.log(e.message);
    err.push(e.message);
  });
  p.setDefaultTimeout(12500);
  const click = (id) => p.getByTestId(id).first().click(),
    wait = (ms) => p.waitForTimeout(ms),
    cap = (name) =>
      p.screenshot({
        path: require("path").join(
          "..",
          "desk-" + name + ".png",
        ),
      }),
    txt = () => p.locator("body").innerText();
  try {
    await p.addInitScript(() => {
      localStorage.setItem("voltgeist_intro_at_launch", "0");
      localStorage.setItem("voltgeist.welcome.complete", "1");
      localStorage.setItem("voltgeist_handle_prompt_never_v1", "1");
    });
    await p.route(/^https?:\/\//, (r) => {
      const u = new URL(r.request().url());
      if (u.hostname !== "localhost" || u.pathname.startsWith("/cf-workshop"))
        return r.abort();
      return r
        .fulfill({
          path: require("path").join(
            process.cwd(),
            "dist",
            u.pathname === "/" ? "index.html" : u.pathname,
          ),
        })
        .catch(() => r.abort());
    });
    await p.goto("http://localhost:1438/", {
      timeout: 35000,
      waitUntil: "domcontentloaded",
    });
    await click("ps5-nav-studio");
    await p.getByTestId("ps5-studio-empty-state").waitFor();
    assert.equal(await p.getByTestId("ps5-empty-add-btn").count(), 0);
    await click("ps5-nav-games");
    await click("horizon-bottom-controller-pill");
    await click("popover-add-first-btn");
    await click("picker-brand-gamesir")
    await click("picker-model-gamesir_g7_pro_8k")
    await click("ps5-picker-assign-offline-gamesir_g7_pro_8k")
    await wait(600)
    if(!await p.getByTestId("popover-scan-live-btn").isVisible())await click("horizon-bottom-controller-pill")
    await wait(500);await cap("quick")
    await click("horizon-bottom-controller-pill")
    await p.getByRole("button",{name:"Edit profile picture"}).first().click()
    assert.equal(await p.locator(".vgPictureDialog button").getByText("Apply").count(),0)
    await p.locator(".vgPictureDialog input").setInputFiles("src-tauri/icons/128x128.png")
    await p.locator(".vgPortrait img").first().waitFor()
    assert(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith("voltgeist.avatar.")&&localStorage[k].startsWith("data:image/png"))))
    console.log("PASS immediate avatar")
    if(await p.locator(".vgPictureDialog").isVisible())await p.locator(".vgPictureDialog").getByText("Close").click()
    await click("ps5-nav-studio")
    const pane=p.locator(".studioBody")
    const cat=async name=>{await click("ps5-cat-"+name);await wait(570)
     console.log(name,await pane.evaluate(e=>[e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight]));await cap(name)}
    await cat("banks");await cat("buttons")
    await cat("depth")
    await pane.getByLabel("Stick movement",{exact:true}).selectOption({label:"Raw"})
    await cat("triggers")
    await pane.getByLabel("LT hardware",{exact:true}).selectOption({label:"Fixed"})
    await wait(200);await cap("fixed")
    await cat("rgb");await cap("lights")
    await cat("mouse")
    await pane.getByRole("button",{name:/^B ·/}).click()
    for(const name of ["M1","M2","M3","M4","M5","Turbo"]){
      const b=pane.locator(".mouseShell").getByText(name,{exact:true})
      await b.click();assert.equal(await b.getAttribute("aria-pressed"),"true")
    }
    await cat("keyboard");await pane.locator(".keyBed").getByText("E",{exact:true}).click()
    await cat("mouse");assert.equal(await pane.locator(".mouseShell button").count(),6)
    await cat("setups")
    await p.getByPlaceholder("Optional game title").fill("Forza Horizon 5")
    await pane.locator('.vPost img[src*="1551360"]').waitFor()
    await pane.locator(".artPick input").setInputFiles("src-tauri/icons/128x128.png")
    await pane.locator('.vPost img[src^="data:image/jpeg"]').waitFor()
    await p.getByPlaceholder("Setup name").fill("Test")
    await pane.getByRole("button",{name:"Save",exact:true}).click()
    await pane.locator('.vRow img[src^="data:image/jpeg"]').first().waitFor()
    await cat("precision_lab")
    assert(await pane.getByText("Start Aim Drill").isDisabled())
    await p.evaluate(()=>Object.defineProperty(navigator,"getGamepads",{value:()=>[{connected:true,index:0,id:"simulated",axes:[0,0,.3,.15],buttons:[]}]}))
    await pane.getByText("Start Aim Drill").click()
    await pane.locator(".drillAdjust input").first().fill("190")
    await wait(900);await cap("drill")
    await pane.getByText("Stop Drill").click()
    await p.getByText("Power settings",{exact:true}).click()
    await cap("eco")
    await p.locator(".ecoSheet").getByText("Turn on Eco mode").click()
    await cat("haptics");await pane.locator(".quietEco").waitFor()
    await cat("rgb");await pane.locator(".quietEco").waitFor()
    assert.deepEqual(err,[])
    console.log("PASS controls")
  } catch(e){console.log(e.message,(await txt()).slice(-350));await cap("fault");process.exitCode=1}
  finally{await b.close()}
})()
