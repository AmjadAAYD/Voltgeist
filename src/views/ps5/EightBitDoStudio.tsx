import {liveLighting} from "../../components/LiveController";
import { linux } from "../../lib/platform";
import { useEffect, useState } from "react";
import {
  backend,
  type ControllerModelId,
  type EightBitDoHidProbeReport,
  type EightBitDoProfilePatch, type DeviceTuning,
  type EightBitDoProfileSummary,
} from "../../bridge";

const keys = [
  "A",
  "B",
  "X",
  "Y",
  "LB",
  "RB",
  "LT",
  "RT",
  "L3",
  "R3",
  "View",
  "Menu",
  "Up",
  "Right",
  "Down",
  "Left",
  "Release",
];

// Verified 8BitDo V1/V2 button bitmask values (8BitDoAdvance.dll / BasicAdvanceUIData)
const V1_KEY_CODE: Record<string, number> = {
  Menu: 0x0001, // Start
  L3: 0x0002,
  R3: 0x0004,
  View: 0x0008, // Select
  X: 0x0010,
  Y: 0x0020,
  Right: 0x0040,
  Left: 0x0080,
  Down: 0x0100,
  Up: 0x0200,
  LB: 0x0400,
  RB: 0x0800,
  B: 0x1000,
  A: 0x2000,
  LT: 0x4000,
  RT: 0x8000,
  Release: 0x0000,
};

const V1_MACRO_TRIGGERS: { label: string; code: number }[] = [
  { label: "P1 (Back Paddle)", code: 0x02000000 },
  { label: "P2 (Back Paddle)", code: 0x04000000 },
  { label: "Star / Share", code: 0x00010000 },
  { label: "L3", code: 0x0002 },
  { label: "R3", code: 0x0004 },
  { label: "View / Select", code: 0x0008 },
  { label: "Menu / Start", code: 0x0001 },
];

const LED_THEMES: { id: number; label: string }[] = [
  { id: 2, label: "Dynamic" },
  { id: 3, label: "Hotwheel" },
  { id: 4, label: "Custom Fire Ring" },
  { id: 5, label: "Off" },
];

type Step = { key: string; ms: number };
type Draft = {
  tuning?: DeviceTuning;
  assignments?:Record<number,number>;
  readMap?:number[];
  colors: string[];
  sequences: Step[][];
  stickRange: [number, number, number, number];
  triggerRange: [number, number, number, number];
  rumble: [number, number];
};

function blank(): Draft {
  return {
    colors: Array.from({ length: 24 }, (_, i) => (i < 12 ? "#38bdf8" : "#818cf8")),
    sequences: [[], [], [], []],
    stickRange: [4, 124, 4, 124],
    triggerRange: [4, 250, 4, 250],
    rumble: [0.8, 0.8],
  };
}

function valid(data: unknown): data is Draft[] {
  return (
    Array.isArray(data) &&
    data.length === 3 &&
    data.every(
      (d: Draft) =>
        Array.isArray(d?.colors) &&
        d.colors.length === 24 &&
        d.colors.every((c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c)) &&
        Array.isArray(d.sequences) &&
        d.sequences.length === 4 &&
        d.sequences.every(
          (s) =>
            Array.isArray(s) &&
            s.length <= 18 &&
            s.every(
              (t) =>
                keys.includes(t?.key) &&
                Number.isInteger(t.ms) &&
                t.ms >= 10 &&
                t.ms <= 5000,
            ),
        ),
    )
  );
}

function normalizeDraft(d: Partial<Draft>): Draft {
  const b = blank();
  return {
    tuning:d.tuning,assignments:d.assignments,readMap:d.readMap,
    colors: Array.isArray(d.colors) && d.colors.length === 24 ? d.colors : b.colors,
    sequences: Array.isArray(d.sequences) && d.sequences.length === 4 ? d.sequences : b.sequences,
    stickRange:
      Array.isArray(d.stickRange) && d.stickRange.length === 4
        ? (d.stickRange as [number, number, number, number])
        : b.stickRange,
    triggerRange:
      Array.isArray(d.triggerRange) && d.triggerRange.length === 4
        ? (d.triggerRange as [number, number, number, number])
        : b.triggerRange,
    rumble:
      Array.isArray(d.rumble) && d.rumble.length === 2
        ? (d.rumble as [number, number])
        : b.rumble,
  };
}

