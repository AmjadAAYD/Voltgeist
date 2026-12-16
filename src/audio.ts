export type CueName =
  | "nav"
  | "enter"
  | "back"
  | "button"
  | "success"
  | "error"
  | "key"
  | "keyDelete";

const POOLS: Record<CueName, string[]> = {
  button: [
    "/sounds/ui/button-1.wav",
    "/sounds/ui/button-2.wav",
    "/sounds/ui/button-3.wav",
    "/sounds/ui/button-4.wav",
  ],
  nav: [
    "/sounds/ui/nav-next-a.wav",
    "/sounds/ui/nav-next-b.wav",
    "/sounds/ui/nav-next-c.wav",
  ],
  enter: ["/sounds/ui/enter-1.wav", "/sounds/ui/enter-2.wav"],
  back: ["/sounds/ui/back.wav"],
  success: ["/sounds/ui/enter-1.wav", "/sounds/ui/enter-2.wav"],
  error: ["/sounds/ui/back.wav"],
  key: [
    "/sounds/ui/key-1.wav",
    "/sounds/ui/key-2.wav",
    "/sounds/ui/key-3.wav",
    "/sounds/ui/key-4.wav",
  ],
  keyDelete: ["/sounds/ui/key-delete.wav"],
};

const CUE_TARGET_PEAK: Record<CueName, number> = {
  button: 0.46,
  nav: 0.42,
  enter: 0.56,
  back: 0.48,
  success: 0.56,
  error: 0.5,
  key: 0.34,
  keyDelete: 0.36,
};

const MUTE_KEY = "voltgeist_audio_muted";
const VOL_KEY = "voltgeist_audio_volume";

function readInitialMuted(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(MUTE_KEY) === "1";
}

function readInitialVolume(): number {
  if (typeof window === "undefined") return 0.72;
  const raw = window.localStorage.getItem(VOL_KEY);
  if (raw === null) return 0.72;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0.72;
}

let audioMuted = readInitialMuted();
let audioVolume = readInitialVolume();
const lastIndex: Record<string, number> = {};
const bufferCache = new Map<string, { buf: AudioBuffer; peak: number }>();
const loadingUrls = new Set<string>();
let audioCtx: AudioContext | null = null;
let lastKeyMs = 0;
let lastCueMs = 0;
let lastCueName: CueName | null = null;
let listenersInstalled = false;

function measureBufferPeak(buf: AudioBuffer): number {
  let peak = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < data.length; i += 4) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }
  return peak > 0.005 ? peak : 0.25;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function preloadBuffer(src: string): void {
  if (bufferCache.has(src) || loadingUrls.has(src) || typeof fetch === "undefined") return;
  const ctx = getAudioContext();
  if (!ctx) return;
  loadingUrls.add(src);
  void fetch(src)
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error("bad status"))))
    .then((arr) => ctx.decodeAudioData(arr))
    .then((decoded) => {
      bufferCache.set(src, { buf: decoded, peak: measureBufferPeak(decoded) });
    })
    .catch(() => {
      // Ignore audio preload failures in headless or restricted environments
    })
    .finally(() => {
      loadingUrls.delete(src);
    });
}

function warmAllBuffers(): void {
  for (const list of Object.values(POOLS)) {
    for (const src of list) {
      preloadBuffer(src);
    }
  }
}

export function isAudioMuted(): boolean {
  return audioMuted;
}

export function setAudioMuted(muted: boolean): void {
  audioMuted = muted;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  }
}

export function getAudioVolume(): number {
  return audioVolume;
}

export function setAudioVolume(vol: number): void {
  audioVolume = Math.max(0, Math.min(1, vol));
  if (typeof window !== "undefined") {
    window.localStorage.setItem(VOL_KEY, String(audioVolume));
  }
}

function pickFromPool(group: CueName): string {
  const pool = POOLS[group];
  if (pool.length <= 1) return pool[0];
  let idx = Math.floor(Math.random() * pool.length);
  if (lastIndex[group] === idx) {
    idx = (idx + 1) % pool.length;
  }
  lastIndex[group] = idx;
  return pool[idx];
}

function playSynthFallback(ctx: AudioContext, cue: CueName): void {
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const isEnter = cue === "enter" || cue === "success";
    const isBack = cue === "back" || cue === "error";
    const isKey = cue === "key" || cue === "keyDelete";
    const baseFreq = isEnter ? 720 : isBack ? 340 : cue === "nav" ? 560 : isKey ? 640 : 480;
    const endFreq = isEnter ? 980 : isBack ? 240 : baseFreq * 0.88;
    const dur = isEnter ? 0.095 : isBack ? 0.085 : isKey ? 0.032 : 0.055;
    const level = Math.max(0.04, Math.min(0.32, audioVolume * (isKey ? 0.16 : 0.28)));

    osc.type = isEnter ? "triangle" : "sine";
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq), now + dur);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  } catch {
    // Ignore audio errors in headless environments
  }
}

