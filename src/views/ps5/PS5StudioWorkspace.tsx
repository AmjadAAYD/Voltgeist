import {LiveSurface} from "../../components/LiveController";
import { useGameSirWorkspace } from "../../hooks/useGameSirWorkspace";
import { X01Input } from "./X01Input";
import { useEffect, useState } from "react";
import { EightBitDoStudio } from "./EightBitDoStudio";
import "../../styles/studioDesk.css";
import "../../styles/console29.css";
import {
  backend,
  isGameSirModel,
  type DiscoveryPreset,
  type GameEntry,
  type GameSirLiveState,
  type PlayerSlot,
} from "../../bridge";
import { playCue } from "../../audio";
import { formatSlotTransport } from "../../components/HardwareRender";
import { useFocusModeLock } from "../../lib/focusMode";
import { type AppLang } from "../../i18n";
import { uiText } from "../../uiText";
import { getGameSirModelSpec } from "../../lib/gamesirModels";
import { reportRateCodeToHz, type GameSirWorkspaceState } from "../../lib/gamesirStorage";
import type { StudioConfigState } from "../studio/studioConfig";
import { PS5ButtonsView, PS5CurvesView, PS5QuickProfilesView, PS5TriggerStopsView } from "./PS5ControlsAndCurves";
import { PS5HapticsView, PS5MacrosView, PS5RgbView, PS5ScreenView } from "./PS5MacrosAndHaptics";
import { PS5HardwareView, PS5MouseView, PS5PcModeView, PS5SetupsView } from "./PS5SystemViews";
import { PS5KeyboardView } from "./PS5KeyboardView";
import {
  GameSirButtonsExtension,
  GameSirCurvesExtension,
  GameSirDeviceExtension,
  GameSirOverviewExtension,

  GameSirVibrationExtension,
} from "./GameSirModules";
import {
  GameSirGameProfilesTab,
  GameSirLightingTab,
  GameSirMotionAudioTab,
  GameSirPrecisionLabTab,
} from "./GameSirAdvancedTabs";

export type PS5StudioCategory =
  | "inputs"
  | "depth"
  | "banks"
  | "onboard"
  | "profiles"
  | "game_profiles"
  | "buttons"
  | "curves"
  | "triggers"
  | "macros"
  | "haptics"
  | "rgb"
  | "motion"
  | "precision_lab"
  | "screen"
  | "pcmode"
  | "keyboard"
  | "mouse"
  | "hardware"
  | "setups";

interface PS5StudioWorkspaceProps {
  slot: PlayerSlot;
  featuredGame: GameEntry | null;
  games?: GameEntry[];
  currentlyPlayingGame?: string | null;
  category: PS5StudioCategory;
  language?: string;
  onSelectCategory: (cat: PS5StudioCategory) => void;
  onOpenCommunity: (share?: boolean) => void;
  presets: DiscoveryPreset[];
  studioConfig: StudioConfigState;
  onUpdateConfig: (updater: (prev: StudioConfigState) => StudioConfigState) => void;
  onApplyConfig?: () => void;
  onToggleEco: () => void;
  onOpenEcoDetails?: () => void;
}

const RIBBON_TABS: {
  id: PS5StudioCategory;
  labelKey: string;
  customLabel?: string;
  ecoLockable?: boolean;
  gamesirOnly?: boolean;
}[] = [
  { id: "profiles", labelKey: "overview" },
  { id: "inputs", labelKey: "inputs", customLabel: "X01 inputs" },
  { id: "onboard", labelKey: "onboard", customLabel: "Onboard" },
  { id: "banks", labelKey: "banks", customLabel: "On controller", gamesirOnly: true },
  { id: "game_profiles", labelKey: "game_profiles", gamesirOnly: true },
  { id: "buttons", labelKey: "buttons" },
  { id: "curves", labelKey: "curves" },
  { id: "depth", labelKey: "depth", customLabel: "Resolution", gamesirOnly: true },
  { id: "triggers", labelKey: "triggers" },
  { id: "macros", labelKey: "macros" },
  { id: "haptics", labelKey: "vibration", ecoLockable: true },
  { id: "rgb", labelKey: "rgb", ecoLockable: true },
  { id: "motion", labelKey: "motion", gamesirOnly: true },
  { id: "precision_lab", labelKey: "precision_lab", gamesirOnly: true },
  { id: "screen", labelKey: "screen", ecoLockable: true },
  { id: "pcmode", labelKey: "pcmode" },
  { id: "keyboard", labelKey: "keyboard" },
  { id: "mouse", labelKey: "mouse" },
  { id: "hardware", labelKey: "device" },
  { id: "setups", labelKey: "setups" },
];

