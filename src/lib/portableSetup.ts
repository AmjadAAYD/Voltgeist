import { CURVE_PRESETS, type StudioConfigState } from "../views/studio/studioConfig";

// Import only the fields in the portable v2 format. Never enable input routing
// or replace device banks, macros or local snapshots from a shared text file.
export function readSetup(text: string, model: string, current: StudioConfigState): StudioConfigState {
  if (text.length > 65536) throw Error("Setup exceeds 64 KB.");
  const data = JSON.parse(text);
  if (data?.schema !== "voltgeist-setup-v2" || data.model !== model)
    throw Error("Choose a Voltgeist v2 setup for this controller.");
  function check(ok: boolean) {
    if (!ok) throw Error("A setting is invalid. No changes were made.");
  }
  function number(v: number, lo = 0, hi = 100) {
    check(Number.isFinite(v) && v >= lo && v <= hi);
    return v;
  }
  const curves = structuredClone(current.curves);
  for (const id of Object.keys(curves) as (keyof typeof curves)[]) {
    const c = data.curves[id],
      dest = curves[id];
    check(Object.hasOwn(CURVE_PRESETS, c.preset) && typeof c.preset === "string");
    check(
      ["radial", "axial", "hybrid"].includes(c.deadzoneShape) &&
        ["off", "four_way", "eight_way"].includes(c.angleSnap),
    );
    check(typeof c.invertX === "boolean" && typeof c.invertY === "boolean");
    check(Array.isArray(c.splineNodes) && c.splineNodes.length <= 32);
    for (const k of [
      "p1x",
      "p1y",
      "p2x",
      "p2y",
      "innerDeadzone",
      "outerFull",
      "antiDeadzone",
      "maxCap",
      "antiDeadzoneAxial",
      "gateMorph",
      "smoothing",
      "sniperScale",
      "autoSprintThreshold",
      "dualStageThreshold",
    ] as const)
      dest[k] = number(c[k]);
    Object.assign(dest, {
      preset: c.preset,
      deadzoneShape: c.deadzoneShape,
      angleSnap: c.angleSnap,
      invertX: c.invertX,
      invertY: c.invertY,
      rotationDeg: number(c.rotationDeg, -180, 180),
      splineNodes: c.splineNodes.map((pt: { x: number; y: number }) => ({
        x: number(pt.x, 0, 1),
        y: number(pt.y, 0, 1),
      })),
    });
  }
  const { lt, rt } = data.triggerStopLevel,
    { mode, masterIntensity } = data.vibration,
    { brightness, effect, colorHex } = data.rgb;
  for (const level of [lt, rt]) check(["Full", "Medium", "Hair"].includes(level));
  check(
    ["Auto Hybrid", "Music & Vocals", "FPS & Action", "Racing & Drift", "RPG & Melee", "Cinema & Film"].includes(
      mode,
    ),
  );
  check(
    [
      "none",
      "screen_ambient",
      "audio_reactive",
      "rainbow_wave",
      "color_fade",
      "color_jump",
      "moonlight_pulse",
      "ember_shimmer",
      "dual_strobe",
      "trigger_glow",
      "stick_heat",
      "button_flash",
      "idle_sleep_dim",
    ].includes(effect),
  );
  check(typeof colorHex === "string" && /^#[0-9a-f]{6}$/i.test(colorHex));
  return {
    ...current,
    curves,
    triggerStopLevel: { lt, rt },
    vibration: { ...current.vibration, mode, masterIntensity: number(masterIntensity) },
    rgb: { ...current.rgb, colorHex, effect, brightness: number(brightness) },
  };
}
