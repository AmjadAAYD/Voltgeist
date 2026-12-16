const { chromium } = require("playwright"),
  path = require("path"),
  assert = require("node:assert/strict");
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
  p.setDefaultTimeout(12000);
  await p.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.hostname !== "localhost" || u.pathname.startsWith("/cf-workshop"))
      return r.abort();
    const f = path.join(
      path.resolve(__dirname,"../.."),
      "dist",
      u.pathname === "/" ? "index.html" : u.pathname,
    );
    return r.fulfill({ path: f }).catch(() => r.abort());
  });
  try {
    await p.addInitScript(() => {
      const clone=window.structuredClone;
      window.structuredClone=(v,...args)=>{
        if(v?.milestone==="V0.029" && !v.games?.length && Array.isArray(v?.slots))return clone({...v,games:["Valorant","Fortnite","Genshin Impact","Roblox","Rocket League","The Spike Cross","Wallpaper Engine"].map((title,i)=>({title,id:"sample"+i,genre:"Action",platform:"PC",profile_name:"Default",accent_hex:"#8bb0cc",install_dir:"",launch_uri:"",matched_catalog_id:null,exe_path:null,cover_data_uri:null,hero_data_uri:null,logo_data_uri:null}))});
        return clone(v,...args)
      };
      localStorage.setItem("voltgeist_intro_at_launch", "0");
      localStorage.setItem("voltgeist.motion.studio", "Satin");
      localStorage.setItem("voltgeist_ambient_engine_v1", JSON.stringify({livingMode:"fixed",livingWorldId:"bokeh"}));
      localStorage.setItem("voltgeist.welcome.complete", "1");
      localStorage.setItem("voltgeist_handle_prompt_never_v1", "1");
    });
    await p.goto("http://localhost:1438/");
    const button = async (id) => {
      await p.getByTestId(id).first().click();
      await p.waitForTimeout(360);
    };
    await p.getByTestId("ps5-nav-studio").waitFor({ timeout: 15000 });

    await p.waitForTimeout(1400);
    const studio=p.getByTestId("ps5-nav-studio");
    const bounds=await studio.boundingBox();
    const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
    p.on("crash",()=>errors.push("page crashed"));
    await p.evaluate(()=>{
      window.count=0;window.peak=0;
      new MutationObserver(()=>{
        const active=document.querySelectorAll(".vg-game-scene").length;
        window.peak=Math.max(window.peak,active);
        window.count++;
      }).observe(document.querySelector(".vg-hero-stage"),{childList:true});
    });
    for(let i=0;i<250;i++){
      await p.mouse.move(x,y);
      await p.mouse.move(x,y+bounds.height+2);
    }
    assert.equal(await p.locator(".vg-nav [aria-current]").innerText(),"Games");
    assert.equal(await p.evaluate(()=>window.count),0);
    console.log("PASS 250 Studio hover cycles without a scene redraw");
    for(const [width,height] of [[1920,1146],[1060,680],[1440,900]]){
      await p.setViewportSize({width,height});
      await p.waitForTimeout(400);
      for(let i=0;i<24;i++){
        await p.getByTestId("ps5-game-tile-sample"+(i%7)).evaluate(b=>b.click());
        await p.waitForTimeout(70);
      }
      await p.waitForTimeout(1000);
      assert.equal(await p.locator(".vg-game-scene").count(),1);
      assert.equal(await p.locator(".vg-game-scene").getAttribute("data-game"),"sample2");
      const rail=await p.locator(".vg-game-rail").evaluate(el=>{
        const selected=el.querySelector("[aria-current]").getBoundingClientRect();
        const h=el.getBoundingClientRect();
        return [getComputedStyle(el).scrollbarWidth,selected.x-h.x,h.bottom-selected.bottom,h.right-selected.right];
      });
      console.log(width,rail);
      assert.equal(rail[0],"none");
      assert(rail.slice(1).every(v=>v>6));
      await button("news-edge");
      await p.keyboard.press("Escape");
      await p.locator("dialog.vg-news").waitFor({state:"detached"});
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    assert((await p.evaluate(()=>window.peak))<=2);
    await button("ps5-nav-studio");
    await button("ps5-nav-games");
    console.log("PASS 72 rapid switches, modal overflow, Studio entry and return");
    assert.deepEqual(errors,[]);
  } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})

