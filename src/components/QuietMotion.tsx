import { useState, useEffect } from "react";
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import "./quiet-motion.css";

import { LIVING_WORLDS, type LivingWorldId } from "../lib/livingShader";
import { useAmbientSettings, type AmbientEngineSettings } from "../lib/ambientEngine";
import { CursorPreference } from "./CursorPreference";
const styles = {
  Spotlight: "A soft pool of light travels across the screen.",
  "Silver tide": "A fine silver crest rises along the lower edge.",
  "Soft prism": "Slender reflections slowly fan apart.",
  Dawn: "Warm light lifts from the horizon.",
  Satin: "Two folds of light roll across graphite.",
  Eclipse: "A dark disc drifts through a silver halo.",
  "North light": "A cool curtain ripples along the top.",
  Glide: "A single reflection crosses the glass.",
  Mist: "Soft clouds pass each other in the distance.",
  Beacon: "A narrow beam pivots above the screen.",
  Still: "A stationary background with no moving light.",
  Original: "Uses the existing ambient motion settings.",
};
type Style = keyof typeof styles;
const presets = Object.keys(styles) as Style[];
const defaultStyle: Style = "Still";
function useDashboard() {
  const key = "voltgeist.motion.games";
  const read = () => {
    const raw = localStorage.getItem(key);
    const strength = Number(localStorage.getItem(key + ".strength") ?? 70);
    return {
      scene: presets.find((p) => p === raw) ?? defaultStyle,
      strength: Number.isFinite(strength)
        ? Math.max(0, Math.min(100, strength))
        : 70,
    };
  };
  const [value, set] = useState(read);
  useEffect(() => {
    const sync = () => set(read());
    sync();
    window.addEventListener(key, sync);
    return () => window.removeEventListener(key, sync);
  }, [key]);
  const update = (scene: Style, strength = value.strength) => {
    localStorage.setItem(key, scene);
    localStorage.setItem(key + ".strength", String(strength));
    window.dispatchEvent(new Event(key));
  };
  return [value, update] as const;
}
// Keep the old Studio renderer and its global preferences intact. The
// dashboard-style presets stored in 0.30 never apply to this selection.
type StudioChoice = LivingWorldId | "original" | "still";
const studioKey = "voltgeist.studio.world";
const choices: {id: StudioChoice; name: string; tagline: string}[] = [
  {id:"original", name:"Original", tagline:"Follow your existing atmosphere settings."},
  ...LIVING_WORLDS,
  {id:"still", name:"Still", tagline:"Keep the controller colors without motion."},
];

function useStudioWorld() {
  const read = () => choices.find(w => w.id === localStorage.getItem(studioKey)) ?? choices[choices.length-1];
  const [world, setWorld] = useState(read);
  useEffect(() => {
    const sync = () => setWorld(read());
    window.addEventListener(studioKey, sync);
    sync();
    return () => window.removeEventListener(studioKey, sync);
  }, []);
  const set = (id: StudioChoice) => {
    localStorage.setItem(studioKey, id);
    window.dispatchEvent(new Event(studioKey));
  };
  return [world, set] as const;
}

function resolveWorld(base: AmbientEngineSettings, id: StudioChoice): AmbientEngineSettings {
  if (id === "original") return base;
  if (id === "still") return {...base, livingMode:"still"};
  return {...base, livingMode:"fixed", livingWorldId:id};
}

export function useQuietMotion(scope?: "games" | "studio") {
  const [dashboard] = useDashboard();
  const [world] = useStudioWorld();
  const [ambient] = useAmbientSettings();
  return {
    scene: scope === "games" ? dashboard.scene : "Original" as const,
    strength: dashboard.strength,
    ambientSettings: scope === "studio" ? resolveWorld(ambient, world.id) : ambient,
  };
}

