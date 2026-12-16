// Exercise the packaged overlay entry point with simulated native snapshots.
const { chromium } = require("playwright"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: 360, height: 286 } }),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (r) => {
      const u = new URL(r.request().url());
      return u.hostname === "localhost"
        ? r.fulfill({ path: path.join(__dirname, "../../dist", u.pathname) })
        : r.abort();
    });
    await p.addInitScript(() => {
      const front = "/controllers/x20_pro/finishes/white/front-full.webp",
        rear = front.replace("front", "rear");
      window.snap = {
        config: {
          enabled: true,
          mode: "full",
          show_stats: true,
          tilt_3d_chassis: true,
          opacity: 1,
          scale: 1,
          show_rear: false,
        },
        slot: {
          slot_index: 1,
          model_id: "x20_pro",
          connected: true,
          display_name: "EasySMX X20 Pro",
          finish_id: "white",
          image_path: front,
          rear_image_path: rear,
          available_finishes: [
            {
              id: "white",
              label: "Frost White",
              front_image: front,
              rear_image: rear,
              swatch_hex: "#E2E8F0",
            },
          ],
          battery_pct: 57,
          polling_hz: 1000,
        },
        input: { connected: true, pressed_buttons: [] },
      };
      window.__TAURI_INTERNALS__ = {
        metadata: {
          currentWindow: { label: "overlay" },
          currentWebview: { label: "overlay" },
        },
        transformCallback: () => 1,
        invoke: async (cmd) =>
          cmd === "get_overlay_live_snapshot"
            ? structuredClone(window.snap)
            : 1,
      };
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
        unregisterListener: () => {},
      };
    });
    await p.goto("http://localhost:1438/overlay.html");
    await p.waitForTimeout(1600);
    const label = await p.locator("body").innerText();
    console.log(label, errors);
    const images = () =>
      p.evaluate(() =>
        Array.from(document.images)
          .filter((i) => i.naturalWidth)
          .map((i) => i.src),
      );
    console.log(await images());
    assert(
      label.includes("X20 Pro") &&
        label.includes("1000 Hz") &&
        label.includes("57%"),
    );
    assert((await images()).some((i) => i.includes("/white/front")));
    // Legacy saved rear settings must not flip the front-only floating HUD.
    await p.evaluate(() => (window.snap.config.show_rear = true));
    await p.waitForTimeout(350);
    assert((await images()).some((i) => i.includes("/white/front")));
    await p.evaluate(() => {
      window.snap.config.mode = "battery_only";
    });
    await p.waitForTimeout(400);
    assert.equal((await images()).length, 0);
    await p.evaluate(() => {
      window.snap.config.mode = "pad_only";
      window.snap.slot.display_name = "EasySMX X20";
      window.snap.slot.model_id = "x20";
      window.snap.slot.image_path = "/controllers/x20/front-full.webp";
      window.snap.slot.available_finishes = [];
    });
    await p.waitForTimeout(750);
    assert((await images()).some((i) => i.includes("/x20/front")));
    // Idle 8BitDo controls must expose the actual photo without synthetic caps.
    await p.evaluate(() => {
      Object.assign(window.snap.slot, {
        model_id: "eightbitdo_ultimate_3mode",
        display_name: "8BitDo Ultimate 3-Mode",
        image_path: "/controllers/eightbitdo_ultimate_3mode/front-full.webp",
      });
    });
    await p.waitForTimeout(700);
    const pixels = () => p.locator("canvas.ctrl3d-canvas").evaluate(c =>
      c.getContext("2d").getImageData(0,0,c.width,c.height).data.some(x => x));
    assert((await images()).some(i=>i.includes("eightbitdo_ultimate_3mode")));
    assert.equal(await pixels(),false);
    await p.evaluate(() => Object.assign(window.snap.input, {pressed_buttons:["A","D-Pad Up"],left_stick_x:.9}));
    await p.waitForTimeout(350);
    assert.equal(await pixels(),true);
    await p.evaluate(() => Object.assign(window.snap.input,{pressed_buttons:[],left_stick_x:0}));
    await p.waitForTimeout(350);
    assert.equal(await pixels(),false);
    assert.deepEqual(errors, []);
    console.log("PASS");
  } finally {
    await b.close();
  }
})();
