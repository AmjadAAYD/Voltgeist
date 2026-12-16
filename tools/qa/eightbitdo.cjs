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
      localStorage.setItem("voltgeist_intro_at_launch","0");
      localStorage.setItem("voltgeist.welcome.complete","1");
      localStorage.setItem("voltgeist_handle_prompt_never_v1","1");
    });
    await p.goto("http://localhost:1438/");
    p.setDefaultTimeout(18000);
    const press = async id=>{await p.getByTestId(id).first().click();await p.waitForTimeout(400)};
    await press("horizon-bottom-controller-pill");await press("popover-add-first-btn");
    await press("picker-brand-eightbitdo");
    await press("picker-model-eightbitdo_ultimate_3mode");
    // Default Black finish loads bare high-res front render, then switch to Jade for 3-angle check
    {
      const img = p.getByTestId("picker-art");
      assert((await img.getAttribute("src")).endsWith("eightbitdo_ultimate_3mode/front-full.webp"));
      assert(await img.evaluate(el => el.complete && el.naturalWidth >= 1024));
      await cap("3mode-black");
    }
    await p.getByRole("button", { name: "White", exact: true }).click();
    await p.waitForTimeout(450);
    assert((await p.getByTestId("picker-art").getAttribute("src")).includes("/finishes/white/front-full.webp"));
    await p.getByRole("button", { name: "Jade", exact: true }).click();
    await p.waitForTimeout(450);
    for (const [angle, file] of [["Front","front-full.webp"],["Rear","rear-full.webp"],["Close-up","jade-detail.jpg"]]) {
      const button = p.getByRole("button", { name: angle, exact: true });
      await button.press("Enter");
      await p.waitForTimeout(650);
      assert.equal(await button.getAttribute("aria-pressed"),"true");
      const img = p.getByTestId("picker-art");
      assert((await img.getAttribute("src")).endsWith(file));
      assert(await img.evaluate(el => el.complete && el.naturalWidth >= 1024));
      await cap("jade-" + angle);
    }
    await press("ps5-picker-scan-eightbitdo_ultimate_3mode");
    await p.getByText(/No unique match/).waitFor();
    assert.equal(await p.getByText("Detected Hardware Ready").count(),0);
    await p.keyboard.press("Escape");
    await press("ps5-picker-scan-eightbitdo_ultimate_3mode");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(1700);
    assert.equal(await p.getByTestId("ps5-orbital-scan-stage").count(),0);
    for (const model of ["eightbitdo_ultimate_bt","eightbitdo_ultimate_24g"]) {
      await press("picker-model-" + model);
      await p.waitForTimeout(350);
      const frontImg = p.getByTestId("picker-art");
      assert.equal(await frontImg.getAttribute("src"), "/controllers/" + model + "/front-full.webp");
      assert.ok(await frontImg.evaluate(i => i.complete && i.naturalWidth >= 1024));
      await p.getByRole("button", { name: /Inspect Rear Paddles|Show Rear/ }).click();
      await p.waitForTimeout(450);
      assert.equal(await p.getByTestId("picker-art").getAttribute("src"), "/controllers/" + model + "/rear-full.webp");
      await p.getByRole("button", { name: "Inspect Front Face", exact: true }).click();
      await p.waitForTimeout(450);
      await cap(model);
    }
    await press("picker-model-eightbitdo_pro_2");
    assert.equal(await p.getByRole("group", { name:"Jade views" }).count(),0);
    await cap("pro2");
    await press("ps5-picker-assign-offline-eightbitdo_pro_2");
    await press("ps5-nav-studio");
    await press("ps5-cat-onboard");
    await cap("configured");
    assert.equal(await p.getByText(/Native HID|Local PC profiles/).count() >= 1, true);
    assert((await p.locator("body").innerText()).includes("Pro 2"));
    await press("ps5-tools-settings-btn");
    await press("ps5-settings-tab-appearance");
    await click("Replay");
    await p.locator("dialog[open]").waitFor({ timeout: 13500 });
    await cap("welcome");
    await p.keyboard.press("ArrowDown");
    await p.waitForTimeout(230);
    assert.equal(await p.evaluate(() => document.documentElement.lang), "fr");
    await p.keyboard.press("ArrowUp");
    await click("Continue");
    await p.setViewportSize({ width: 960, height: 580 });
    assert.equal(await p.locator(".vg-dots i").count(), 2);
    assert.equal(await p.locator(".vg-product,.vg-brands").count(), 0);
    await p.locator(".vg-account .vg-field input").waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".vg-wheel").waitFor();
    await click("Continue");
    const input = p.locator(".vg-account .vg-field input");
    assert.equal(await input.evaluate(el => getComputedStyle(el).cursor), "text");
    await p.getByLabel("Profile picture",{exact:true}).setInputFiles(path.resolve(__dirname,"../../src-tauri/icons/128x128.png"));
    const picture=p.locator(".vgPictureInput img");
    await picture.waitFor();assert.equal(await picture.evaluate(img=>img.naturalWidth),64);
    await cap("welcome-avatar");
    await input.fill("a");
    const claim = p.getByText("Claim handle", { exact: true });
    assert(await claim.isDisabled());
    assert.equal(await claim.getAttribute("data-lit"), "true");
    await input.fill("Nova");
    assert(await claim.isEnabled());
    await cap("handle");
    await click("Continue as guest");
    const total = Number((await p.locator(".vg-tip small").innerText()).split("/")[1]);
    assert.equal(total,6);
    for (let i = 0; i < total - 1; i++) {
      await p.getByTestId("tour-spotlight").waitFor();
      await cap("tour-" + i);
      console.log("guide", i, await p.locator(".vg-tip").innerText());
      await p.getByTestId("tour-spotlight").click();
      await p.waitForTimeout(350);
    }
    await p.locator(".vg-tip .vg-next").click();
    await cap("end");
    assert.equal(
      await p.getByTestId("quiet-light").getAttribute("data-style"),
      "Spotlight",
    );
    assert.equal(
      await p.getByTestId("horizon-right-side-controller").count(),
      0,
    );
    assert.equal(
      await p.evaluate(() =>
        localStorage.getItem("voltgeist_handle_prompt_never_v1"),
      ),
      "1",
    );
    await p.reload();
    await p.waitForTimeout(3000);
    assert.equal(await p.locator("dialog[open]").count(), 0);
    await p.locator("button.vgPortrait img").waitFor();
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