function StudioChoicePanel() {
  const [world, set] = useStudioWorld();
  const [ambient] = useAmbientSettings();
  const resolved = resolveWorld(ambient, world.id);
  const id = resolved.livingMode === "fixed" ? resolved.livingWorldId
    : LIVING_WORLDS[resolved.livingSeed % LIVING_WORLDS.length].id;
  const step = (n:number) => set(choices[(choices.indexOf(world)+choices.length+n)%choices.length].id);
  return (
    <section className="vg-motion-choice" aria-label="Studio animation settings">
      <header>
        <label htmlFor="motion-studio">Studio animation</label>
        <button type="button" aria-label="Reset Studio animation" title="Restore original Studio" onClick={() => set("original")}><RotateCcw size={14}/></button>
      </header>
      <div className="vg-motion-sample" aria-hidden="true">
        {resolved.livingMode !== "still" && (
          <div className={"hz-living-atmo full-stage world-" + id}>
            {[1,2,3].map(n => <div key={n} className={"hz-atmo-layer hz-atmo-layer-"+n}/>)}
          </div>
        )}
      </div>
      <div className="vg-motion-line">
        <button type="button" aria-label="Previous Studio animation" onClick={() => step(-1)}><ChevronLeft size={17}/></button>
        <select id="motion-studio" value={world.id} onChange={e => set(e.target.value as StudioChoice)}>
          {choices.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <button type="button" aria-label="Next Studio animation" onClick={() => step(1)}><ChevronRight size={17}/></button>
      </div>
      <p>{world.tagline}</p>
      <div className="vg-motion-level">Uses your controller’s accent color</div>
    </section>
  );
}

function DashboardChoice() {
  const [{ scene, strength }, set] = useDashboard();
  const title = "Dashboard animation";
  const prev = (n: number) =>
    set(
      presets[(presets.indexOf(scene) + presets.length + n) % presets.length],
    );
  const special = scene === "Original" || scene === "Still";
  return (
    <section className="vg-motion-choice" aria-label={title + " settings"}>
      <header>
        <label htmlFor="motion-games">{title}</label>
        <button
          type="button"
          title={"Reset " + title}
          aria-label={"Reset " + title}
          onClick={() => set(defaultStyle, 70)}
        >
          <RotateCcw size={14} />
        </button>
      </header>
      <div className="vg-motion-sample">
        {scene === "Original" ? (
          <span>Original</span>
        ) : (
          <QuietLight preview scene={scene} strength={strength} />
        )}
      </div>
      <div className="vg-motion-line">
        <button
          type="button"
          aria-label={"Previous " + title}
          onClick={() => prev(-1)}
        >
          <ChevronLeft size={17} />
        </button>
        <select
          id="motion-games"
          aria-label={title}
          value={scene}
          onChange={(e) => set(e.target.value as Style)}
        >
          {presets.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <button
          type="button"
          aria-label={"Next " + title}
          onClick={() => prev(1)}
        >
          <ChevronRight size={17} />
        </button>
      </div>
      <p>{styles[scene]}</p>
      <label className="vg-motion-level">
        Intensity
        <input
          type="range"
          aria-label={title + " intensity"}
          min={0}
          max={100}
          step={5}
          disabled={special}
          value={strength}
          onChange={(e) => set(scene, e.target.valueAsNumber)}
        />
        <output>{special ? "Off" : strength + "%"}</output>
      </label>
    </section>
  );
}
export function MotionPreferences() {
  return (
    <>
      <div className="vg-motion-pair">
        <DashboardChoice />
        <StudioChoicePanel />
      </div>
      <CursorPreference />
    </>
  );
}
export function QuietLight({
  scene,
  strength,
  preview = false,
}: {
  scene: Style;
  strength: number;
  preview?: boolean;
}) {
  return (
    <div
      data-testid={preview ? "motion-preview" : "quiet-light"}
      key={scene}
      className="quiet-light"
      aria-hidden="true"
      data-style={scene}
      data-still={scene === "Still" || strength === 0}
      style={{ opacity: strength / 100 }}
    >
      <div />
      <div />
    </div>
  );
}
