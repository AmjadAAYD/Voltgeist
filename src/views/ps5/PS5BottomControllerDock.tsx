import {uiText} from "../../uiText";
import {getGameSirModelSpec} from "../../lib/gamesirModels";
import { memo, useEffect, useState, type ReactNode } from "react";
import {LiveSurface} from "../../components/LiveController";
import { motion } from "framer-motion";
import {
  ChevronUp,
  Gamepad2,
  Leaf,
  Monitor,
  MousePointer2,
  Radio,
  Scan,
  Sun,
  Vibrate,
  Volume2,
  VolumeX,
} from "lucide-react";
import { backend, isTauriRuntime, type OverlayConfig, type PlayerSlot } from "../../bridge";
import { playCue } from "../../audio";
import { FloatingMediaWidget } from "../../components/FloatingMediaWidget";
import { useEscapeLayer } from "../../lib/escapeStack";
import {
  LIVING_WORLDS,
  useAmbientSettings,
  type LivingBackdropMode,
  type LivingWorldId,
} from "../../lib/ambientEngine";
import type { StudioConfigState } from "../studio/studioConfig";

interface PS5BottomControllerDockProps {
  dashboardSelected:boolean;
  open: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  slots: PlayerSlot[];
  activeSlot: PlayerSlot | null;
  studioConfig: StudioConfigState;
  cardFlipped: boolean;
  onToggleCardFlip: () => void;
  muted: boolean;
  surpriseFeedback?: string | null;
  pistonHeader?: ReactNode;
  onSelectSlot: (slotIndex: number) => void;
  onOpenPickerForSlot: (slotIndex: number) => void;
  onRemoveSlot: (slotIndex: number) => void;
  onChangeFinish: (slotIndex: number) => void;
  onRefreshLive: () => void;
  onToggleEco: (slotIndex: number) => void;
  onTogglePcMode: () => void;
  onToggleHaptics: () => void;
  onToggleMouseMode: () => void;
  onOpenControllers?: () => void;
  onOpenStudio: () => void;
  onToggleMuted: () => void;
  onChangeMasterVibration: (val: number) => void;
  onChangeRgbBrightness: (val: number) => void;
  onVibrateTest: () => void;
  onSurpriseMe: () => void;
}

function computeBatteryRing(pct: number | null | undefined, connected: boolean): {
  level: 0 | 1 | 2 | 3 | 4;
  fillRatio: number;
  displayNum: string;
  color: string;
} {
  if (!connected || pct === null || pct === undefined || !Number.isFinite(pct)) {
    return { level: 0, fillRatio: 0, displayNum: "--", color: "rgba(218, 228, 244, 0.36)" };
  }
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const fillRatio = clamped / 100;
  if (clamped >= 63) return { level: clamped >= 88 ? 4 : 3, fillRatio, displayNum: `${clamped}%`, color: "#F8FAFC" };
  if (clamped >= 38) return { level: 2, fillRatio, displayNum: `${clamped}%`, color: "#FDE68A" };
  return { level: clamped > 0 ? 1 : 0, fillRatio, displayNum: `${clamped}%`, color: "#FDA4AF" };
}

function BatteryRingCompact({
  pct,
  connected,
  batteryLabel,
  modelId,
  nativeSupported,
}: {
  pct: number | null | undefined;
  connected: boolean;
  batteryLabel?: string | null;
  modelId?: string | null;
  nativeSupported?: boolean;
}) {
  const { level, fillRatio, displayNum, color } = computeBatteryRing(pct, connected);
  const charging = Boolean(connected && batteryLabel && /charging/i.test(batteryLabel));
  const isWired = Boolean(
    connected && (pct === null || pct === undefined) && batteryLabel && /^wired$/i.test(batteryLabel.trim())
  );
  const isGameSir = Boolean(modelId?.startsWith("gamesir_"));
  const r = 9.5;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - fillRatio);

  const tooltip =
    connected && pct !== null && pct !== undefined
      ? `${isGameSir ? "GameSir HID Battery" : "Controller Battery"} (${displayNum})${charging ? " · Charging" : ""}`
      : isWired
        ? "USB Wired Power"
        : charging
          ? "Charging via USB"
          : connected
            ? nativeSupported === false
              ? "Connected (use Bluetooth or native HID/BLE for live battery %)"
              : "Reading live battery telemetry..."
            : "No controller connected";

  return (
    <span
      data-testid="bottom-pill-battery-ring"
      data-battery-level={level}
      title={tooltip}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        flexShrink: 0,
      }}
    >
      <svg width="24" height="24" viewBox="0 0 24 24" style={{ transform: "rotate(-90deg)", flexShrink: 0 }}>
        <circle cx="12" cy="12" r={r} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="2.4" />
        {(fillRatio > 0 || isWired) && (
          <circle
            cx="12"
            cy="12"
            r={r}
            fill="none"
            stroke={isWired ? "#93C5FD" : color}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={isWired ? 0 : dashOffset}
            style={{ transition: "stroke-dashoffset 280ms ease" }}
          />
        )}
      </svg>
      <span
        style={{
          fontSize: 12.5,
          fontWeight: 600,
          color: connected ? "#F8FAFC" : "rgba(210, 220, 236, 0.56)",
          fontVariantNumeric: "tabular-nums",
          minWidth: 26,
        }}
      >
        {isWired ? "USB" : displayNum}
      </span>
    </span>
  );
}

