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
    p = await b.newPage({ viewport: { width: 1366, height: 768 } }),
    errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  p.on("response", (r) => {
    if (r.status() > 399) console.log(r.status(), r.url().slice(0, 90));
  });
  p.setDefaultTimeout(14000);
  const cache = new Map();
  await p.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname !== "localhost" || r.request().method() !== "GET")
      return r.abort();
    if (u.pathname.startsWith("/cf-workshop/api/community/")) {
      const url = "https://api.voltgeist.app" + u.pathname.slice(12) + u.search;
      if (!cache.has(url))
        cache.set(
          url,
          p.request.get(url, { timeout: 9000 }).catch(() => null),
        );
      const response = await cache.get(url);
      if (response?.ok()) {
        if (u.pathname.endsWith("/lounge") && u.searchParams.has("channel")) {
          const data = await response.json();
          if (data.channel !== u.searchParams.get("channel"))
            errors.push("Wrong public channel");
        }
        return r.fulfill({ response });
      }
      console.log("offline", u.pathname, response?.status());
      return r.abort();
    }
    const f = path.join(
      __dirname,
      "../../dist",
      u.pathname === "/" ? "index.html" : u.pathname,
    );
    return r.fulfill({ path: f }).catch(() => r.abort());
  });
  const click = async (id) => {
    console.log("check", id);
    await p.getByTestId(id).first().click();
    await p.waitForTimeout(350);
  };
  const cap = async (n) => {
    await p.waitForTimeout(520);
    await sharp(await p.screenshot())
      .resize(970)
      .toFile(path.join(artifacts, n + ".jpg"));
  };
  try {
    await p.addInitScript(() => {
      localStorage.setItem("voltgeist.welcome.complete", "1");
      localStorage.setItem("voltgeist_handle_prompt_never_v1", "1");
      localStorage.setItem("voltgeist_intro_at_launch", "0");
    });
    await p.goto("http://localhost:1438/");
    await click("ps5-nav-community");
    await click("community-tab-chat");
    await click("chat-channel-gamesir");
    await p
      .locator("[data-testid^=member-row]")
      .first()
      .waitFor({ timeout: 12500 });
    console.log(
      "members",
      await p.locator("[data-testid^=member-row]").count(),
    );
    await click("chat-channel-easysmx");
    await cap("channel");
    await click("community-vault-btn");
    await p.getByTestId("community-gate-handle-input").waitFor();
    await p.getByText("Cancel", { exact: true }).last().click();
    await click("ps5-nav-games");
    await click("horizon-bottom-controller-pill");await click("popover-add-first-btn");
    await cap("four-brands");
    for (const brand of ["generic", "gamesir", "eightbitdo", "easysmx"]) {
      await click("picker-brand-" + brand);
      const models = p.locator(
        "[data-testid^=picker-model-]:not([data-testid^=picker-model-wallpaper])",
      );
      const ids = await models.evaluateAll((ns) =>
        ns.map((n) => n.dataset.testid),
      );
      console.log(ids);
      assert.equal(ids.length, { generic: 2, gamesir: 5, eightbitdo: 6, easysmx: 8 }[brand]);
      for (const id of ids) {
        await click(id);
        await p.waitForTimeout(150);
        const broken = await p
          .locator("[data-testid=ps5-accessory-picker] img")
          .evaluateAll((ns) =>
            ns.filter((n) => n.complete && !n.naturalWidth).map((n) => n.alt),
          );
        assert.deepEqual(broken, []);
      }
      for (const [width, height] of [
        [960, 580],
        [1280, 720], [1440, 900], [1366, 768],
      ]) {
        await p.setViewportSize({ width, height });
        await p.waitForTimeout(320);
        const button = p.locator("[data-testid^=ps5-picker-scan-]").first();
        assert(
          await button.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return el.contains(
              document.elementFromPoint(
                r.left + r.width * 0.5,
                r.top + r.height * 0.5,
              ),
            );
          }),
          brand + width,
        );
        await cap(brand + width);
      }
      if (brand !== "easysmx") await click("ps5-picker-back-brands");
    }
    await click("picker-model-x20_pro");
    await p.getByText("Frost White", { exact: true }).click();
    await click("ps5-picker-assign-offline-x20_pro");
    await click("ps5-nav-controllers");
    await cap("finish");
    assert(
      (await p.locator(".vg-controller").getAttribute("src")).includes("white"),
    );
    await click("ps5-nav-studio");
    await click("ps5-cat-setups");
    await p.getByText("Share my settings").click();
    const title = p.getByTestId("community-publish-title");
    await title.waitFor();
    console.log("draft", await title.inputValue());
    assert((await title.inputValue()).includes("X20 Pro"));
    await click("ps5-nav-studio");
    await click("ps5-cat-curves");await p.getByText(/Spline editor & curve/).first().click();
    await p.getByText("Measure drift", { exact: true }).click();
    await p.waitForTimeout(340);
    await cap("lab");
    assert(
      (await p.locator("body").innerText()).includes("Connect a controller"),
    );
    await p.evaluate(() => {
      navigator.getGamepads = () => [
        {
          connected: true,
          index: 0,
          axes: [0.02, 0, 0.04, 0],
          buttons: Array(17).fill({ value: 0, pressed: false }),
          timestamp: performance.now(),
        },
      ];
    });
    await p.getByText("Measure drift", { exact: true }).click();
    await p.waitForTimeout(5500);
    await cap("measured");
    await p.getByText("Use 3% / 5%", { exact: true }).click();
    await click("ps5-tools-settings-btn");
    await click("ps5-settings-tab-overlay");
    await p.getByText("Launch HUD Overlay", { exact: true }).click();
    await p.getByText("Hide HUD Overlay", { exact: true }).click();
    await click("ps5-settings-tab-language");
    for (const lang of ["ZH", "PT", "RU", "IT", "KO", "PL", "TR", "AR", "EN"]) {
      await click("ps5-lang-" + lang);
      if (lang === "AR") await cap("arabic");
    }
    await click("ps5-settings-tab-support");
    assert.equal(await p.getByText("Workshop administration").count(), 0);
    await click("ps5-settings-tab-appearance");
    await p
      .getByLabel("Dashboard animation", { exact: true })
      .selectOption("Mist");
    await p
      .getByLabel("Studio animation", { exact: true })
      .selectOption("aurora");
      assert.equal(await p.getByTestId("quiet-light").count(),0);
      assert.equal(await p.getByTestId("ps5-living-atmosphere-overlay").getAttribute("data-living-world"),"aurora");
      await cap("support");
    assert.equal(errors.length, 0);
    console.log("PASS");
  } catch (e) {
    console.log(e.message.slice(0, 720));
    await cap("issue");
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