export function getVisiblePs5StudioTabs(slot: PlayerSlot | null | undefined, _pcModeEnabled = false) {
  const gs = isGameSirModel(slot?.model_id);
  const gsSpec = gs ? getGameSirModelSpec(slot?.model_id) : null;
  return RIBBON_TABS.filter((tab) => {
    if(tab.id==="keyboard"&&!_pcModeEnabled)return false;
    if (slot?.model_id === "x01" && ["motion", "macros"].includes(tab.id)) return false;
    if (slot?.model_id.startsWith("eightbitdo_") && ["motion", "screen", "rgb", "macros"].includes(tab.id))
      return false;
    if (tab.gamesirOnly && !gs) return false;
    if (tab.id === "rgb") {
      if (gsSpec) return gsSpec.lightingStyle !== "none";
      if (slot && !slot.has_rgb) return false;
    }
    if (tab.id === "motion" && gsSpec && !gsSpec.hasGyro) return false;
    if (tab.id === "screen" && slot && !slot.has_screen) return false;
    if (tab.id === "inputs") return slot?.model_id === "x01";
    if (tab.id === "onboard") return !!slot?.model_id.startsWith("eightbitdo_");
    return true;
  });
}

function getCategorySummary(
  id: PS5StudioCategory,
  slot: PlayerSlot,
  cfg: StudioConfigState,
  gsWs: GameSirWorkspaceState | null,
): string {
  const gsSpec = getGameSirModelSpec(slot.model_id);
  const bankName = cfg.edgeSlotNames[cfg.activeEdgeSlot] ?? `Bank ${cfg.activeEdgeSlot}`;
  const remapCount = Object.entries(cfg.remaps).filter(([k, v]) => k !== v).length;
  const macroTotalSteps = Object.values(cfg.macros).reduce((a, m) => a + m.length, 0);
  switch (id) {
    case "inputs":
      return "X01 inputs";
    case "banks":
      return "Onboard profiles";
    case "onboard":
      return "8BitDo controls";
    case "depth":
      return "Resolution and polling";
    case "profiles":
      return gsWs && gsSpec
        ? `${gsWs.activeBank === 5 ? "Shift Layer" : `Profile ${gsWs.activeBank}`} · ${reportRateCodeToHz(gsWs.banks[gsWs.activeBank].fun.report_rate)} Hz`
        : `Bank ${cfg.activeEdgeSlot} · ${bankName}`;
    case "game_profiles":
      return gsWs
        ? `${gsWs.gameProfiles.length} games · ${gsWs.autoSwitchEnabled ? "Auto-Switch ON" : "Manual"}`
        : "Per-game profiles";
    case "buttons":
      return gsSpec?.hasRotatingAbxy
        ? `${gsSpec.macroSlots.length} extra · ${gsWs?.tarantulaAbxyLayout === "switch" ? "Switch" : "Xbox"}`
        : remapCount > 0
          ? `${remapCount} remapped`
          : "Native layout";
    case "curves":
      return gsSpec
        ? `${gsWs ? reportRateCodeToHz(gsWs.banks[gsWs.activeBank].fun.report_rate) : Math.max(...gsSpec.pollRates)} Hz · ${cfg.curves.r_stick.preset}`
        : `${cfg.curves.l_stick.preset} · ${cfg.curves.l_stick.innerDeadzone}% DZ`;
    case "triggers":
      return `LT ${cfg.triggerStopLevel.lt} · RT ${cfg.triggerStopLevel.rt}`;
    case "macros":
      return `${slot.macro_slots.length} paddles · ${macroTotalSteps} steps`;
    case "haptics":
      return slot.eco_mode ? "Eco locked" : `${slot.motor_count}M · ${cfg.vibration.masterIntensity}%`;
    case "rgb":
      if (slot.eco_mode) return "Eco locked";
      if (gsSpec?.lightingStyle === "home_ring_8k" && gsWs) {
        return `4-Quad Home Ring · ${gsWs.homeRing.brightness}%`;
      }
      if (gsSpec?.lightingStyle === "cyclone_4zone" && gsWs) {
        return `4-Zone Slot ${gsWs.lightProfile.active_animation + 1}`;
      }
      return `${cfg.rgb.mode} · ${cfg.rgb.brightness}%`;
    case "motion":
      return gsWs
        ? `Aim ${gsWs.motionAim.activation === 0 ? "Off" : "Active"} · ${gsSpec?.hasAudioJack ? "3.5mm Audio" : "6-Axis IMU"}`
        : "6-Axis IMU";
    case "precision_lab":
      return "36-Sector Cal · Aim Drill";
    case "screen":
      return slot.eco_mode
        ? "Eco locked"
        : cfg.screen.customImageUrl
          ? cfg.screen.labelText || "Custom Artwork"
          : cfg.screen.template.replace(/_/g, " ");
    case "pcmode":
      return cfg.pcMode.enabled ? `Live · ${cfg.pcMode.pollingHz} Hz` : "Standby";
    case "keyboard": {
      const bound = Object.values(cfg.pcMode.keyboardBindings ?? {}).filter(Boolean).length;
      return bound > 0 ? `${bound} key${bound === 1 ? "" : "s"} bound` : "Ready to map";
    }
    case "mouse":
      return cfg.mouseMode.enabled ? `Live · ${cfg.mouseMode.pointerSpeed} px/s` : "Off";
    case "hardware":
      return slot.connected ? formatSlotTransport(slot) : "Offline";
    case "setups":
      return `${cfg.setups.length} saved`;
  }
}