function startBuffer(ctx: AudioContext, entry: { buf: AudioBuffer; peak: number }, cue: CueName): void {
  try {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = entry.buf;
    // Normalize low-level source WAVs so every click/nav/enter cue is crisp and clearly audible.
    const desired = CUE_TARGET_PEAK[cue] * audioVolume;
    const normalizedGain = Math.min(4.2, desired / entry.peak);
    gain.gain.value = normalizedGain;
    source.connect(gain);
    gain.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore audio errors in headless environments
  }
}

export function playCue(cue: CueName): void {
  if (interfaceSilent() || audioMuted || audioVolume <= 0 || typeof window === "undefined") {
    return;
  }
  const now = performance.now();
  if (cue === "key" || cue === "keyDelete") {
    if (now - lastKeyMs < 45) return;
    lastKeyMs = now;
  } else if (lastCueName === cue && now - lastCueMs < 35) {
    return;
  } else {
    lastCueMs = now;
    lastCueName = cue;
  }

  const src = pickFromPool(cue);
  const ctx = getAudioContext();
  if (!ctx) return;

  const entry = bufferCache.get(src);
  const dispatch = () => {
    const cached = bufferCache.get(src);
    if (cached) {
      startBuffer(ctx, cached, cue);
    } else {
      preloadBuffer(src);
      playSynthFallback(ctx, cue);
    }
  };

  if (!entry) {
    preloadBuffer(src);
  }
  if (ctx.state === "suspended") {
    void ctx.resume().then(dispatch).catch(() => {});
  } else {
    dispatch();
  }
}

/**
 * Synthesizes a calm, low-pass warm console wake chord (Cmaj9) using Web Audio.
 * Strictly dark-room gentle with zero sharp transients or impact slams.
 */
export function playConsoleWakeChord(): void {
  if (interfaceSilent() || audioMuted || audioVolume <= 0 || typeof window === "undefined") {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) return;

  const run = () => {
    try {
      const now = ctx.currentTime;
      const master = ctx.createGain();
      const lpf = ctx.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.setValueAtTime(140, now);
      lpf.frequency.exponentialRampToValueAtTime(820, now + 1.45);
      lpf.frequency.exponentialRampToValueAtTime(220, now + 4.05);
      lpf.Q.value = 0.72;

      const peakGain = Math.max(0.03, Math.min(0.22, audioVolume * 0.26));
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(peakGain, now + 0.95);
      master.gain.exponentialRampToValueAtTime(peakGain * 0.56, now + 2.45);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 4.15);

      lpf.connect(master);
      master.connect(ctx.destination);

      const voices = [
        { freq: 65.41, gain: 0.34, detune: -2.0 },
        { freq: 98.0, gain: 0.26, detune: 1.8 },
        { freq: 146.83, gain: 0.14, detune: -1.5 },
        { freq: 164.81, gain: 0.13, detune: 1.4 },
        { freq: 196.0, gain: 0.11, detune: -1.2 },
      ];

      voices.forEach((v, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(v.freq, now);
        osc.detune.setValueAtTime(v.detune, now);
        g.gain.setValueAtTime(v.gain, now);
        osc.connect(g);
        g.connect(lpf);
        osc.start(now + i * 0.055);
        osc.stop(now + 4.2);
      });
    } catch {
      // Ignore autoplay restrictions or headless audio errors
    }
  };

  if (ctx.state === "suspended") {
    void ctx.resume().then(run).catch(() => {});
  } else {
    run();
  }
}

/**
 * Installs global zero-lag Web Audio tactile feedback on buttons, tabs, switches, and inputs.
 */
export function installGlobalConsoleFeedback(): () => void {
  if (typeof window === "undefined" || listenersInstalled) return () => {};
  listenersInstalled = true;

  const warmTimer = window.setTimeout(warmAllBuffers, 350);

  const unlockAndWarm = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    warmAllBuffers();
  };

  const onClick = (ev: MouseEvent) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest("button, [role='tab'], [role='switch']") as HTMLElement | null;
    if (!btn || (btn as HTMLButtonElement).disabled) return;
    const explicit = btn.dataset.cue as CueName | "none" | undefined;
    if (explicit === "none") return;
    if (explicit) {
      playCue(explicit);
      return;
    }
    const role = btn.getAttribute("role");
    if (role === "tab") playCue("nav");
    else playCue("button");
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    unlockAndWarm();
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    const isInput =
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable;
    if (!isInput) return;
    if (ev.key === "Backspace" || ev.key === "Delete") {
      playCue("keyDelete");
    } else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      playCue("key");
    }
  };

  window.addEventListener("pointerdown", unlockAndWarm, { capture: true, passive: true });
  window.addEventListener("click", onClick, true);
  window.addEventListener("keydown", onKeyDown, true);
  return () => {
    listenersInstalled = false;
    window.clearTimeout(warmTimer);
    window.removeEventListener("pointerdown", unlockAndWarm, true);
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("keydown", onKeyDown, true);
  };
}

function interfaceSilent(){return true}
