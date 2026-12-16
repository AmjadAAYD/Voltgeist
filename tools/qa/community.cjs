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
    });
    await p.goto("http://localhost:1438/");
    await p.locator("dialog[open]").waitFor({ timeout: 20000 });
    await click("Continue");
    await p.getByLabel("Handle", { exact: true }).fill("SampleGuest");
    await click("Claim handle");
    await p.getByTestId("tour-spotlight").waitFor();
    await click("End tour");
    await p.getByTestId("ps5-nav-community").click();
    await p.getByTestId("community-tab-chat").click();
    const box = p.getByPlaceholder("Message general...");
    await box.fill("One offline test message");
    await p.getByText("Send", { exact: true }).click();
    await p.getByText("One offline test message", { exact: true }).waitFor();
    assert.equal(await p.getByTestId("workshop-admin").count(), 0);
    await click("Delete");
    await click("Cancel");
    assert.equal(
      await p.getByText("One offline test message", { exact: true }).count(),
      1,
    );
    await click("Delete");
    await click("Delete for everyone");
    assert.equal(
      await p.getByText("One offline test message", { exact: true }).count(),
      0,
    );
    await box.fill("One offline test message");
    await p.getByText("Send", { exact: true }).click();
    await p.waitForTimeout(300);
    assert.equal(
      await p.getByText("One offline test message", { exact: true }).count(),
      0,
    );
    await p.evaluate(() =>
      localStorage.setItem(
        "voltgeist_cached_identity",
        JSON.stringify({
          handle: "Spoof",
          uid: "fake",
          role_label: "Verified Owner",
          badges: [],
        }),
      ),
    );
    await p.reload();
    await p.getByTestId("ps5-nav-community").click();
    await p.getByTestId("community-tab-chat").click();
    await p.waitForTimeout(600);
    assert.equal(await p.getByTestId("workshop-admin").count(), 0);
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