function PS5PillSlider({
  icon,
  label,
  value,
  disabled,
  eco,
  onChange,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  disabled: boolean;
  eco: boolean;
  onChange: (next: number) => void;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "max-content minmax(55px,1fr) 38px",
        alignItems: "center",
        gap: 10,
        opacity: disabled ? 0.42 : 1,
      }}
    >
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          fontSize: 13,
          fontWeight: 500,
          color: "rgba(232, 238, 248, 0.90)",
          whiteSpace: "nowrap",
        }}
      >
        <span style={{ color: "rgba(220, 230, 245, 0.80)", display: "inline-flex" }}>{icon}</span>
        {label}
      </span>

      <div
        className="vg-ps5-slider-track"
        style={{
          position: "relative",
          height: 12,
          borderRadius: 999,
          background: "rgba(255, 255, 255, 0.14)",
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            borderRadius: 999,
            background: "linear-gradient(90deg, rgba(240, 245, 255, 0.92), #FFFFFF)",
            boxShadow: "0 0 14px rgba(255, 255, 255, 0.45)",
            transition: "width 80ms linear",
            pointerEvents: "none",
          }}
        />
        <input
          type="range"
          min={0}
          max={100}
          disabled={disabled}
          value={pct}
          aria-label={label}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            opacity: 0,
            cursor: disabled ? "default" : "pointer",
            margin: 0,
          }}
        />
      </div>

      <span
        style={{
          fontSize: 12,
          fontWeight: 600,
          color: "rgba(226, 234, 246, 0.82)",
          textAlign: "right",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {eco ? "ECO" : `${pct}%`}
      </span>
    </div>
  );
}

/**
 * Concept B: PlayStation 5 Control Center Bottom-Right Stack
 * [Piston Date/Greeting] -> [PS5 Control Center Card (when expanded)] -> [PS5 Rounded Pill Dock] -> [Bottom-Right Media Mini-Bar]
 */