export function PS5StudioWorkspace({
  slot,
  featuredGame,
  games = [],
  category,
  language = "EN",
  onSelectCategory,
  onOpenCommunity,
  presets,
  studioConfig,
  onUpdateConfig,
  onApplyConfig,
  onToggleEco,
  onOpenEcoDetails,
}: PS5StudioWorkspaceProps) {
  const isGs = isGameSirModel(slot.model_id);
  const gsSpec = isGs ? getGameSirModelSpec(slot.model_id) : null;
  const [detail, setDetail] = useState("");
  useEffect(() => setDetail(""), [slot.model_id, category]);
  const visibleTabs = getVisiblePs5StudioTabs(slot, studioConfig.pcMode.enabled);

  const { ws: gsWs, mutateWs: mutateGsWs } = useGameSirWorkspace(slot);
  const [liveHidState, setLiveHidState] = useState<GameSirLiveState | null>(null);

  // Poll live GameSir 0x12 IMU/telemetry when actively viewing Motion or Precision Lab
  useEffect(() => {
    if (!isGs || category !== "motion") return;
    let alive = true;
    const poll = () => {
      if (document.hidden) return;
      void backend
        .gamesirProbeHid()
        .then((rep) => {
          if (alive) setLiveHidState(rep.live_state ?? null);
        })
        .catch(() => {});
    };
    poll();
    const id = window.setInterval(poll, 5000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [isGs, category, slot.model_id]);

  const inputFocusTabs: PS5StudioCategory[] = [
    "buttons",
    "curves",
    "triggers",
    "macros",
    "pcmode",
    "keyboard",
    "mouse",
    "hardware",
    "precision_lab",
  ];
  useFocusModeLock(
    inputFocusTabs.includes(category),
    `Studio ${category.charAt(0).toUpperCase() + category.slice(1)}`,
  );

  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === category)) {
      onSelectCategory(category === "keyboard" ? "pcmode" : "profiles");
    }
  }, [
    slot.model_id,
    slot.has_rgb,
    slot.has_screen,
    studioConfig.pcMode.enabled,
    category,
    visibleTabs,
    onSelectCategory,
  ]);

  const gsModuleProps = {
    slot,
    ws: gsWs,
    mutateWs: mutateGsWs,
    studioConfig,
    onUpdateConfig,
  };

  const names: Partial<Record<PS5StudioCategory, string>> = {
    profiles: "Profiles",
    buttons: "Buttons",
    curves: "Sticks",
    triggers: "Triggers",
    macros: "Macros",
    haptics: "Vibration",
    rgb: "Lighting",
    motion: "Motion",
    screen: "Screen",
    game_profiles: "Game links",
    pcmode: "PC Mode",
    mouse: "Mouse",
    keyboard: "Keyboard",
    hardware: "Device",
    setups: "Setups",
    precision_lab: "Precision lab",
    inputs: "X01 inputs",
    onboard: "Onboard",
    depth: "Resolution",
    banks: "On controller",
  };
  return (
    <div data-testid="ps5-studio-workspace" className="studioDesk">
      <nav aria-label="Studio tools" className="studioTabs">
        {visibleTabs.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={"ps5-cat-" + item.id}
            title={getCategorySummary(item.id, slot, studioConfig, isGs ? gsWs : null)}
            aria-current={category === item.id}
            aria-pressed={category === item.id}
            onClick={() => onSelectCategory(item.id)}
          >
            {uiText(names[item.id] ?? item.customLabel ?? item.labelKey,language as AppLang)}
          </button>
        ))}
      </nav>
      <div className="studioLine">
        <button data-testid="learn-open" onClick={()=>window.dispatchEvent(new Event("vg-learn"))}>Play &amp; Learn</button>
        <span>
          {slot.display_name}　·　{slot.connected ? formatSlotTransport(slot) : "Offline"}
        </span>
        {isGs && ["buttons", "haptics", "hardware"].includes(category) && (
          <button onClick={() => setDetail(detail === category ? "" : category)}>
            {detail === category
              ? "Back to controls"
              : (
                  {
                    buttons: "Button combinations & repeat",
                    haptics: "Motor settings",
                    hardware: "Controller tools",
                    triggers: "Hardware triggers",
                  } as Record<string, string>
                )[category]}{" "}
            ↗
          </button>
        )}
        <div style={{ flex: 1 }} />
        <button onClick={onToggleEco} aria-pressed={slot.eco_mode}>
          {slot.eco_mode ? "Eco on" : "Eco off"}
        </button>
        {onOpenEcoDetails && <button onClick={onOpenEcoDetails}>Power settings</button>}
      </div>
      <section key={slot.slot_index + slot.model_id + category + detail} className="scroll-clean studioBody">
        {slot.eco_mode && ["rgb","screen","haptics","onboard"].includes(category) ? <div className="quietEco">
      <h2>Eco mode is on</h2><p>Lighting, vibration, display and onboard writes are paused for {slot.display_name}.</p>
      <button onClick={onToggleEco}>Turn off Eco mode</button>
     </div> : <>
        {category === "inputs" && (
          <X01Input key={slot.slot_index} slot={slot.slot_index} config={studioConfig} onChange={onUpdateConfig} />
        )}
        {category === "onboard" && (
          <div className="vNative">
            <LiveSurface model={slot.model_id} finish={slot.finish_id}><img src={slot.image_path} alt={slot.display_name}/></LiveSurface>
            <EightBitDoStudio
              key={slot.model_id}
              model={slot.model_id}
              onOpen={() => onSelectCategory("pcmode")}
            />
          </div>
        )}
        {category === "banks" && isGs && <GameSirOverviewExtension {...gsModuleProps} />}
        {category === "depth" && isGs && <GameSirCurvesExtension {...gsModuleProps} />}
        {category === "profiles" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <PS5QuickProfilesView games={games}
              slot={slot}
              featuredGame={featuredGame}
              config={studioConfig}
              onChange={onUpdateConfig}
              onJumpCategory={onSelectCategory}
            />
          </div>
        )}

        {category === "game_profiles" && isGs && (
          <GameSirGameProfilesTab
            slot={slot}
            games={games}
            ws={gsWs}
            mutateWs={mutateGsWs}
            studioConfig={studioConfig}
            onUpdateConfig={onUpdateConfig}
          />
        )}

        {category === "buttons" && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {isGs && detail === category ? (
              <GameSirButtonsExtension {...gsModuleProps} />
            ) : (
              <PS5ButtonsView
                slot={slot}
                config={studioConfig}
                onChange={onUpdateConfig}
                onOpenMacroSlot={(macroSlot) => {
                  onUpdateConfig((prev) => ({ ...prev, selectedMacroSlot: macroSlot }));
                  onSelectCategory("macros");
                }}
              />
            )}
          </div>
        )}

        {category === "curves" && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            <PS5CurvesView
                gs={isGs?gsModuleProps:undefined}
              slot={slot}
              featuredGame={featuredGame}
              config={studioConfig}
              onChange={onUpdateConfig}
              onApplyConfig={onApplyConfig}
            />
          </div>
        )}

        {category === "triggers" && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            <PS5TriggerStopsView gs={isGs?gsModuleProps:undefined}
                slot={slot}
                config={studioConfig}
                onChange={onUpdateConfig}
                onApplyConfig={onApplyConfig}
              />

          </div>
        )}

        {category === "macros" && <PS5MacrosView slot={slot} config={studioConfig} onChange={onUpdateConfig} />}

        {category === "haptics" && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {isGs && detail === category ? (
              <GameSirVibrationExtension {...gsModuleProps} />
            ) : (
              <PS5HapticsView
                slot={slot}
                config={studioConfig}
                onChange={onUpdateConfig}
                onToggleEco={onToggleEco}
              />
            )}
          </div>
        )}

        {category === "rgb" &&
          (isGs && gsSpec && gsSpec.lightingStyle !== "none" ? (
            <GameSirLightingTab slot={slot} ws={gsWs} mutateWs={mutateGsWs} />
          ) : !isGs && slot.has_rgb ? (
            <PS5RgbView
              slot={slot}
              featuredGame={featuredGame}
              config={studioConfig}
              onChange={onUpdateConfig}
              onToggleEco={onToggleEco}
            />
          ) : null)}

        {category === "motion" && isGs && gsSpec?.hasGyro && (
          <GameSirMotionAudioTab slot={slot} ws={gsWs} mutateWs={mutateGsWs} liveHidState={liveHidState} />
        )}

        {category === "precision_lab" && isGs && (
          <GameSirPrecisionLabTab
            slot={slot}
            ws={gsWs}
            mutateWs={mutateGsWs}
            liveHidState={liveHidState}
            onApplySmartCurve={() => {
              playCue("success");
              const stats = gsWs.lastAimStats;
              const overshoot = (stats?.overshootBias ?? 0) > 2;
              const p1x = overshoot ? 34 : 26;
              const p1y = overshoot ? 18 : 28;
              const p2x = overshoot ? 72 : 66;
              const p2y = overshoot ? 58 : 74;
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
              onSelectCategory("curves");
            }}
          />
        )}

        {category === "screen" && slot.has_screen && (
          <PS5ScreenView
            slot={slot}
            featuredGame={featuredGame}
            config={studioConfig}
            onChange={onUpdateConfig}
            onToggleEco={onToggleEco}
          />
        )}

        {category === "pcmode" && (
          <PS5PcModeView
            slot={slot}
            config={studioConfig}
            onChange={onUpdateConfig}
            onOpenKeyboard={() => onSelectCategory("keyboard")}
          />
        )}

        {category === "keyboard" && studioConfig.pcMode.enabled && (
          <PS5KeyboardView slot={slot} config={studioConfig} onChange={onUpdateConfig} />
        )}

        {category === "mouse" && <PS5MouseView slot={slot} config={studioConfig} onChange={onUpdateConfig} />}

        {category === "hardware" && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {isGs && detail === category ? (
              <GameSirDeviceExtension {...gsModuleProps} />
            ) : (
              <PS5HardwareView slot={slot} presets={presets} config={studioConfig} />
            )}
          </div>
        )}

        {category === "setups" && (
          <PS5SetupsView
            slot={slot}
            config={studioConfig}
            onChange={onUpdateConfig}
            onOpenCommunity={onOpenCommunity}
            onLoadToButtons={() => onSelectCategory("buttons")}
          />
        )}
      </>}
      </section>
    </div>
  );
}
