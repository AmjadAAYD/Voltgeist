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
    await p.goto("http://localhost:1438/");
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
    await p.locator(".vg-account input").waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".vg-wheel").waitFor();
    await click("Continue");
    const input = p.locator(".vg-account input");
    assert.equal(await input.evaluate(el => getComputedStyle(el).cursor), "text");
    await input.fill("a");
    const claim = p.getByText("Claim handle", { exact: true });
    assert(await claim.isDisabled());
    assert.equal(await claim.getAttribute("data-lit"), "true");
    await input.fill("Nova");
    assert(await claim.isEnabled());
    await cap("handle");
    await click("Continue as guest");
    const total = Number((await p.locator(".vg-tip small").innerText()).split("/")[1]);
    assert.equal(total,4);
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
