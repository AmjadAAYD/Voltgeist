import {SetupCover} from "../../components/SetupCover"
import {ArrowLeft as Back} from "lucide-react";
import {Track, Pick, Turn, Scene, Still} from "./StudioControls";
import { useEffect, useState } from "react";
import {
  backend,
  type GameSirGameProfile,
  type GameSirHidProbeReport,
  type PlayerSlot,
} from "../../bridge";
import { playCue } from "../../audio";
import { decodeGameSirConnectCode, encodeGameSirConnectCode } from "../../lib/gamesirCodec";
import { getGameSirModelSpec } from "../../lib/gamesirModels";
import {
  bankDepth,
  buildGameSirFullApplyPayload,
  GAMESIR_BUTTON_NAMES,
  GAMESIR_KEYCODES,
  hzToReportRateCode,
  keycodeLabel,
  reportRateCodeToHz,
  type GameSirBankNumber,
  type GameSirWorkspaceState,
} from "../../lib/gamesirStorage";
import type { StudioConfigState } from "../studio/studioConfig";

export interface GameSirModuleProps {
  slot: PlayerSlot;
  ws: GameSirWorkspaceState;
  mutateWs: (updater: (prev: GameSirWorkspaceState) => GameSirWorkspaceState) => void;
  studioConfig: StudioConfigState;
  onUpdateConfig: (updater: (prev: StudioConfigState) => StudioConfigState) => void;
}

// ---------------------------------------------------------------------------
// 1. OVERVIEW EXTENSION: Model Identity, Hardware Bank 1..5 Sync, GAMESIR: Codec
// ---------------------------------------------------------------------------

