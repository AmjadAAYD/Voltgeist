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
      .resize(960)
      .toFile(path.join(artifacts, n + ".jpg"));
  };
  try {
    await p.addInitScript(() => {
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
    const check = async (name) =>
      assert.equal(
        await p.getByTestId("quiet-light").getAttribute("data-style"),
        name,
      );
    const scene = () => p.getByTestId("quiet-light").locator("div").first();
    await p.getByTestId("ps5-nav-studio").waitFor({ timeout: 15000 });
    await check("Spotlight");
    await button("ps5-tools-settings-btn");
    await button("ps5-settings-tab-appearance");
    const dash = p.getByLabel("Dashboard animation", { exact: true });
    const studio = p.getByLabel("Studio animation", { exact: true });
    const worlds = ["vapor","bokeh","caustics","nebula","aurora"];
    const layer = p.getByTestId("ps5-living-atmosphere-overlay");
    const checkWorld = async id => {
      assert.equal(await p.getByTestId("quiet-light").count(), 0);
      assert.equal(await layer.getAttribute("data-living-world"), id);
    };
    assert.equal(await studio.inputValue(), "original");
    const cursor = p.getByLabel("App cursor",{exact:true});
    const pointer = () => p.locator("body").evaluate(el=>getComputedStyle(el).cursor);
    assert.equal(await cursor.inputValue(),"silver");
    assert.match(await pointer(), /url\(/);
    assert.match(await cursor.evaluate(el=>getComputedStyle(el).cursor),/url\(/);
    await cursor.selectOption("system");
    assert.doesNotMatch(await pointer(), /url\(/);
    await cursor.selectOption("silver");
    await p.emulateMedia({forcedColors:"active"});
    assert.doesNotMatch(await pointer(), /url\(/);
    await p.emulateMedia({forcedColors:"none"});
    const names = await dash.locator("option").allTextContents();
    assert.equal(names.length, 12);
    const paths = new Set();
    for (const [i, name] of names.slice(0, 10).entries()) {
      await dash.selectOption(name);
      await check(name);
      const path = await scene().evaluate(
        (el) => getComputedStyle(el).animationName,
      );
      assert.notEqual(path, "none");
      paths.add(path);
      await studio.selectOption(worlds[i % 5]);
      await check(name);
    }
    assert.equal(paths.size, 10);
    await dash.selectOption("Still");
    assert.equal(
      await scene().evaluate((el) => getComputedStyle(el).display),
      "none",
    );
    await dash.selectOption("Original");
    assert.equal(await p.getByTestId("quiet-light").count(), 0);
    await dash.selectOption("Eclipse");
    await studio.selectOption("nebula");
    await p.getByLabel("Dashboard animation intensity").press("ArrowLeft");
    assert.equal(
      await p.getByTestId("quiet-light").evaluate((el) => el.style.opacity),
      "0.65",
    );
    await cap("motion");
    await p.setViewportSize({ width: 960, height: 580 });
    await p.waitForTimeout(450);
    assert(
      await dash.evaluate(
        (el) => el.getBoundingClientRect().right < window.innerWidth,
      ),
    );
    await cap("small");
    await cursor.selectOption("system");
    await button("ps5-settings-close");
    await button("ps5-nav-studio");
    await checkWorld("nebula");
    await cap("studio");
    await button("ps5-nav-community");
    await checkWorld("bokeh");
    assert.equal(await p.getByTestId("quiet-light").count(), 0);
    await button("ps5-nav-games");
    await check("Eclipse");
    await p.reload();
    await p.getByTestId("ps5-nav-studio").waitFor();
    await check("Eclipse");
    await p.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await scene().evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    await button("ps5-nav-studio");
    await checkWorld("nebula");
    await button("ps5-tools-settings-btn");
    await button("ps5-settings-tab-appearance");
    await p.getByLabel("Reset Studio animation").click();
    assert.equal(await cursor.inputValue(),"system");
    await checkWorld("bokeh");
    for (const id of worlds) {
      await studio.selectOption(id);
      await checkWorld(id);
    }
    await studio.selectOption("still");
    assert.equal(await layer.count(),0);
    await p.getByLabel("Reset Studio animation").click();
    await checkWorld("bokeh");
    assert.equal(await dash.inputValue(), "Eclipse");
    assert.equal(errors.length, 0);
    console.log("PASS", Array.from(paths));
  } catch (e) {
    console.log(e.message.slice(0, 560));
    await cap("error");
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
