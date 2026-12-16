import type {RgbEffectKind,RgbHardwareMode} from "../views/studio/studioConfig";
function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return [61, 139, 255];
  const n = parseInt(clean, 16);
  if (!Number.isFinite(n)) return [61, 139, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

export function stripSamples(s:{off:boolean;brightness:number;effect:RgbEffectKind;hardwareMode:RgbHardwareMode;palette:string[];colorHex:string;ambientLeftRgb?:[number,number,number];ambientRightRgb?:[number,number,number]},u:number,side:0|1,tSec:number,curR:number,curG:number,curB:number,curBr:number):[number,number,number,number]{
      const isOff = s.off || s.brightness <= 0 || (s.effect === "none" && s.hardwareMode === "Off");
      if (isOff) return [36, 44, 62, 0.14];

      const pal = (s.palette.length > 0 ? s.palette : [s.colorHex]).map(parseHex);
      let r = curR;
      let g = curG;
      let b = curB;
      let mul = 1.0;

      const activeEffect = s.effect;
      if (activeEffect === "screen_ambient") {
        const src = side === 0 ? s.ambientLeftRgb : s.ambientRightRgb;
        if (src) [r, g, b] = src;
        mul = 0.85 + 0.15 * Math.sin(tSec * 2 + u * 3);
      } else if (activeEffect === "audio_reactive") {
        const idx = (u * pal.length + tSec * 1.4) % pal.length;
        const i0 = Math.floor(idx);
        const i1 = (i0 + 1) % pal.length;
        [r, g, b] = lerpRgb(pal[i0], pal[i1], idx - i0);
        const pulse = 0.45 + 0.55 * Math.abs(Math.sin(tSec * 6.5 - u * 8 + side * 1.5));
        mul = pulse;
      } else if (
        activeEffect === "rainbow_wave" ||
        (activeEffect === "none" && s.hardwareMode === "Rainbow")
      ) {
        [r, g, b] = hsvToRgb((u * 260 + tSec * 120 + side * 90) % 360, 0.92, 1.0);
      } else if (
        activeEffect === "color_fade" ||
        (activeEffect === "none" && s.hardwareMode === "Cycle")
      ) {
        const pos = (tSec * 0.45) % pal.length;
        const i0 = Math.floor(pos);
        const i1 = (i0 + 1) % pal.length;
        [r, g, b] = lerpRgb(pal[i0], pal[i1], pos - i0);
      } else if (activeEffect === "color_jump") {
        const i0 = Math.floor(tSec * 1.6) % pal.length;
        [r, g, b] = pal[i0];
      } else if (
        activeEffect === "moonlight_pulse" ||
        (activeEffect === "none" && s.hardwareMode === "Breathe")
      ) {
        mul = 0.22 + 0.78 * (0.5 + 0.5 * Math.sin(tSec * 2.4));
      } else if (activeEffect === "ember_shimmer") {
        const flicker = 0.55 + 0.45 * Math.sin(tSec * 8 + u * 15 + side * 2);
        [r, g, b] = lerpRgb([255, 48, 0], [255, 196, 20], flicker);
        mul = 0.7 + 0.3 * flicker;
      } else if (activeEffect === "dual_strobe") {
        const phase = Math.floor(tSec * 7) % 2;
        [r, g, b] = pal[phase % pal.length];
        mul = phase === side ? 1.0 : 0.16;
      } else if (
        activeEffect === "trigger_glow" ||
        activeEffect === "stick_heat" ||
        activeEffect === "button_flash"
      ) {
        const wave = 0.45 + 0.55 * Math.sin(u * 10 - tSec * 5.2 + side);
        mul = wave;
      } else if (activeEffect === "idle_sleep_dim") {
        mul = 0.18 + 0.12 * Math.sin(tSec * 1.2);
      }

      const br = Math.max(0.08, Math.min(1.0, curBr)) * mul;
      return [Math.round(r), Math.round(g), Math.round(b), br];
}
export {parseHex};