export function GameSirOverviewExtension({
  slot,
  ws,
  mutateWs,
  studioConfig,
  onUpdateConfig,
}: GameSirModuleProps) {
  const spec = getGameSirModelSpec(slot.model_id);
  const [probe, setProbe] = useState<GameSirHidProbeReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [shareCode, setShareCode] = useState("");

  useEffect(() => {
    let alive = true;
    void backend
      .gamesirProbeHid()
      .then((r) => {
        if (alive) setProbe(r);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [slot.model_id]);

  if (!spec) return null;

  const activeBank = ws.banks[ws.activeBank] ?? ws.banks[1];
  // Onboard menu shows normal profiles only (1..4 or 1..3 on G7 SE).
  // Bank 5 is the Shift Layer and stays scoped to the Buttons tab instead of the main profile menu.
  const banksToShow: GameSirBankNumber[] = spec.profileBankCount === 3
    ? [1, 2, 3]
    : [1, 2, 3, 4];
  const activeProfileLabel = ws.activeBank === 5 ? "Shift Layer" : `Profile ${ws.activeBank}`;

  async function handleReadFromPad() {
    playCue("button");
    setBusy(true);
    try {
      const bankData = await backend.gamesirReadBank(ws.activeBank);
      let lightData = ws.lightProfile;
      let ringData = ws.homeRing;
      if (spec?.lightingStyle === "cyclone_4zone") {
        lightData = await backend.gamesirReadLighting().catch(() => ws.lightProfile);
      } else if (spec?.lightingStyle === "home_ring_8k") {
        ringData = await backend.gamesirReadHomeRing().catch(() => ws.homeRing);
      }
      mutateWs((prev) => ({
        ...prev,
        banks: { ...prev.banks, [prev.activeBank]: bankData },
        lightProfile: lightData,
        homeRing: ringData,
      }));
      setNote(`Read Onboard ${activeProfileLabel} from ${slot.display_name}.`);
      playCue("success");
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleFlashToPad(preview=false) {
    playCue("enter");
    setBusy(true);
    try {
      const fullPayload = buildGameSirFullApplyPayload(
        slot.model_id,
        slot.eco_mode,
        studioConfig,
        ws
      );
      if(preview){
        const writes=await backend.gamesirPreview(fullPayload);
        setNote("Offline preview · "+writes.length+" register changes · "+writes.reduce((sum,w)=>sum+w.data.length,0)+" bytes · No device write");
        return;
      }
      const rep = await backend.gamesirApplyFullConfig(fullPayload);
      setNote(rep.summary);
      playCue("success");
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleExportCode() {
    playCue("button");
    try {
      const code = await encodeGameSirConnectCode({
        v: 2,
        appVer: "voltgeist-gamesir",
        productType: slot.model_id,
        ts: Date.now(),
        diff: {
          bank: activeBank,
          light: spec?.lightingStyle === "cyclone_4zone" ? ws.lightProfile : undefined,
          homeRing: spec?.lightingStyle === "home_ring_8k" ? ws.homeRing : undefined,
          studio: studioConfig,
        },
      });
      setShareCode(code);
      void navigator.clipboard?.writeText(code).catch(() => {});
      setNote("Exported official GAMESIR:... share code (AES-256-CBC + gzip) to clipboard.");
      playCue("success");
    } catch (e) {
      setNote(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function handleImportCode() {
    playCue("enter");
    const decoded = await decodeGameSirConnectCode(shareCode);
    if (!decoded) {
      setNote("Invalid GAMESIR:... share code. Check the pasted string.");
      return;
    }
    const diff = (decoded.diff ?? decoded) as {
      bank?: GameSirGameProfile;
      light?: GameSirWorkspaceState["lightProfile"];
      homeRing?: GameSirWorkspaceState["homeRing"];
      studio?: StudioConfigState;
    };
    mutateWs((prev) => ({
      ...prev,
      banks: diff.bank ? { ...prev.banks, [prev.activeBank]: diff.bank } : prev.banks,
      lightProfile: diff.light ?? prev.lightProfile,
      homeRing: diff.homeRing ?? prev.homeRing,
    }));
    if (diff.studio) {
      onUpdateConfig(() => ({ ...diff.studio!, dirtyCount: 0 }));
    }
    setNote(`Imported GameSir share code (${String(decoded.productType ?? slot.display_name)}).`);
    playCue("success");
  }

  return (
    <div
      data-testid="gamesir-overview-extension"
      className="ps5-gloss-panel"
      style={{
        padding: "20px 22px",
        display: "flex",
        flexDirection: "column",
        gap: 16,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 500, color: "rgba(218, 228, 245, 0.68)" }}>
            {spec.officialApp} · Onboard Flash &amp; Sync
          </div>
          <div style={{ marginTop: 3, fontFamily: "var(--font-display)", fontSize: 20, fontWeight: 400, color: "#FFFFFF", letterSpacing: "-0.015em" }}>
            {spec.displayName} Onboard Profiles
          </div>
          <div style={{ marginTop: 4, fontSize: 12.5, color: "rgba(210, 224, 245, 0.72)", lineHeight: 1.45 }}>
            Select a profile to edit its local copy. Read loads it from the controller. Save writes your edits to that slot.
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="ps5-status-indicator">
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: probe?.connected ? "#34D399" : "rgba(203, 213, 225, 0.55)",
                boxShadow: probe?.connected ? "0 0 8px rgba(52, 211, 153, 0.85)" : "none",
              }}
            />
            {probe?.connected
              ? probe.summary.toLowerCase().includes("paused vendor hid")
                ? "Coexistence Mode · Official App Open"
                : `VID 0x3537 Live · FW ${probe.firmware?.controller || "Ready"}`
              : "Offline · editing a local copy"}
          </span>
          <button type="button" className="ps5-frosted-pill" disabled={busy} onClick={()=>void handleFlashToPad(true)}>Check offline</button>
          <button
            type="button"
            disabled={busy||!probe?.connected||slot.eco_mode}
            onClick={() => void handleReadFromPad()}
            className="ps5-frosted-pill"
            style={{ height: 38, padding: "0 18px", fontSize: 12.5 }}
          >
            Read {activeProfileLabel}
          </button>
          <button
            type="button"
            disabled={busy||!probe?.connected||slot.eco_mode}
            onClick={() => void handleFlashToPad()}
            className="ps5-frosted-pill-primary"
            style={{ height: 38, padding: "0 20px", fontSize: 12.5 }}
          >
            {busy ? "Syncing..." : `Save ${activeProfileLabel} to Pad`}
          </button>
        </div>
      </div>

      {/* Native Onboard Bank Selector (PS5 DualSense Edge Sculpted Glossy Tiles) */}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${banksToShow.length}, minmax(0, 1fr))`, gap: 10 }}>
        {banksToShow.map((b) => {
          const prof = ws.banks[b];
          const active = ws.activeBank === b;
          const isShift = b === 5;
          return (
            <button
              key={b}
              type="button"
              onClick={() => {
                playCue("nav");
                mutateWs(p=>({...p,activeBank:b,dzPrecise:{...p.dzPrecise,lsStart:prof.left_stick.deadzone.start,rsStart:prof.right_stick.deadzone.start,ltStart:prof.lt.deadzone.start,rtStart:prof.rt.deadzone.start,ltEnd:prof.lt.deadzone.end,rtEnd:prof.rt.deadzone.end}}));
                // Sync the selected GameSir bank's real deadzones, curves, triggers & motors into StudioConfig!
                onUpdateConfig((prev) => {
                  const toPct = (v: number) => Math.max(0, Math.min(100, Math.round((v / 255) * 100)));
                  const lsPts = prof.left_stick.curve.points ?? [];
                  const rsPts = prof.right_stick.curve.points ?? [];
                  const lsP1 = lsPts[0] ?? [84, 84];
                  const lsP2 = lsPts[lsPts.length - 1] ?? [171, 171];
                  const rsP1 = rsPts[0] ?? [84, 84];
                  const rsP2 = rsPts[rsPts.length - 1] ?? [171, 171];
                  return {
                    ...prev,
                    ...(prev.pcMode.g7OutputBits && spec?.stickResolutionMode==="shared" ? {pcMode:{...prev.pcMode,g7OutputBits:bankDepth(ws,b)}} : {}),
                    activeEdgeSlot: (b <= 4 ? b : prev.activeEdgeSlot) as 1 | 2 | 3 | 4,
                    gate: prof.left_stick.square || prof.right_stick.square ? "Square" : "Circular",
                    curves: {
                      ...prev.curves,
                      l_stick: {
                        ...prev.curves.l_stick,
                        innerDeadzone: prof.left_stick.deadzone.start,
                        outerFull: prof.left_stick.deadzone.end,
                        antiDeadzone: prof.left_stick.deadzone.anti_start,
                        p1x: toPct(lsP1[0]),
                        p1y: toPct(lsP1[1]),
                        p2x: toPct(lsP2[0]),
                        p2y: toPct(lsP2[1]),
                        splineNodes: [],
                      },
                      r_stick: {
                        ...prev.curves.r_stick,
                        innerDeadzone: prof.right_stick.deadzone.start,
                        outerFull: prof.right_stick.deadzone.end,
                        antiDeadzone: prof.right_stick.deadzone.anti_start,
                        p1x: toPct(rsP1[0]),
                        p1y: toPct(rsP1[1]),
                        p2x: toPct(rsP2[0]),
                        p2y: toPct(rsP2[1]),
                        splineNodes: [],
                      },
                      lt: {
                        ...prev.curves.lt,
                        innerDeadzone: prof.lt.deadzone.start,
                        outerFull: prof.lt.deadzone.end,
                      },
                      rt: {
                        ...prev.curves.rt,
                        innerDeadzone: prof.rt.deadzone.start,
                        outerFull: prof.rt.deadzone.end,
                      },
                    },
                    triggerStopLevel: {
                      lt: prof.lt.hair_trigger.enabled ? "Hair" : "Full",
                      rt: prof.rt.hair_trigger.enabled ? "Hair" : "Full",
                    },
                    vibration: {
                      ...prev.vibration,
                      leftGrip: prof.fun.motors.left,
                      rightGrip: prof.fun.motors.right,
                      leftTrigger: prof.fun.motors.left_trigger,
                      rightTrigger: prof.fun.motors.right_trigger,
                      masterIntensity: Math.round((prof.fun.motors.left + prof.fun.motors.right) / 2),
                    },
                    dirtyCount: 0,
                  };
                });
                if (b <= 4 && probe?.connected && !slot.eco_mode) {
                  void backend.gamesirSwitchProfile(b).then((m) => setNote(m)).catch(() => {});
                } else {
                  setNote(isShift?"Editing alternate controls":"Editing local profile "+b);
                }
              }}
              aria-pressed={active} className="onPadArt"
              style={{
                padding: "12px 14px",
                textAlign: "left",
              }}
            >
              <SetupCover name={prof.name.replace(/^Bank \d+ · /,"")}/><div style={{ fontSize: 10.5, fontWeight: 600, color: active ? "#FFFFFF" : "rgba(205, 220, 244, 0.65)" }}>
                {isShift ? "Shift Layer" : `Profile ${b}`}
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 600, marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "#FFFFFF" }}>
                {prof.name.replace(/^Bank \d+ · /,"")}
              </div>
              <div style={{ fontSize: 11, color: active ? "rgba(235, 243, 255, 0.85)" : "rgba(186, 204, 232, 0.62)", marginTop: 3 }}>
                {reportRateCodeToHz(prof.fun.report_rate)} Hz · RS DZ {prof.right_stick.deadzone.start}%
              </div>
            </button>
          );
        })}
      </div>

      {/* Official GAMESIR:... Share Code Interop */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input
          type="text"
          value={shareCode}
          onChange={(e) => setShareCode(e.target.value)}
          placeholder="Official GAMESIR:... share code (AES-256-CBC + gzip)"
          style={{
            flex: 1,
            minWidth: 240,
            height: 36,
            padding: "0 14px",
            borderRadius: 999,
            border: "1px solid rgba(255,255,255,0.12)",
            background: "rgba(5, 9, 18, 0.68)",
            boxShadow: "inset 0 1px 4px rgba(0, 0, 0, 0.45)",
            color: "#FFFFFF",
            fontSize: 12.5,
          }}
        />
        <button type="button" onClick={() => void handleExportCode()} className="ps5-frosted-pill" style={{ height: 36, padding: "0 16px", fontSize: 12 }}>
          Export Code
        </button>
        <button type="button" onClick={() => void handleImportCode()} className="ps5-frosted-pill-primary" style={{ height: 36, padding: "0 16px", fontSize: 12 }}>
          Import Code
        </button>
      </div>

      {note && (
        <div className="ps5-gloss-subpanel" style={{ fontSize: 12.5, color: "#A7F3D0", padding: "8px 14px" }}>
          {note}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. BUTTONS EXTENSION: Shift Layer, 3-Key Chords, 0-30 Hz Turbo, D-Pad & Tarantula 9-Btn/ABXY/NFC
// ---------------------------------------------------------------------------

export function GameSirButtonsExtension({ slot, ws, mutateWs }: GameSirModuleProps) {
  const spec = getGameSirModelSpec(slot.model_id);
  const [selectedBtnIdx, setSelectedBtnIdx] = useState(8); // A
  if (!spec) return null;

  const activeBank = ws.banks[ws.activeBank] ?? ws.banks[1];
  const curBtn = activeBank.buttons[selectedBtnIdx] ?? activeBank.buttons[0];

  function updateBank(updater: (prev: GameSirGameProfile) => GameSirGameProfile) {
    mutateWs((p) => ({ ...p, banks: { ...p.banks, [p.activeBank]: updater(p.banks[p.activeBank]) } }));
  }

  return (
    <div
      data-testid="gamesir-buttons-extension"
      className="ps5-gloss-panel"
      style={{
        padding: "18px 20px",
        marginTop: 14,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 500, color: "rgba(210, 224, 245, 0.66)" }}>
            Press up to three buttons together · {spec.hasShiftLayer ? "Shift Layer" : "Hardware Remaps"}
          </div>
          <div style={{ fontSize: 15.5, fontWeight: 500, color: "#FFFFFF", marginTop: 2 }}>
            Button combinations ({ws.activeBank === 5 ? "Shift Layer" : `Profile ${ws.activeBank}`})
          </div>
        </div>
        {spec.hasShiftLayer && (
          <button
            type="button"
            onClick={() => {
              playCue("nav");
              mutateWs((p) => ({ ...p, activeBank: p.activeBank === 5 ? 1 : 5 }));
            }}
            className={ws.activeBank === 5 ? "ps5-frosted-pill-primary" : "ps5-frosted-pill"}
            style={{ height: 32, padding: "0 14px", fontSize: 12 }}
          >
            {ws.activeBank === 5 ? "Editing Shift Layer (Back to Profile 1)" : "Edit Shift Layer"}
          </button>
        )}
      </div>

      {/* Tarantula Pro 8K Exclusive Hardware Strip: Rotating ABXY Gear + NFC + 9 Extra Buttons */}
      {(spec.hasRotatingAbxy || spec.hasNfc) && (
        <div
          className="ps5-gloss-subpanel"
          style={{
            padding: "12px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF" }}>
              Tarantula Pro 8K Rotating ABXY Gear &amp; Switch NFC
            </div>
            <div style={{ fontSize: 12, color: "rgba(210, 224, 245, 0.72)", marginTop: 2 }}>
              9 Programmable Buttons ({spec.macroSlots.join(", ")}) · Built-in Amiibo NFC Reader Active in Switch Mode
            </div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {(["xbox", "switch"] as const).map((layout) => (
              <button
                key={layout}
                type="button"
                onClick={() => {
                  playCue("button");
                  mutateWs((p) => ({ ...p, tarantulaAbxyLayout: layout }));
                  updateBank((b) => ({ ...b, fun: { ...b.fun, switch_abxy_swap: layout === "switch" } }));
                }}
                className={ws.tarantulaAbxyLayout === layout ? "ps5-frosted-pill-primary" : "ps5-frosted-pill"}
                style={{ height: 30, padding: "0 13px", fontSize: 11.5 }}
              >
                {layout === "xbox" ? "Xbox ABXY Layout" : "Switch BAYX Layout"}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Button Selector + 3-Key Chord Slots + 0-30 Hz Turbo */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, alignContent: "start" }}>
          {GAMESIR_BUTTON_NAMES.map((name, idx) => {
            const bm = activeBank.buttons[idx];
            const active = selectedBtnIdx === idx;
            const mapped = bm.map_enabled && bm.map_to.some((c) => c !== 0);
            return (
              <button
                key={name}
                type="button"
                onClick={() => setSelectedBtnIdx(idx)}
                className={active ? "ps5-gloss-tile-active" : "ps5-gloss-tile"}
                style={{
                  padding: "8px 9px",
                  borderRadius: 11,
                  fontSize: 11.5,
                  fontWeight: 600,
                  textAlign: "left",
                }}
              >
                <div>{name}</div>
                <div style={{ fontSize: 9.5, color: mapped ? "#93C5FD" : "rgba(180,200,232,0.55)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {mapped ? bm.map_to.filter((c) => c !== 0).map(keycodeLabel).join("+") : "Native"}
                </div>
              </button>
            );
          })}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: "#FFFFFF" }}>
            When you press {GAMESIR_BUTTON_NAMES[selectedBtnIdx]}
          </div>
          {[0, 1, 2].map((slotPos) => (
            <select
              key={slotPos}
              value={curBtn.map_to[slotPos]}
              onChange={(e) => {
                const code = Number(e.target.value);
                updateBank((b) => ({
                  ...b,
                  buttons: b.buttons.map((bm, i) => {
                    if (i !== selectedBtnIdx) return bm;
                    const nextTo = [...bm.map_to] as [number, number, number];
                    nextTo[slotPos] = code;
                    return { ...bm, map_enabled: nextTo.some((c) => c !== 0), map_to: nextTo };
                  }),
                }));
              }}
              style={{ height: 32, borderRadius: 8, padding: "0 10px", background: "#0A1326", color: "#FFFFFF", border: "1px solid rgba(255,255,255,0.16)", fontSize: 12 }}
            >
              {GAMESIR_KEYCODES.map((k) => (
                <option key={k.code} value={k.code}>
                  {k.code===0?(slotPos===0?"Original button":"Add another output"):`Output ${slotPos+1} · ${k.label}`}
                </option>
              ))}
            </select>
          ))}

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 2 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#E2ECFA" }}>
              <input
                type="checkbox"
                checked={curBtn.turbo_enabled}
                onChange={(e) =>
                  updateBank((b) => ({
                    ...b,
                    buttons: b.buttons.map((bm, i) => (i === selectedBtnIdx ? { ...bm, turbo_enabled: e.target.checked, turbo_speed: bm.turbo_speed || 12 } : bm)),
                  }))
                }
              />
              <span>Repeat while held ({curBtn.turbo_enabled ? `${curBtn.turbo_speed} Hz` : "Off"})</span>
            </label>
            <input
              type="range"
              min={1}
              max={30}
              value={curBtn.turbo_speed || 12}
              onChange={(e) =>
                updateBank((b) => ({
                  ...b,
                  buttons: b.buttons.map((bm, i) => (i === selectedBtnIdx ? { ...bm, turbo_enabled: true, turbo_speed: Number(e.target.value) } : bm)),
                }))
              }
              style={{ flex: 1 }}
            />
          </div>

          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12, color: "#D6E4F8" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={curBtn.toggle}
                onChange={(e) =>
                  updateBank((b) => ({
                    ...b,
                    buttons: b.buttons.map((bm, i) => (i === selectedBtnIdx ? { ...bm, toggle: e.target.checked } : bm)),
                  }))
                }
              />
              <span>Toggle Hold</span>
            </label>
            {spec.hasDpadSwapAndLock && (
              <>
                <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={activeBank.fun.dpad_diagonal_lock}
                    onChange={(e) => updateBank((b) => ({ ...b, fun: { ...b.fun, dpad_diagonal_lock: e.target.checked } }))}
                  />
                  <span>D-Pad 4-Way Diagonal Lock</span>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={activeBank.fun.switch_abxy_swap}
                    onChange={(e) => updateBank((b) => ({ ...b, fun: { ...b.fun, switch_abxy_swap: e.target.checked } }))}
                  />
                  <span>Switch Mode ABXY Swap</span>
                </label>
              </>
            )}
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={activeBank.fun.xinput_abxy_swap}
                onChange={(e) => updateBank((b) => ({ ...b, fun: { ...b.fun, xinput_abxy_swap: e.target.checked } }))}
              />
              <span>XInput Mode ABXY Swap</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. CURVES EXTENSION: Polling Overclock, 0.1% 16-bit Deadzones, Resolution, Raw Mode, Smart Curve Builder
// ---------------------------------------------------------------------------

export function GameSirCurvesExtension({
  studioConfig,
  slot,
  ws,
  mutateWs,
  onUpdateConfig,
}: GameSirModuleProps) {
  const spec = getGameSirModelSpec(slot.model_id);
  const [note, setNote] = useState<string | null>(null);
  if (!spec) return null;

  const activeBank = ws.banks[ws.activeBank] ?? ws.banks[1];
  const activeHz = reportRateCodeToHz(activeBank.fun.report_rate);

  function updateBank(updater: (prev: GameSirGameProfile) => GameSirGameProfile) {
    mutateWs((p) => ({ ...p, banks: { ...p.banks, [p.activeBank]: updater(p.banks[p.activeBank]) } }));
  }

  function handleBuildSmartCurve() {
    playCue("success");
    const stats = ws.lastAimStats;
    const overshoot = (stats?.overshootBias ?? 0) > 2;
    const highErr = (stats?.avgErrorPx ?? 20) > 22;
    const p1x = overshoot ? 34 : highErr ? 30 : 24;
    const p1y = overshoot ? 18 : highErr ? 24 : 30;
    const p2x = overshoot ? 72 : highErr ? 68 : 64;
    const p2y = overshoot ? 58 : highErr ? 66 : 74;
    onUpdateConfig((prev) => ({
      ...prev,
      selectedCurveChannel: "r_stick",
      curves: {
        ...prev.curves,
        r_stick: {
          ...prev.curves.r_stick,
          preset: overshoot ? "fine" : "quick",
          p1x,
          p1y,
          p2x,
          p2y,
          splineNodes: [
            { x: 0, y: 0 },
            { x: p1x / 100, y: p1y / 100 },
            { x: p2x / 100, y: p2y / 100 },
            { x: 1, y: 1 },
          ],
        },
      },
      dirtyCount: prev.dirtyCount + 1,
    }));
    setNote(
      overshoot
        ? "Built precision-damped Right Stick Fritsch-Carlson spline from Aim Drill telemetry."
        : "Built responsive tracking Right Stick Fritsch-Carlson spline in Analog Studio below."
    );
  }


const depth=bankDepth(ws)
const setBits=(n:number)=>{mutateWs(p=>({...p,resolutionByBank:{...p.resolutionByBank,[p.activeBank]:n}}));onUpdateConfig(p=>({...p,pcMode:{...p.pcMode,g7OutputBits:p.pcMode.g7OutputBits==null?undefined:n}}))}
const changeFine=(key:"lsStart"|"rsStart",value:number)=>{const s=key==='lsStart'?'left_stick':'right_stick';mutateWs(p=>({...p,dzPrecise:{...p.dzPrecise,[key]:value}}));updateBank(b=>({...b,[s]:{...b[s],deadzone:{...b[s].deadzone,start:Math.round(value)}}}))}

 const [full,expand]=useState(false); const openDeep=()=>expand(true);if(full)return <div className="vDeep"><button className="vBack" onClick={()=>expand(false)}><Back/>Back to controls</button>
    <div
      data-testid="gamesir-curves-extension"
      className="ps5-gloss-panel"
      style={{
        padding: "18px 20px",
        marginBottom: 14,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      {/* Row 1: Hardware Polling Rate Overclock + Raw Trajectory + Smart Curve Builder */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 500, color: "rgba(210, 224, 245, 0.66)" }}>
            {spec.stickCurvePoints}-Point Onboard Curve · Full 10-Point Analog Studio Below
          </div>
          <div style={{ fontSize: 15, fontWeight: 500, color: "#FFFFFF", marginTop: 2 }}>
            Polling Rate &amp; Stick Response ({spec.shortName} · up to {Math.max(...spec.pollRates)} Hz)
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {spec.pollRates.map((hz) => {
            const active = activeHz === hz;
            return (
              <button
                key={hz}
                type="button"
                onClick={() => {
                  playCue("button");
                  updateBank((b) => ({ ...b, fun: { ...b.fun, report_rate: hzToReportRateCode(hz) } }));
                  const pcHz: 250 | 500 | 750 | 1000 = hz >= 1000 ? 1000 : hz >= 750 ? 750 : hz >= 500 ? 500 : 250;
                  onUpdateConfig((prev) => ({ ...prev, pcMode: { ...prev.pcMode, pollingHz: pcHz } }));
                }}
                className={active ? "ps5-frosted-pill-primary" : "ps5-frosted-pill"}
                style={{
                  height: 32,
                  padding: "0 13px",
                  fontSize: 11.5,
                }}
              >
                {hz} Hz
              </button>
            );
          })}
          <button type="button" onClick={handleBuildSmartCurve} className="ps5-frosted-pill" style={{ height: 32, padding: "0 14px", fontSize: 11.5 }}>
            Smart Curve Builder
          </button>
        </div>
      </div>

      {/* Row 2: Model-Specific Hardware Stick Parameters (0.1% 16-bit DZ on 8K, Resolution on G7 Pro / 8K, Sensitivity on G7 Pro / G7 SE, Raw Trajectory) */}
      <div className="depthGrid" style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(min(340px,100%),1fr))",gap:16 }}>
        {/* Hardware Trajectory: Circle vs Raw 1:1 */}
        <div style={{ padding: "10px 12px", borderRadius: 12, background: "rgba(5, 10, 22, 0.68)", border: "1px solid rgba(255,255,255,0.08)", display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: "#E2ECFA" }}>Stick movement</div>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              onClick={() => {
                updateBank((b) => ({ ...b, left_stick: { ...b.left_stick, square: 0 }, right_stick: { ...b.right_stick, square: 0 } }));
                onUpdateConfig((p) => ({ ...p, gate: "Circular", rawBypass: false }));
              }}
              className={activeBank.right_stick.square === 0 ? "ps5-frosted-pill-primary" : "ps5-frosted-pill"}
              style={{ flex: 1, height: 28, fontSize: 11 }}
            >
              Circular
            </button>
            <button
              type="button"
              onClick={() => {
                updateBank((b) => ({ ...b, left_stick: { ...b.left_stick, square: 1 }, right_stick: { ...b.right_stick, square: 1 } }));
                onUpdateConfig((p) => ({ ...p, gate: "Square", rawBypass: true }));
              }}
              className={activeBank.right_stick.square !== 0 ? "ps5-frosted-pill-primary" : "ps5-frosted-pill"}
              style={{ flex: 1, height: 28, fontSize: 11 }}
            >
              Raw
            </button>
          </div>
        </div>

        {/* Stick Resolution (Shared on G7 Pro 8K 0x0030, Independent L/R on G7 Pro 0x32/0x52) */}
        {spec.stickResolutionMode === "shared" && (
          <section className="hz-surface" style={{padding:"14px 16px",display:"grid",gap:9,gridColumn:"1 / -1",gridRow:1}} data-testid="g7-shared-depth">
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline"}}>
              <label htmlFor="g7-depth" style={{fontSize:14,fontWeight:600}}>Stick resolution · Both sticks</label>
              <output htmlFor="g7-depth" style={{fontVariantNumeric:"tabular-nums",fontSize:18}}>{bankDepth(ws)} bit</output>
            </div>
            <input id="g7-depth" type="range" min={8} max={12} step={1}
              value={bankDepth(ws)} aria-valuetext={bankDepth(ws)+" bits"}
              style={{width:"100%",accentColor:"#f3f5f7",margin:0}}
              onChange={e=>{
                const bits = e.currentTarget.valueAsNumber as GameSirWorkspaceState["stickResolutionShared"];
                mutateWs(p=>({...p,resolutionByBank:{...p.resolutionByBank,[p.activeBank]:bits}}));
                onUpdateConfig(p=>({...p,pcMode:{...p.pcMode,g7OutputBits:p.pcMode.g7OutputBits==null?undefined:bits}}));
              }}/>
            <div aria-hidden="true" style={{display:"flex",justifyContent:"space-between",color:"#c4cad4",fontSize:12,padding:"0 3px"}}>
              {[8,9,10,11,12].map(n=><span key={n}>{n}</span>)}
            </div>
            <label style={{display:"flex",alignItems:"center",gap:8,fontSize:13}}>
              <input type="checkbox" checked={studioConfig.pcMode.g7OutputBits===bankDepth(ws)}
                onChange={e=>{
                  const bits=e.target.checked ? bankDepth(ws) : undefined;
                  onUpdateConfig(p=>({...p,pcMode:{...p.pcMode,g7OutputBits:bits}}));
                }}/>
              Limit PC Mode output to {(2**bankDepth(ws)).toLocaleString("en-US")} levels per axis
            </label>
            <small style={{lineHeight:1.5,color:"#bdc5d2"}}>
              Apply requests {bankDepth(ws)} bits on bank {ws.activeBank}. Firmware may still output more steps.
              {" "}{studioConfig.pcMode.enabled ? "Select the virtual Xbox controller in your game for the limit." : "Enable PC Mode and select the virtual Xbox controller in your game for the limit."}
            </small>
          </section>
        )}
        {spec.stickResolutionMode === "independent" && (
          <div style={{display:"grid",gap:8}}>
            {(["Left","Right"] as const).map(side=>{
              const key = side === "Left" ? "stickResolutionLeft" : "stickResolutionRight";
              return <div key={side} style={{display:"flex",gap:6,alignItems:"center"}}>
                <span style={{fontSize:12,width:95}}>{side} resolution</span>
                {([10,11,12] as const).map(bits=><button type="button" key={bits}
                  className={ws[key]===bits ? "ps5-frosted-pill-primary" : "ps5-frosted-pill"}
                  onClick={()=>mutateWs(p=>({...p,[key]:bits}))}>{bits}-bit</button>)}
              </div>
            })}
          </div>
        )}

        {/* 16-bit 0.1% Precision Deadzones (G7 Pro 8K & Tarantula Pro 8K ONLY) */}
        {spec.dzStep === 0.1 && (
          <div style={{ padding: "10px 12px", borderRadius: 12, background: "rgba(5, 10, 22, 0.68)", border: "1px solid rgba(255,255,255,0.08)", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, fontWeight: 600, color: "#E2ECFA" }}>
              <span>Stick deadzone</span>
              <span style={{ color: "#FCA5A5" }}>L {ws.dzPrecise.lsStart.toFixed(1)}% · R {ws.dzPrecise.rsStart.toFixed(1)}%</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <input
                type="range" style={{minWidth:0,width:"100%"}}
                min={0}
                max={20}
                step={0.1}
                value={ws.dzPrecise.lsStart}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  mutateWs((p) => ({ ...p, dzPrecise: { ...p.dzPrecise, lsStart: v } }));
                  updateBank((b) => ({ ...b, left_stick: { ...b.left_stick, deadzone: { ...b.left_stick.deadzone, start: Math.round(v) } } }));
                }}
              />
              <input
                type="range" style={{minWidth:0,width:"100%"}}
                min={0}
                max={20}
                step={0.1}
                value={ws.dzPrecise.rsStart}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  mutateWs((p) => ({ ...p, dzPrecise: { ...p.dzPrecise, rsStart: v } }));
                  updateBank((b) => ({ ...b, right_stick: { ...b.right_stick, deadzone: { ...b.right_stick.deadzone, start: Math.round(v) } } }));
                }}
              />
            </div>
          </div>
        )}

        {/* Hardware Stick Sensitivity (G7 Pro & G7 SE) */}
        {spec.hasStickSensitivity && (
          <div style={{ padding: "10px 12px", borderRadius: 12, background: "rgba(5, 10, 22, 0.68)", border: "1px solid rgba(255,255,255,0.08)", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, fontWeight: 600, color: "#E2ECFA" }}>
              <span>Hardware Stick Sensitivity</span>
              <span style={{ color: "#FCA5A5" }}>L {ws.stickSensitivityLeft} · R {ws.stickSensitivityRight}</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <input
                type="range"
                min={10}
                max={100}
                value={ws.stickSensitivityLeft}
                onChange={(e) => mutateWs((p) => ({ ...p, stickSensitivityLeft: Number(e.target.value) }))}
              />
              <input
                type="range"
                min={10}
                max={100}
                value={ws.stickSensitivityRight}
                onChange={(e) => mutateWs((p) => ({ ...p, stickSensitivityRight: Number(e.target.value) }))}
              />
            </div>
          </div>
        )}
      </div>

      {note && <div style={{ fontSize: 11.5, color: "#6EE7B7" }}>{note}</div>}
    </div></div>;
return <><Scene tid="gamesir-curves-extension" info={spec.shortName+'　 /　 Profile '+ws.activeBank} title={spec.stickResolutionMode==='none'?'Polling rate':'Resolution'} more={openDeep} extra="All hardware settings"
stage={<Still slot={slot}/>} caption={<><span>{activeHz.toLocaleString('en-US')} Hz</span>{spec.stickResolutionMode==='shared'&&<span>{(2**depth).toLocaleString('en-US')} levels per axis</span>}</>}>
<Pick title="Stick movement" items={["Circular","Raw"]} value={activeBank.right_stick.square?"Raw":"Circular"} choose={v=>{const square=v==="Raw"?1:0;updateBank(b=>({...b,left_stick:{...b.left_stick,square},right_stick:{...b.right_stick,square}}));onUpdateConfig(p=>({...p,gate:square?"Square":"Circular",rawBypass:Boolean(square)}))}}/>
<Pick title="Polling rate" items={spec.pollRates.map(n=>({id:n,label:n+' Hz'}))} value={activeHz} choose={n=>{const hz=Number(n);updateBank(b=>({...b,fun:{...b.fun,report_rate:hzToReportRateCode(hz)}}));onUpdateConfig(p=>({...p,pcMode:{...p.pcMode,pollingHz:Math.min(hz,1000) as 250|500|750|1000}}))}}/>
{spec.stickResolutionMode==='shared'&&<><Track id="g7-depth" name="Both sticks" unit=" bit" min={8} max={12} value={depth} set={setBits}/>
<Turn title="Limit PC Mode to this depth" on={studioConfig.pcMode.g7OutputBits===depth} toggle={()=>onUpdateConfig(p=>({...p,pcMode:{...p.pcMode,g7OutputBits:p.pcMode.g7OutputBits===depth?undefined:depth}}))}/></>}
{spec.stickResolutionMode==='independent'&&['Left','Right'].map(side=><Track key={side} name={side+' stick'} min={10} max={12} unit=" bit" value={(side==='Left'?ws.stickResolutionLeft:ws.stickResolutionRight)} set={v=>mutateWs(p=>({...p,['stickResolution'+side]:v}))}/>)}
{spec.dzStep===.1&&(['lsStart','rsStart'] as const).map((k,i)=><Track key={k} name={(i?'Right':'Left')+' hardware deadzone'} min={0} max={20} step={.1} value={ws.dzPrecise[k]} set={n=>changeFine(k,n)}/>)}
{spec.stickResolutionMode==='shared'&&<div className="vNote">Requested depth only. Actual output depends on firmware.</div>}
</Scene></>;
}

// ---------------------------------------------------------------------------
// 4. TRIGGERS EXTENSION: Adaptive Rapid vs Fixed Hair Trigger + 0.1% Thresholds
// ---------------------------------------------------------------------------

export function GameSirTriggersExtension({ slot, ws, mutateWs }: GameSirModuleProps) {
  const spec = getGameSirModelSpec(slot.model_id);
  const [side, setSide] = useState<"lt" | "rt">("rt");
  if (!spec) return null;

  const activeBank = ws.banks[ws.activeBank] ?? ws.banks[1];
  const cur = activeBank[side];

  function updateTrig(updater: (t: GameSirGameProfile["lt"]) => GameSirGameProfile["lt"]) {
    mutateWs((p) => ({
      ...p,
      banks: {
        ...p.banks,
        [p.activeBank]: { ...p.banks[p.activeBank], [side]: updater(p.banks[p.activeBank][side]) },
      },
    }));
  }

  return (
    <div
      data-testid="gamesir-triggers-extension"
      className="ps5-gloss-panel"
      style={{
        padding: "18px 20px",
        marginBottom: 14,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 500, color: "rgba(210, 224, 245, 0.66)" }}>
            {spec.hasPhysicalTriggerStops ? "Hall Effect + Micro-Switch Trigger Stops" : "Hall Effect Analog Triggers"}
          </div>
          <div style={{ fontSize: 15, fontWeight: 500, color: "#FFFFFF", marginTop: 2 }}>
            Hardware Hair Trigger ({side.toUpperCase()})
          </div>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {(["lt", "rt"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSide(s)}
              className={side === s ? "ps5-frosted-pill-primary" : "ps5-frosted-pill"}
              style={{ height: 30, padding: "0 12px", fontSize: 11.5 }}
            >
              {s === "lt" ? "Left Trigger (LT)" : "Right Trigger (RT)"}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {[
          { label: "Off (Analog)", enabled: false, mode: 1 },
          { label: "Adaptive Rapid Trigger", enabled: true, mode: 1 },
          { label: "Fixed Actuation Point", enabled: true, mode: 2 },
        ].map((opt) => {
          const active = cur.hair_trigger.enabled === opt.enabled && (!opt.enabled || cur.hair_trigger.mode === opt.mode);
          return (
            <button
              key={opt.label}
              type="button"
              onClick={() => updateTrig((t) => ({ ...t, hair_trigger: { ...t.hair_trigger, enabled: opt.enabled, mode: opt.mode } }))}
              className={active ? "ps5-frosted-pill-primary" : "ps5-frosted-pill"}
              style={{ height: 32, padding: "0 14px", fontSize: 12 }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {spec.hasHairTriggerThresholds && cur.hair_trigger.enabled && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#D6E4F8" }}>
            <span>Actuation Sensitivity: {cur.hair_trigger.start}%</span>
            <input
              type="range"
              min={1}
              max={60}
              value={cur.hair_trigger.start}
              onChange={(e) => updateTrig((t) => ({ ...t, hair_trigger: { ...t.hair_trigger, start: Number(e.target.value) } }))}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#D6E4F8" }}>
            <span>Release Threshold: {cur.hair_trigger.end}%</span>
            <input
              type="range"
              min={20}
              max={100}
              value={cur.hair_trigger.end}
              onChange={(e) => updateTrig((t) => ({ ...t, hair_trigger: { ...t.hair_trigger, end: Number(e.target.value) } }))}
            />
          </label>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. VIBRATION EXTENSION: G7 Pro Trigger Force/Sync Flags + Direct HID Pulse Test
// ---------------------------------------------------------------------------

export function GameSirVibrationExtension({ slot, ws, mutateWs, studioConfig }: GameSirModuleProps) {
  const spec = getGameSirModelSpec(slot.model_id);
  const [note, setNote] = useState<string | null>(null);
  if (!spec) return null;

  return (
    <div
      data-testid="gamesir-vibration-extension"
      className="ps5-gloss-panel"
      style={{
        padding: "18px 20px",
        marginBottom: 14,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 500, color: "rgba(210, 224, 245, 0.66)" }}>
            {spec.motorLayout === "hd_rumble"
              ? "Tarantula Pro 8K · 2-Channel HD Rumble (LRA)"
              : spec.hasTriggerMotors
                ? `${spec.shortName} · 4-Motor Grip + Impulse Triggers`
                : `${spec.shortName} · 2 Asymmetric Grip Motors`}
          </div>
          <div style={{ fontSize: 15, fontWeight: 500, color: "#FFFFFF", marginTop: 2 }}>
            Hardware Rumble Controls &amp; Direct Motor Test
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            playCue("enter");
            const l = Math.round((studioConfig.vibration.leftGrip / 100) * 200);
            const r = Math.round((studioConfig.vibration.rightGrip / 100) * 200);
            void backend
              .gamesirRumbleTest(l, r)
              .then((m) => setNote(m))
              .catch((e) => setNote(String(e)));
          }}
          className="ps5-frosted-pill-primary"
          style={{ height: 32, padding: "0 14px", fontSize: 12 }}
        >
          Pulse Hardware Motors (0x0F 0x20)
        </button>
      </div>

      {spec.hasTriggerSyncFlags && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10 }}>
          {[
            { k: "leftForce" as const, label: "Left Trigger Force Mode (0x24 bit0)" },
            { k: "leftSyncGrip" as const, label: "Left Trigger Sync with Grip (0x24 bit1)" },
            { k: "rightForce" as const, label: "Right Trigger Force Mode (0x25 bit0)" },
            { k: "rightSyncGrip" as const, label: "Right Trigger Sync with Grip (0x25 bit1)" },
          ].map((item) => (
            <label
              key={item.k}
              style={{
                padding: "9px 12px",
                borderRadius: 10,
                background: "rgba(6, 12, 26, 0.7)",
                border: "1px solid rgba(255,255,255,0.1)",
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                color: "#E2ECFA",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={ws.triggerSync[item.k]}
                onChange={(e) =>
                  mutateWs((p) => ({
                    ...p,
                    triggerSync: { ...p.triggerSync, [item.k]: e.target.checked },
                  }))
                }
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      )}

      {note && <div style={{ fontSize: 11.5, color: "#6EE7B7" }}>{note}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. DEVICE EXTENSION: G7 Pro Dock Power/Brightness, G7 SE Audio/FW, Full Backup/Restore
// ---------------------------------------------------------------------------

export function GameSirDeviceExtension({ slot, ws, mutateWs }: GameSirModuleProps) {
  const spec = getGameSirModelSpec(slot.model_id);
  const [probe, setProbe] = useState<GameSirHidProbeReport | null>(null);
  const [note, setNote] = useState<string | null>(null);
  if (!spec) return null;

  const activeBank = ws.banks[ws.activeBank] ?? ws.banks[1];

  return (
    <div
      data-testid="gamesir-device-extension"
      className="ps5-gloss-panel"
      style={{
        padding: "18px 22px",
        marginBottom: 16,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 500, color: "rgba(210, 224, 245, 0.66)" }}>
            VID 0x3537 · Native HID 0xFFF0
          </div>
          <div style={{ fontSize: 16, fontWeight: 500, color: "#FFFFFF", marginTop: 2 }}>
            {spec.displayName} Hardware Settings &amp; Backup
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            onClick={() => {
              playCue("button");
              void backend
                .gamesirProbeHid()
                .then((r) => {
                  setProbe(r);
                  setNote(r.summary);
                })
                .catch((e) => setNote(String(e)));
            }}
            className="ps5-frosted-pill"
            style={{ height: 32, padding: "0 14px", fontSize: 12 }}
          >
            Probe VID 0x3537 HID
          </button>
          <button
            type="button"
            onClick={() => {
              const blob = new Blob([JSON.stringify(ws, null, 2)], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `voltgeist-${slot.model_id}-backup.json`;
              a.click();
              URL.revokeObjectURL(url);
              setNote("Exported full GameSir banks & hardware backup JSON.");
            }}
            className="ps5-frosted-pill-primary"
            style={{ height: 32, padding: "0 14px", fontSize: 12 }}
          >
            Export Full Backup (.json)
          </button>
        </div>
      </div>

      {/* G7 Pro Charging Dock Settings (Bank 0x20: 0x01F6 / 0x01F7 / 0x01F9) */}
      {slot.model_id === "gamesir_g7_pro" && (
        <div style={{ padding: 14, borderRadius: 14, background: "rgba(6, 12, 26, 0.72)", border: "1px solid rgba(255,255,255,0.1)", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF" }}>
            G7 Pro Charging Dock &amp; Power (Global Category 0x20)
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "#E2ECFA" }}>
              <input
                type="checkbox"
                checked={ws.dockSettings.autoPower}
                onChange={(e) => mutateWs((p) => ({ ...p, dockSettings: { ...p.dockSettings, autoPower: e.target.checked } }))}
              />
              <span>Auto Power On/Off on Dock (0x01F6)</span>
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 12, color: "rgba(195,212,238,0.75)" }}>Idle Sleep (0x01F7):</span>
              {[1, 5, 10, 20, 25].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => mutateWs((p) => ({ ...p, dockSettings: { ...p.dockSettings, sleepMinutes: m } }))}
                  className={ws.dockSettings.sleepMinutes === m ? "ps5-frosted-pill-primary" : "ps5-frosted-pill"}
                  style={{ height: 28, padding: "0 10px", fontSize: 11 }}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#D6E4F8" }}>
            <span>Dock Status LED Brightness (0x01F9): {ws.dockSettings.dockBrightness}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={ws.dockSettings.dockBrightness}
              onChange={(e) => mutateWs((p) => ({ ...p, dockSettings: { ...p.dockSettings, dockBrightness: Number(e.target.value) } }))}
            />
          </label>
        </div>
      )}

      {/* 3.5mm Audio Mixer for models without Gyro tab (e.g., G7 SE) */}
      {spec.hasAudioJack && !spec.hasGyro && (
        <div style={{ padding: 14, borderRadius: 14, background: "rgba(6, 12, 26, 0.72)", border: "1px solid rgba(255,255,255,0.1)", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#D6E4F8" }}>
            <span>3.5mm Headset Volume: {activeBank.fun.audio.volume}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={activeBank.fun.audio.volume}
              onChange={(e) =>
                mutateWs((p) => ({
                  ...p,
                  banks: {
                    ...p.banks,
                    [p.activeBank]: {
                      ...p.banks[p.activeBank],
                      fun: { ...p.banks[p.activeBank].fun, audio: { ...p.banks[p.activeBank].fun.audio, volume: Number(e.target.value) } },
                    },
                  },
                }))
              }
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#D6E4F8" }}>
            <span>Game / Chat Mix: {activeBank.fun.audio.mixer}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={activeBank.fun.audio.mixer}
              onChange={(e) =>
                mutateWs((p) => ({
                  ...p,
                  banks: {
                    ...p.banks,
                    [p.activeBank]: {
                      ...p.banks[p.activeBank],
                      fun: { ...p.banks[p.activeBank].fun, audio: { ...p.banks[p.activeBank].fun.audio, mixer: Number(e.target.value) } },
                    },
                  },
                }))
              }
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#D6E4F8" }}>
            <span>Mic Sidetone / Gain: {activeBank.fun.audio.mic_sensitivity}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={activeBank.fun.audio.mic_sensitivity}
              onChange={(e) =>
                mutateWs((p) => ({
                  ...p,
                  banks: {
                    ...p.banks,
                    [p.activeBank]: {
                      ...p.banks[p.activeBank],
                      fun: { ...p.banks[p.activeBank].fun, audio: { ...p.banks[p.activeBank].fun.audio, mic_sensitivity: Number(e.target.value) } },
                    },
                  },
                }))
              }
            />
          </label>
        </div>
      )}

      {probe && (
        <div style={{ fontSize: 12, color: "#CBD5E1" }}>
          Detected: {probe.device_name ?? "None"} · Interfaces: {probe.interface_count} · Active Bank: {probe.active_profile ?? "N/A"} · FW: {probe.firmware?.controller || "N/A"} (Dongle: {probe.firmware?.dongle || "N/A"})
        </div>
      )}
      {note && <div style={{ fontSize: 11.5, color: "#6EE7B7" }}>{note}</div>}
    </div>
  );
}