function hexToU32(hex: string): number {
  const parsed = Number.parseInt(hex.replace("#", ""), 16);
  return Number.isFinite(parsed) ? parsed & 0xffffff : 0x38bdf8;
}

function u32ToHex(val: number): string {
  return "#" + (val & 0xffffff).toString(16).padStart(6, "0");
}

const row = { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" as const };

function Editor({
  model,
  ring,
  nativeSupported,
  onHardwareSync,
}: {
  model: ControllerModelId;
  ring: boolean;
  nativeSupported: boolean;
  onHardwareSync: (summary: EightBitDoProfileSummary, msg: string) => void;
}) {
  const storage = "voltgeist.8bitdo.drafts.v1." + model;
  const [profiles, setProfiles] = useState<Draft[]>(() => {
    try {
      const data = JSON.parse(localStorage.getItem(storage) || "null");
      if (valid(data)) return data.map(normalizeDraft);
    } catch {
      /* Keep invalid saved data intact until a new edit. */
    }
    return [blank(), blank(), blank()];
  });
  const [ble,setBle]=useState(false);
  const [notice, msg] = useState("");
  const [bank, select] = useState(0);
  const [led, pick] = useState(0);
  const [sequence, choose] = useState(0);
  const [playing, play] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [ledTheme, setLedTheme] = useState<number>(4);
  const [macroTrigger, setMacroTrigger] = useState<number>(0x02000000);

  const profile = profiles[bank];
  const steps = profile.sequences[sequence];
  useEffect(()=>{
    if(ring)liveLighting(model,{level:100,mode:ledTheme===2?"Dynamic":ledTheme===3?"Hotwheel":ledTheme===5?"Off":"Solid",colors:Object.fromEntries(profile.colors.map((c,i)=>["r"+i,c]))});
  },[ring,model,profile.colors,ledTheme]);

  useEffect(() => {
    if (playing < 0) return;
    const id = window.setTimeout(
      () => play(playing + 1 >= steps.length ? -1 : playing + 1),
      steps[playing]?.ms ?? 0,
    );
    return () => window.clearTimeout(id);
  }, [playing, steps]);

  function save(data: Draft[]) {
    play(-1);
    if (!valid(data)) {
      msg("Invalid draft. No changes saved.");
      return;
    }
    setProfiles(data);
    try {
      localStorage.setItem(storage, JSON.stringify(data));
      msg("Saved locally");
    } catch {
      msg("Storage unavailable. Export before closing.");
    }
  }

  function edit(patch: Partial<Draft>) {
    save(profiles.map((p, i) => (i === bank ? { ...p, ...patch } : p)));
  }

  function setSteps(list: Step[]) {
    edit({ sequences: profile.sequences.map((s, i) => (i === sequence ? list : s)) });
  }

  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ model, version: 1, profiles }, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = model + "-drafts.json";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  async function load(file: File) {
    try {
      if (file.size > 65536) throw Error();
      const doc = JSON.parse(await file.text());
      if (doc.version !== 1 || doc.model !== model || !valid(doc.profiles)) throw Error();
      if (window.confirm("Replace the three local drafts for this model?")) {
        save(doc.profiles.map(normalizeDraft));
      }
    } catch {
      msg("Choose a Voltgeist draft file for this model.");
    }
  }

  async function readFromHardware() {
    setBusy(true);
    msg(ble?"Reading Bluetooth profile…":"Reading onboard profile over native HID...");
    try {
      const readout = ble ? {profile:await backend.eightBitDoBluetooth(model,null),pid:0,led_theme:null,firmware:null,battery_pct:null} : await backend.eightBitDoReadProfile(model);
      if (typeof readout.led_theme === "number") setLedTheme(readout.led_theme);
      const next = profiles.map((existing, idx) => {
        const slot = readout.profile.slots[idx];
        if (!slot) return existing;
        const stickValid =
          slot.stick_range[0] < slot.stick_range[1] &&
          slot.stick_range[2] < slot.stick_range[3] &&
          slot.stick_range.every((v) => v <= 128);
        const trigValid =
          slot.trigger_range[0] < slot.trigger_range[1] &&
          slot.trigger_range[2] < slot.trigger_range[3];
        return {
          ...existing, tuning:slot.tuning,readMap:slot.remaps,assignments:{},
          colors:
            slot.palette_rgb && slot.palette_rgb.length === 24
              ? slot.palette_rgb.map(u32ToHex)
              : existing.colors,
          stickRange: stickValid ? slot.stick_range : existing.stickRange,
          triggerRange: trigValid ? slot.trigger_range : existing.triggerRange,
          rumble: [
            Math.max(0, Math.min(1, slot.rumble[0])),
            Math.max(0, Math.min(1, slot.rumble[1])),
          ] as [number, number],
        };
      });
      setProfiles(next);
      if (readout.profile.active_slot < 3) select(readout.profile.active_slot);
      const text = ble?"Read Bluetooth profile":`Read ${readout.profile.record_size} bytes from PID 0x${readout.pid
        .toString(16)
        .toUpperCase()
        .padStart(4, "0")}${readout.firmware ? ` (${readout.firmware})` : ""}${
        readout.battery_pct !== null ? ` · Battery ${readout.battery_pct}%` : ""
      }.`;
      msg(text);
      onHardwareSync(readout.profile, text);
    } catch (err) {
      msg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const tuning=profile.tuning??{};
  const tune=(values:DeviceTuning)=>edit({tuning:{...tuning,...values}});
  const [source,setSource]=useState(0);
  const inputs=["A","B","X","Y","LB","RB","LT","RT","L3","R3","View","Menu","Star","Home","Up","Down","Left","Right","P1","P2",...(ring?["L4","R4"]:[])];
  const outputs:Record<string,number>={...V1_KEY_CODE,Home:0x20000,Star:0x400000,P1:0x2000000,P2:0x4000000};
  if(ring)Object.assign(outputs,{L4:0x200000,R4:0x40000000});
  const assigned=profile.assignments?.[source]??profile.readMap?.[source];
  const motion=tuning.motion??[0,32768,1,10,40];
  const dynamic=tuning.dynamic??[0x38bdf8,0x100020];
  const wheel=tuning.hotwheel??[0xff8800,0x440000,7];
  async function applyToHardware(preview=false) {
    setBusy(true);
    msg(preview?"Checking profile locally…":"Writing and verifying onboard profile…");
    try {
      const patch: EightBitDoProfilePatch = {
        slot_index: bank,
        tuning,remaps:Object.entries(profile.assignments??{}).map(([k,v])=>[Number(k),v]),
        active_slot: bank,
        stick_range: profile.stickRange,
        trigger_range: profile.triggerRange,
        rumble: profile.rumble,
      };
      if (ring) {
        patch.palette_rgb = profile.colors.map(hexToU32);
      } else if (steps.length > 0) {
        patch.macro_v1 = {
          bank: sequence,
          trigger: macroTrigger,
          steps: steps.map((s) => [
            s.ms,
            V1_KEY_CODE[s.key] ?? 0,
            s.key === "Release" ? 0 : 1,
          ]),
        };
      }
      if(preview){
        const result=await backend.eightBitDoPreview(model,patch);
        msg("Offline check passed · "+result.record_size+" bytes · "+result.slots[bank].remaps.length+" inputs · No device write");
        return;
      }
      if(ble){
        const result=await backend.eightBitDoBluetooth(model,patch);
        msg("Bluetooth profile written and verified");onHardwareSync(result,"Bluetooth readback verified");return;
      }
      const report = await backend.eightBitDoWriteProfile(model, patch);
      msg(report.summary);
      onHardwareSync(report.profile, report.summary);
    } catch (err) {
      msg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function applyLedTheme(themeId: number) {
    setLedTheme(themeId);
    setBusy(true);
    try {
      const res = await backend.eightBitDoSetLedTheme(themeId);
      msg(res);
    } catch (err) {
      msg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 14, marginTop: 14 }}>
      <div style={row}>
        {[0, 1, 2].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={bank === n}
            onClick={() => {
              play(-1);
              select(n);
            }}
            className={bank === n ? "ps5-chip-active" : "ps5-chip"}
          >
            Bank {n + 1}
          </button>
        ))}
        <div style={{ flex: 1 }} />
        {nativeSupported && (
          <>
            <button
              type="button"
              data-testid="eightbitdo-read-hid"
              className="ps5-chip"
              disabled={busy}
              onClick={() => void readFromHardware()}
            >
              Read from Controller
            </button>
            <button
              type="button"
              data-testid="eightbitdo-apply-hid"
              className="ps5-chip-active"
              disabled={busy}
              onClick={() => void applyToHardware()}
            >
              Apply and verify
            </button>
          </>
        )}
        <button type="button" className="ps5-chip" onClick={download}>
          Export JSON
        </button>
        <button
          type="button"
          className="ps5-chip"
          onClick={() => document.getElementById("eight-import")?.click()}
        >
          Import JSON
        </button>
        <input
          id="eight-import"
          type="file"
          accept=".json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void load(f);
          }}
        />
      </div>

      {notice&&<small role="status" style={{ color: "#93c5fd" }}>{notice}</small>}
      {nativeSupported&&<section className="deviceTune">
        <label>Profile name<input maxLength={16} value={tuning.name??""} placeholder={"Profile "+(bank+1)} onChange={e=>tune({name:e.target.value})}/></label>
        <label>Physical button<select value={source} onChange={e=>setSource(+e.target.value)}>{inputs.map((k,i)=><option key={k} value={i}>{k}</option>)}</select></label>
        <label>Send as<select value={assigned??""} onChange={e=>{const next={...profile.assignments};if(e.target.value==="")delete next[source];else next[source]=+e.target.value;edit({assignments:next})}}>
          <option value="">Keep onboard mapping</option>
          {assigned!=null&&!Object.values(outputs).includes(assigned)&&<option value={assigned}>Custom</option>}
          {Object.entries(outputs).map(([k,v])=><option value={v} key={k}>{k==="Release"?"Disabled":k}</option>)}
        </select></label>
        <button className="ps5-chip" type="button" disabled={busy} onClick={()=>void applyToHardware(true)}>Check offline</button>
        {(model==="eightbitdo_ultimate_bt"||model==="eightbitdo_pro_2")&&<label>Profile connection<select value={ble?"ble":"usb"} disabled={busy} onChange={e=>setBle(e.target.value==="ble")}><option value="usb">USB / receiver</option><option value="ble">Bluetooth LE · Windows</option></select></label>}
        {!ring&&!ble&&<details><summary>Connection, rumble and calibration</summary>
          <p>Connect only this controller. Centre both sticks before calibration. Rotate both fully before saving.</p>
          <div>{[["connect","Enter configuration"],["exit","Return to game mode"],["rumble","Test rumble · 1 s"],["center","Start calibration"],["save","Save calibration"]].filter(([id])=>model!=="eightbitdo_pro_2"||!["connect","exit"].includes(id)).map(([id,label])=>
            <button type="button" key={id} disabled={busy} className="ps5-chip" onClick={async()=>{
              setBusy(true);
              try{msg(await backend.eightBitDoControl(model,id,profile.rumble.map(n=>Math.round(n*255))))}
              catch(error){msg(String(error))}finally{setBusy(false)}
            }}>{label}</button>)}</div>
        </details>}
        <details><summary>Stick and trigger options</summary><div>
          {(["Invert left X","Invert left Y","Invert right X","Invert right Y","Swap sticks","Swap triggers","Swap left stick and D-pad","Trigger rumble","Four-way D-pad"]).map((label,i)=>{
            const mask=[1,2,4,8,16,128,256,32768,8192][i];
            return <label key={label}><input type="checkbox" checked={!!((tuning.features??0)&mask)} onChange={()=>tune({features:(tuning.features??0)^mask})}/>{label}</label>
          })}
        </div></details>
        {ring&&<><details><summary>Motion aiming</summary><div>
          <label>Output<select value={motion[0]} onChange={e=>tune({motion:[+e.target.value,motion[1],motion[2],motion[3],motion[4]]})}><option value={0}>Off</option><option value={1}>Right stick</option><option value={2}>Left stick</option></select></label>
          <label>Activate with<select value={motion[1]} onChange={e=>tune({motion:[motion[0],+e.target.value,motion[2],motion[3],motion[4]]})}>{["LT","RT","LB","RB","L3","R3"].map(k=><option key={k} value={outputs[k]}>{k}</option>)}</select></label>
          <label>Behavior<select value={motion[2]} onChange={e=>tune({motion:[motion[0],motion[1],+e.target.value,motion[3],motion[4]]})}><option value={1}>Hold</option><option value={2}>Toggle</option></select></label>
          <label>Sensitivity · {motion[3]}<input type="range" min={1} max={10} value={motion[3]} onChange={e=>tune({motion:[motion[0],motion[1],motion[2],+e.target.value,motion[4]]})}/></label>
          <label>Dead compensation · {motion[4]}%<input type="range" min={0} max={100} value={motion[4]} onChange={e=>tune({motion:[motion[0],motion[1],motion[2],motion[3],+e.target.value]})}/></label>
        </div></details>
        <details><summary>Dynamic and Hotwheel colours</summary><div>
          {[0,1].map(i=><label key={i}>Dynamic {i?"background":"foreground"}<input type="color" value={u32ToHex(dynamic[i])} onChange={e=>{const d:[number,number]=[...dynamic];d[i]=hexToU32(e.target.value);tune({dynamic:d})}}/></label>)}
          {[0,1].map(i=><label key={i}>Hotwheel {i?"background":"foreground"}<input type="color" value={u32ToHex(wheel[i])} onChange={e=>{const w:[number,number,number]=[...wheel];w[i]=hexToU32(e.target.value);tune({hotwheel:w})}}/></label>)}
          <label>Hotwheel speed · {wheel[2]}<input type="range" min={1} max={15} value={wheel[2]} onChange={e=>tune({hotwheel:[wheel[0],wheel[1],+e.target.value]})}/></label>
        </div></details></>}
      </section>}
      {/* Stick Deadzones, Trigger Ranges & Dual Rumble */}
      <div
        style={{
          display: "grid",
          gap: 12,
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          padding: 12,
          borderRadius: 12,
          background: "rgba(255,255,255,0.03)",
          border: "1px solid rgba(255,255,255,0.08)",
        }}
      >
        <div style={{ display: "grid", gap: 6 }}>
          <strong style={{ fontSize: 12 }}>Stick Inner Deadzone (0..40)</strong>
          <label style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>Left Stick: {profile.stickRange[0]}</span>
            <input
              type="range"
              min={0}
              max={40}
              value={profile.stickRange[0]}
              onChange={(e) => {
                const v = Number(e.target.value);
                edit({
                  stickRange: [
                    v,
                    Math.max(v + 8, profile.stickRange[1]),
                    profile.stickRange[2],
                    profile.stickRange[3],
                  ],
                });
              }}
            />
          </label>
          <label style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>Right Stick: {profile.stickRange[2]}</span>
            <input
              type="range"
              min={0}
              max={40}
              value={profile.stickRange[2]}
              onChange={(e) => {
                const v = Number(e.target.value);
                edit({
                  stickRange: [
                    profile.stickRange[0],
                    profile.stickRange[1],
                    v,
                    Math.max(v + 8, profile.stickRange[3]),
                  ],
                });
              }}
            />
          </label>
        </div>

        <div style={{ display: "grid", gap: 6 }}>
          <strong style={{ fontSize: 12 }}>Trigger Active Range (0..255)</strong>
          <label style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>LT Start: {profile.triggerRange[0]}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={profile.triggerRange[0]}
              onChange={(e) => {
                const v = Number(e.target.value);
                edit({
                  triggerRange: [
                    v,
                    Math.max(v + 16, profile.triggerRange[1]),
                    profile.triggerRange[2],
                    profile.triggerRange[3],
                  ],
                });
              }}
            />
          </label>
          <label style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>RT Start: {profile.triggerRange[2]}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={profile.triggerRange[2]}
              onChange={(e) => {
                const v = Number(e.target.value);
                edit({
                  triggerRange: [
                    profile.triggerRange[0],
                    profile.triggerRange[1],
                    v,
                    Math.max(v + 16, profile.triggerRange[3]),
                  ],
                });
              }}
            />
          </label>
        </div>

        <div style={{ display: "grid", gap: 6 }}>
          <strong style={{ fontSize: 12 }}>Onboard Rumble Motors</strong>
          <label style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>Left Motor: {Math.round(profile.rumble[0] * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(profile.rumble[0] * 100)}
              onChange={(e) =>
                edit({ rumble: [Number(e.target.value) / 100, profile.rumble[1]] })
              }
            />
          </label>
          <label style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>Right Motor: {Math.round(profile.rumble[1] * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(profile.rumble[1] * 100)}
              onChange={(e) =>
                edit({ rumble: [profile.rumble[0], Number(e.target.value) / 100] })
              }
            />
          </label>
        </div>
      </div>

      {ring ? (
        <div style={{ display: "grid", gap: 14 }}>
          <div style={row}>
            <strong style={{ fontSize: 12 }}>Fire Ring Theme:</strong>
            {LED_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                disabled={busy}
                className={ledTheme === t.id ? "ps5-chip-active" : "ps5-chip"}
                onClick={() => void applyLedTheme(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div style={{ ...row, gap: 24 }}>
            {[0, 1].map((side) => (
              <div
                key={side}
                style={{
                  width: 144,
                  height: 144,
                  position: "relative",
                  display: "grid",
                  placeItems: "center",
                  borderRadius: "50%",
                  background: "#11151f",
                }}
              >
                <strong>{side ? "Right" : "Left"}</strong>
                {Array.from({ length: 12 }, (_, i) => {
                  const n = side * 12 + i;
                  const angle = (i * Math.PI) / 6;
                  return (
                    <button
                      type="button"
                      key={n}
                      aria-pressed={n === led}
                      aria-label={"LED " + (n + 1)}
                      onClick={() => pick(n)}
                      style={{
                        position: "absolute",
                        width: 21,
                        height: 21,
                        border: "none",
                        borderRadius: "50%",
                        left: 61 + 56 * Math.sin(angle),
                        top: 61 - 56 * Math.cos(angle),
                        background: profile.colors[n],
                        boxShadow: "0 0 12px " + profile.colors[n] + "60",
                        outline: n === led ? "2px solid white" : "",
                        outlineOffset: 2,
                      }}
                    />
                  );
                })}
              </div>
            ))}
            <div style={{ display: "grid", gap: 10 }}>
              <label style={row}>
                LED {led + 1}
                <input
                  type="color"
                  value={profile.colors[led]}
                  onChange={(e) =>
                    edit({
                      colors: profile.colors.map((c, i) => (led === i ? e.target.value : c)),
                    })
                  }
                />
                {profile.colors[led].toUpperCase()}
              </label>
              <div style={row}>
                <button
                  type="button"
                  className="ps5-chip"
                  onClick={() =>
                    edit({
                      colors: profile.colors.map((c, i) =>
                        Math.floor(i / 12) === Math.floor(led / 12) ? profile.colors[led] : c,
                      ),
                    })
                  }
                >
                  Fill ring
                </button>
                <button
                  type="button"
                  className="ps5-chip"
                  onClick={() =>
                    edit({
                      colors: profile.colors.map(
                        (_, i) => profile.colors[(led < 12 ? 0 : 12) + (i % 12)],
                      ),
                    })
                  }
                >
                  Match rings
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div style={row}>
            {[0, 1, 2, 3].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={n === sequence}
                onClick={() => {
                  play(-1);
                  choose(n);
                }}
                className={n === sequence ? "ps5-chip-active" : "ps5-chip"}
              >
                Macro {n + 1}
              </button>
            ))}
            <span>
              {steps.length} / 18 steps · {steps.reduce((t, s) => t + s.ms, 0)} ms
            </span>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
              <span>Trigger:</span>
              <select
                className="hz-select"
                aria-label="Macro trigger button"
                value={macroTrigger}
                onChange={(e) => setMacroTrigger(Number(e.target.value))}
              >
                {V1_MACRO_TRIGGERS.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div
            style={{
              display: "grid",
              gap: 7,
              gridTemplateColumns: "repeat(auto-fit,minmax(205px,1fr))",
            }}
          >
            {steps.map((step, i) => (
              <div
                key={i}
                style={{
                  ...row,
                  padding: 7,
                  borderRadius: 10,
                  background: playing === i ? "#235878" : "#ffffff0a",
                  gap: 6,
                }}
              >
                {i + 1}
                <select
                  className="hz-select"
                  aria-label={"Button " + (i + 1)}
                  value={step.key}
                  onChange={(e) =>
                    setSteps(steps.map((s, j) => (i === j ? { ...s, key: e.target.value } : s)))
                  }
                >
                  {keys.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min="10"
                  max="5000"
                  step="10"
                  aria-label={"Milliseconds " + (i + 1)}
                  style={{ width: 62 }}
                  key={bank + "-" + sequence + "-" + i + "-" + step.ms}
                  defaultValue={step.ms}
                  onBlur={(e) => {
                    const ms = Math.min(5000, Math.max(10, Math.round(Number(e.target.value) || 10)));
                    e.target.value = String(ms);
                    if (ms !== step.ms) {
                      setSteps(steps.map((s, j) => (i === j ? { ...s, ms } : s)));
                    }
                  }}
                />
                ms
                <button
                  className="ps5-chip"
                  type="button"
                  aria-label={"Remove step " + (i + 1)}
                  onClick={() => setSteps(steps.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div style={row}>
            <button
              type="button"
              className="ps5-chip"
              disabled={steps.length >= 18}
              onClick={() => setSteps([...steps, { key: "A", ms: 100 }])}
            >
              Add step
            </button>
            <button
              type="button"
              className="ps5-chip"
              disabled={!steps.length}
              onClick={() => play(playing < 0 ? 0 : -1)}
            >
              {playing < 0 ? "Preview timing" : "Stop preview"}
            </button>
          </div>
        </>
      )}

    </div>
  );
}

export function EightBitDoStudio({
  model,
  onOpen,
}: {
  model: ControllerModelId;
  onOpen: () => void;
}) {
  const ring = model === "eightbitdo_ultimate_2_wireless";
  const v1 = [
    "eightbitdo_pro_2",
    "eightbitdo_ultimate_bt",
    "eightbitdo_ultimate_24g",
  ].includes(model);
  const nativeSupported = ring || v1;
  const [probe, setProbe] = useState<EightBitDoHidProbeReport | null>(null);
  const [probing, setProbing] = useState(false);

  async function refreshProbe() {
    setProbing(true);
    try {
      setProbe(await backend.eightBitDoHidProbe());
    } finally {
      setProbing(false);
    }
  }

  useEffect(() => {
    void refreshProbe();
  }, [model]);

  return (
    <section
      className="hz-surface"
      data-testid="eight-studio"
      style={{
        borderInlineStart: "3px solid #dc2626",
        padding: "16px 20px",
        fontSize: 13,
      }}
    >
      <div style={row}>
        <div style={{ flex: "1 1 260px" }}>
          <strong style={{ fontSize: 16 }}>
            {nativeSupported
              ? "8BitDo · Native HID Studio"
              : "8BitDo · PC Mode Studio"}
          </strong>
          <p style={{ marginTop: 5, color: "#c6ced9" }}>
            {nativeSupported
              ? `Direct ${ring ? "V2" : "V1"} HID profile readback, dirty-chunk flash commits, and readback verification over ${
                  linux ? "Linux hidraw" : "Windows HID"
                }. Firmware and bootloader opcodes remain permanently blocked.`
              : `PC Mode remaps, stick curves, and ${
                  linux ? "Linux evdev" : "XInput"
                } diagnostics. This model does not expose an 8BitDo 0x81 onboard flash bank.`}
          </p>
          {probe && (
            <div style={{ marginTop: 6, fontSize: 12, color: probe.connected ? "#93c5fd" : "#94a3b8" }}>
              {probe.summary}
            </div>
          )}
        </div>
        <div style={row}>
          <button
            type="button"
            className="ps5-chip"
            disabled={probing}
            onClick={() => void refreshProbe()}
          >
            {probing ? "Scanning HID..." : "Probe Native HID"}
          </button>
          <button type="button" className="ps5-chip" onClick={onOpen}>
            Open PC Mode
          </button>
        </div>
      </div>

      {nativeSupported && (
        <details open style={{ marginTop: 14, borderTop: "1px solid #ffffff26", paddingTop: 12 }}>
          <summary style={{ fontWeight: 600, cursor: "pointer" }}>
            {ring
              ? "Onboard Banks, Deadzones, Rumble & Fire Ring RGB"
              : "Onboard Banks, Deadzones, Rumble & V1 Macros"}
          </summary>
          <Editor
            key={model}
            model={model}
            ring={ring}
            nativeSupported={nativeSupported}
            onHardwareSync={() => {
              void refreshProbe();
            }}
          />
        </details>
      )}
    </section>
  );
}
