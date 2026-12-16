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
          require("os").tmpdir(),
          "vg-desktop-" + name + ".png",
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
    await click("picker-brand-easysmx");
    await click("picker-model-x20_pro");
    await click("ps5-picker-assign-offline-x20_pro");
    await wait(450);
    await click("ps5-nav-studio");
    await wait(600);

    const pane = p.locator(".studioBody");
    const tabs = await p
      .locator(".studioTabs button")
      .evaluateAll((es) => es.map((e) => e.dataset.testid));
    assert(tabs.length >= 13);
    for (const t of tabs) {
      await click(t);
      await wait(320);
      let info = await pane.evaluate((e) => [
        e.scrollWidth - e.clientWidth,
        e.scrollHeight - e.clientHeight,
        e.innerText.length,
      ]);
      assert(
        info[0] <= 1 && info[1] <= 1 && info[2] > 20,
        t + " layout " + info,
      );
    }
    await click("ps5-cat-screen");
    await pane
      .locator(".vUpload input")
      .setInputFiles("src-tauri/icons/128x128.png");
    await pane.getByText(/Loaded .*128x128/).waitFor();
    assert.deepEqual(
      await pane
        .locator("canvas")
        .first()
        .evaluate((c) => [c.width, c.height]),
      [160, 80],
    );
    await pane.getByText("Send to controller").first().click();
    assert(await p.getByText("Send now").isDisabled());
    await p.keyboard.press("Escape");
    await click("ps5-cat-mouse");
    await pane.getByRole("button", { name: /^B ·/ }).click();
    assert.equal(
      await pane.getByLabel("Input", { exact: true }).inputValue(),
      "B",
    );
    await click("ps5-cat-pcmode");
    await pane.locator(".targets button").nth(1).click();
    assert(
      (await pane.locator(".keyBoard button").first().innerText()).includes(
        "Space",
      ),
    );
    await click("ps5-cat-macros");
    await pane.getByRole("button", { name: "A", exact: true }).last().click();
    assert((await pane.innerText()).includes("3 / 42 events"));
    const cat = (t) => click("ps5-cat-" + t),
      body = p.locator(".studioBody"),
      button = (name) =>
        body.getByRole("button", { name, exact: true }).first().click();
    await cat("haptics");
    console.log((await body.innerText()).slice(0, 210));
    await body.locator("input[type=range]").first().fill("37");
    await cat("setups");
    await p.getByPlaceholder("Setup name").fill("QA local");
    await button("Save");
    console.log((await body.innerText()).slice(0, 245));
    await cat("haptics");
    await body.locator("input[type=range]").first().fill("55");
    await p
      .getByRole("button", { name: "Apply Changes", exact: true })
      .last()
      .click();
    await wait(300);
    await p.reload({ timeout: 30000 });
    await wait(1250);
    if (!(await p.locator(".studioTabs").count())) {
      await click("horizon-bottom-controller-pill");
      if (await p.getByTestId("popover-add-first-btn").count()) {
        await click("popover-add-first-btn");
        await click("picker-brand-easysmx");
        await click("picker-model-x20_pro");
        await click("ps5-picker-assign-offline-x20_pro");
        await wait(380);
      } else await click("horizon-bottom-controller-pill");
      await click("ps5-nav-studio");
    }
    await cat("setups");
    await button("Load");
    await cat("haptics");
    assert.equal(
      await body.locator("input[type=range]").first().inputValue(),
      "37",
    );
    console.log("saved->changed->reload->restore OK");
    await cat("setups");
    await body.getByText("Export & sharing").click();
    await button("Export & Copy JSON");
    await button("Import into draft");
    console.log((await body.innerText()).slice(-200));
    assert((await body.innerText()).includes("Loaded curves, trigger stops"));
    await body.locator("textarea").last().fill('{"model":"x01"}');
    await button("Import into draft");
    assert((await body.innerText()).includes("Import failed"));
    await p.getByRole("button",{name:"Apply Changes",exact:true}).last().click();
    await wait(320);
    await click("ps5-nav-community");
    await wait(550);
    await click("community-tab-requests");
    assert(!(await txt()).includes("Connected live"));
    await click("community-tab-leaderboard");
    assert(!(await txt()).includes("api.voltgeist"));
    console.log("PASS offline Studio and Community");
    assert.deepEqual(err, []);
  } catch (e) {
    console.log(e.message, (await txt()).slice(0, 550));
    await cap("error");
    process.exitCode = 1;
  } finally {
    await p.close();
    await b.close();
  }
})();