export const PS5BottomControllerDock = memo(function PS5BottomControllerDock({
  dashboardSelected,open,
  onToggleOpen,
  onClose,
  slots,
  activeSlot,
  studioConfig,
  muted,
  surpriseFeedback,
  pistonHeader,
  onSelectSlot,
  onOpenPickerForSlot,
  onRemoveSlot,
  onChangeFinish,
  onRefreshLive,
  onToggleEco,
  onTogglePcMode,
  onToggleHaptics,
  onToggleMouseMode,
  onOpenStudio,
  onToggleMuted,
  onChangeMasterVibration,
  onChangeRgbBrightness,
  onVibrateTest,
  onSurpriseMe,
}: PS5BottomControllerDockProps) {
  useEscapeLayer(open, onClose);
  const [ambient, updateAmbient] = useAmbientSettings();
  const [motionExpanded, setMotionExpanded] = useState(false);
  const [overlayCfg, setOverlayCfg] = useState<OverlayConfig | null>(null);
  const isConnected = Boolean(activeSlot?.connected);

  useEffect(() => {
    let active = true;
    void backend.getOverlayConfig().then((cfg) => {
      if (active) setOverlayCfg(cfg);
    });
    if (!isTauriRuntime()) {
      return () => {
        active = false;
      };
    }
    let unlisten: (() => void) | null = null;
    void (async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        if (!active) return;
        unlisten = await listen<OverlayConfig>("overlay-config-updated", (ev) => {
          if (active && ev.payload) setOverlayCfg(ev.payload);
        });
      } catch {
        // Ignore outside Tauri
      }
    })();
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const currentFinishLabel =
    activeSlot?.available_finishes.find((f) => f.id === activeSlot.finish_id)?.label ?? "Standard";
  const shortPadName = activeSlot
    ? activeSlot.display_name.replace(/^EasySMX\s+/i, "")
    : uiText("Connect Controller");
  const activeLivingWorld =
    ambient.livingMode === "fixed"
      ? LIVING_WORLDS.find((w) => w.id === ambient.livingWorldId) ?? LIVING_WORLDS[0]
      : LIVING_WORLDS[ambient.livingSeed % LIVING_WORLDS.length] ?? LIVING_WORLDS[0];

  const quickTiles = [
    {
      id: "eco",
      label: "Eco",
      icon: <Leaf size={22} strokeWidth={1.85} />,
      active: Boolean(activeSlot?.eco_mode),
      disabled: !activeSlot,
      onClick: () => activeSlot && onToggleEco(activeSlot.slot_index),
    },
    {
      id: "pcmode",
      label: "PC Mode",
      icon: <Monitor size={22} strokeWidth={1.85} />,
      active: studioConfig.pcMode.enabled,
      disabled: false,
      onClick: onTogglePcMode,
    },
    {
      id: "haptics",
      label: "Haptics",
      icon: <Radio size={22} strokeWidth={1.85} />,
      active: studioConfig.vibration.universalHaptics && !activeSlot?.eco_mode,
      disabled: Boolean(activeSlot?.eco_mode),
      onClick: onToggleHaptics,
    },
    {
      id: "mouse",
      label: "Mouse",
      icon: <MousePointer2 size={22} strokeWidth={1.85} />,
      active: studioConfig.mouseMode.enabled,
      disabled: false,
      onClick: onToggleMouseMode,
    },
    {
      id: "overlay",
      label: "HUD",
      icon: <Scan size={22} strokeWidth={1.85} />,
      active: Boolean(overlayCfg?.enabled),
      disabled: false,
      onClick: () => {
        playCue("enter");
        void backend.toggleOverlayWindow().then(setOverlayCfg);
      },
    },
    {
      id: "sound",
      label: muted ? "Muted" : "Sounds",
      icon: muted ? <VolumeX size={22} strokeWidth={1.85} /> : <Volume2 size={22} strokeWidth={1.85} />,
      active: !muted,
      disabled: false,
      onClick: onToggleMuted,
    },
  ];

  const batteryText =
    activeSlot?.connected && activeSlot.battery_pct !== null && activeSlot.battery_pct !== undefined
      ? ` · ${Math.round(activeSlot.battery_pct)}%`
      : "";

  return (
    <>
      {open && (
        <div
          data-testid="dock-clickaway-layer"
          onClick={() => {
            playCue("back");
            onClose();
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 118,
            background: "transparent",
          }}
        />
      )}

      <div
        data-testid="horizon-bottom-dock-stack"
        className="wake-ui-part wake-ui-d3"
        style={{
          position: "fixed",
          right: 44,
          bottom: 16,
          zIndex: 124,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 10,
          pointerEvents: "none",
        }}
      >
        <div className="vgQuickStack" data-expanded={open}>
          <div className="vgQuickHeading">
            {dashboardSelected&&activeSlot&&<div className="vgDashboard" inert={open}>
              <LiveSurface flat model={activeSlot.model_id} finish={activeSlot.finish_id}>
                <img src={activeSlot.image_path} alt={activeSlot.display_name}/>
              </LiveSurface>
            </div>}
            {pistonHeader}
          </div>
          <div className="vgQuickSlide" inert={!open}>
           <div style={{minHeight:0,overflow:"hidden"}}>
            <div role="dialog" aria-label="Controller Quick Panel" data-testid="controller-pill-popover"
             className="vg-ps5-cc-panel" style={{width:396,maxWidth:"calc(100vw - 48px)",pointerEvents:open?"auto":"none"}}>
              <div className="vg-ps5-cc-inner">
                {/* Header Row: Bare Controller Thumbnail + Title/Subtitle + Open Studio / Add Pill */}
                {activeSlot ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                        <img
                          src={activeSlot.image_path}
                          alt={activeSlot.display_name}
                          style={{
                            width: 58,
                            height: 44,
                            objectFit: "contain",
                            flexShrink: 0,
                            filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.45))",
                          }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontFamily: "var(--font-display)",
                              fontSize: 16,
                              fontWeight: 600,
                              color: "#FFFFFF",
                              letterSpacing: "-0.015em",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {activeSlot.display_name}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: "rgba(216, 226, 240, 0.72)",
                              marginTop: 2,
                              whiteSpace: "nowrap",
                            }}
                          >
                            Player {activeSlot.slot_index} ·{" "}
                            {activeSlot.connected
                              ? `${activeSlot.transport_label}${batteryText}`
                              : "Offline profile"}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          playCue("enter");
                          onClose();
                          onOpenStudio();
                        }}
                        className="vg-ps5-header-pill"
                      >
                        Open Studio
                      </button>
                    </div>

                    <div className="ccActions">
                      <button
                        type="button"
                        data-testid="popover-scan-live-btn"
                        onClick={onRefreshLive}
                        className="vg-ps5-mini-pill"
                      >
                        Scan
                      </button>
                      <button
                        type="button"
                        data-testid="popover-vibrate-btn"
                        disabled={Boolean(activeSlot.eco_mode)}
                        onClick={onVibrateTest}
                        className="vg-ps5-mini-pill"
                      >
                        Vibrate
                      </button>
                      <button
                        type="button"
                        data-testid="popover-surprise-btn"
                        disabled={Boolean(activeSlot.eco_mode)} onClick={onSurpriseMe}
                        className="vg-ps5-mini-pill"
                      >
                        Surprise
                      </button>
                      {activeSlot.available_finishes.length > 1 && (
                        <button
                          type="button"
                          title={`Finish: ${currentFinishLabel}`}
                          onClick={() => onChangeFinish(activeSlot.slot_index)}
                          className="vg-ps5-mini-pill"
                          style={{ flex: "1 1 0", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                        >
                          {currentFinishLabel}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onOpenPickerForSlot(activeSlot.slot_index);
                          onClose();
                        }}
                        className="vg-ps5-mini-pill"
                      >
                        Switch
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveSlot(activeSlot.slot_index)}
                        className="vg-ps5-mini-pill vg-ps5-mini-pill-danger"
                        style={{ marginLeft: "auto" }}
                      >
                        Remove
                      </button>
                    </div>
                    {surpriseFeedback && (
                      <div style={{ fontSize: 11.5, color: "#CBD5E1", lineHeight: 1.35 }}>
                        {surpriseFeedback}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                      <div
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 14,
                          background: "rgba(255, 255, 255, 0.08)",
                          display: "grid",
                          placeItems: "center",
                          color: "rgba(232, 240, 252, 0.85)",
                          flexShrink: 0,
                        }}
                      >
                        <Gamepad2 size={22} strokeWidth={1.8} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontFamily: "var(--font-display)", fontSize: 15.5, fontWeight: 600, color: "#FFFFFF" }}>
                          No controller assigned
                        </div>
                        <div style={{ fontSize: 12, color: "rgba(216, 226, 240, 0.68)", marginTop: 2 }}>
                          Connect via USB / 2.4 GHz / BLE
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="popover-add-first-btn"
                      onClick={() => {
                        onOpenPickerForSlot(1);
                        onClose();
                      }}
                      className="vg-ps5-header-pill vg-ps5-header-pill-primary"
                    >
                      + Add
                    </button>
                  </div>
                )}

                {/* Rounded PS5 Player Pills (P1 - P4) */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                  {[1, 2, 3, 4].map((idx) => {
                    const s = slots.find((item) => item.slot_index === idx) ?? null;
                    const isActive = activeSlot?.slot_index === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        data-testid={`popover-slot-${idx}`}
                        title={s ? `Player ${idx}: ${s.display_name}` : `Assign Player ${idx}`}
                        onClick={() => {
                          if (s) onSelectSlot(idx);
                          else {
                            onOpenPickerForSlot(idx);
                            onClose();
                          }
                        }}
                        className={`vg-ps5-slot-pill ${isActive ? "is-active" : ""}`}
                      >
                        P{idx}
                      </button>
                    );
                  })}
                </div>

                {/* 2x3 Iconic PS5 Control Center Squircle Toggle Tiles */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                  {quickTiles.map((tile) => (
                    <button
                      key={tile.id}
                      type="button"
                      data-testid={`popover-tile-${tile.id}`}
                      aria-pressed={tile.active}
                      disabled={tile.disabled}
                      onClick={tile.onClick}
                      className={`vg-ps5-cc-tile ${tile.active ? "is-active" : ""}`}
                    >
                      <span className="vg-ps5-cc-tile-icon">{tile.icon}</span>
                      <span className="vg-ps5-cc-tile-label">{tile.label}</span>
                    </button>
                  ))}
                </div>

                {/* Smooth PS5 Pill Sliders */}
                <div style={{ display: "flex", flexDirection: "column", gap: 11, paddingTop: 2 }}>
                  {activeSlot?.has_rgb && !activeSlot.model_id.startsWith("eightbitdo_") && (!activeSlot.model_id.startsWith("gamesir_")||["home_ring_8k","cyclone_4zone"].includes(getGameSirModelSpec(activeSlot.model_id)?.lightingStyle??"")) && (
                    <PS5PillSlider
                      icon={<Sun size={16} strokeWidth={1.9} />}
                      label="RGB · Draft"
                      value={studioConfig.rgb.brightness}
                      disabled={Boolean(activeSlot?.eco_mode)}
                      eco={Boolean(activeSlot?.eco_mode)}
                      onChange={onChangeRgbBrightness}
                    />
                  )}
                  <PS5PillSlider
                    icon={<Vibrate size={16} strokeWidth={1.9} />}
                    label="Vibration · Draft"
                    value={studioConfig.vibration.masterIntensity}
                    disabled={Boolean(activeSlot?.eco_mode)}
                    eco={Boolean(activeSlot?.eco_mode)}
                    onChange={onChangeMasterVibration}
                  />
                </div>

                {/* Quiet Footer Atmosphere Row */}
                <div
                  data-testid="popover-ambient-panel"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    paddingTop: 8,
                    borderTop: "1px solid rgba(255, 255, 255, 0.10)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span
                      style={{
                        fontSize: 12.5,
                        color: "rgba(218, 228, 242, 0.78)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Atmosphere ·{" "}
                      <span style={{ color: "#F8FAFC", fontWeight: 500 }}>
                        {ambient.livingMode === "still" ? "Still" : activeLivingWorld.name}
                      </span>
                    </span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                      {ambient.livingMode === "evolve" && (
                        <button
                          type="button"
                          data-testid="popover-ambient-next-btn"
                          onClick={() => {
                            playCue("nav");
                            updateAmbient({ livingSeed: ambient.livingSeed + 1 });
                          }}
                          className="vg-ps5-text-btn"
                        >
                          Next
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="popover-ambient-expand-btn"
                        onClick={() => {
                          playCue("nav");
                          setMotionExpanded((v) => !v);
                        }}
                        className="vg-ps5-text-btn"
                      >
                        {motionExpanded ? "Done" : "Tune"}
                      </button>
                    </div>
                  </div>

                  {motionExpanded && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 7, paddingTop: 2 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                        {(
                          [
                            { id: "evolve", label: "Evolve" },
                            { id: "fixed", label: "Fixed" },
                            { id: "still", label: "Still" },
                          ] as { id: LivingBackdropMode; label: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`living-mode-${opt.id}`}
                            onClick={() => {
                              playCue("nav");
                              updateAmbient({ livingMode: opt.id });
                            }}
                            className={`vg-ps5-slot-pill ${ambient.livingMode === opt.id ? "is-active" : ""}`}
                            style={{ height: 28, fontSize: 11.5 }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {ambient.livingMode === "fixed" && (
                        <select
                          data-testid="living-world-select"
                          value={ambient.livingWorldId}
                          onChange={(e) => {
                            playCue("nav");
                            updateAmbient({ livingWorldId: e.target.value as LivingWorldId });
                          }}
                          className="hz-select"
                          style={{ height: 30, fontSize: 11.5, borderRadius: 10 }}
                        >
                          {LIVING_WORLDS.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name} - {w.tagline}
                            </option>
                          ))}
                        </select>
                      )}
                      {ambient.livingMode !== "still" && (
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
                          <button
                            type="button"
                            data-testid="living-dashboard-art-on"
                            onClick={() => {
                              playCue("nav");
                              updateAmbient({ dashboardArt: true });
                            }}
                            className={`vg-ps5-slot-pill ${ambient.dashboardArt ? "is-active" : ""}`}
                            style={{ height: 26, fontSize: 11 }}
                          >
                            Game Art + Worlds
                          </button>
                          <button
                            type="button"
                            data-testid="living-dashboard-art-off"
                            onClick={() => {
                              playCue("nav");
                              updateAmbient({ dashboardArt: false });
                            }}
                            className={`vg-ps5-slot-pill ${!ambient.dashboardArt ? "is-active" : ""}`}
                            style={{ height: 26, fontSize: 11 }}
                          >
                            Pure Worlds
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
           </div>
          </div>
        </div>

        {/* Concept B: PlayStation 5 Rounded Pill Controller Dock */}
        <motion.button
          type="button"
          data-testid="horizon-bottom-controller-pill"
          className="vg-controller-dock vg-ps5-dock-pill"
          aria-expanded={open}
          data-scan-state={isConnected ? "connected" : "scanning"}
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.985 }}
          transition={{ duration: 0.14 }}
          onClick={() => {
            playCue(open ? "back" : "enter");
            onToggleOpen();
          }}
          style={{
            pointerEvents: "auto",
            position: "relative",
            width: 396,
            maxWidth: "calc(100vw - 48px)",
            height: 50,
            padding: "0 12px 0 14px",
            borderRadius: 999,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
            {/* Clean bare controller thumbnail or crisp Gamepad icon */}
            <span
              style={{
                width: 34,
                height: 28,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              {activeSlot ? (
                <img
                  src={activeSlot.image_path}
                  alt={activeSlot.display_name}
                  style={{ width: 34, height: 28, objectFit: "contain" }}
                />
              ) : (
                <Gamepad2 size={20} strokeWidth={1.85} color="rgba(232, 240, 252, 0.88)" />
              )}
            </span>

            {/* Live Connection Status Dot */}
            <span
              className={!isConnected ? "hz-scan-dot-pulse" : undefined}
              style={{
                width: 7.5,
                height: 7.5,
                borderRadius: "50%",
                backgroundColor: isConnected ? "#34D399" : "#7DD3FC",
                boxShadow: isConnected
                  ? "0 0 8px rgba(52, 211, 153, 0.85)"
                  : "0 0 8px rgba(125, 211, 252, 0.75)",
                flexShrink: 0,
              }}
            />

            {/* Crisp Circular Battery Arc + % */}
            <BatteryRingCompact
              pct={activeSlot?.battery_pct}
              connected={isConnected}
              batteryLabel={activeSlot?.battery_label}
              modelId={activeSlot?.model_id}
              nativeSupported={activeSlot?.native_supported}
            />

            {/* Clean Single-Line Controller Name & Status */}
            <span
              style={{
                fontFamily: "var(--font-display)",
                fontSize: 13.5,
                color: "#F8FAFC",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                flex: 1,
                textAlign: "left",
              }}
            >
              <strong style={{ fontWeight: 600 }}>{shortPadName}</strong>
              <span style={{ color: "rgba(212, 222, 238, 0.68)", fontWeight: 400 }}>
                {" · "}
                {activeSlot
                  ? activeSlot.connected
                    ? "Connected"
                    : `P${activeSlot.slot_index} Scanning`
                  : "Scanning"}
              </span>
            </span>
          </span>

          {/* Circular PS5 Chevron Button */}
          <span className="vg-ps5-dock-chevron">
            <motion.span
              style={{ display: "inline-flex" }}
              animate={{ rotate: open ? 180 : 0 }}
              transition={{ duration: 0.18 }}
            >
              <ChevronUp size={15} strokeWidth={2.2} />
            </motion.span>
          </span>
        </motion.button>

        {/* Bottom-Right Media Mini-Bar occupying the bottom-right footer space cleanly */}
        <FloatingMediaWidget open={open} />
      </div>
    </>
  );
});
