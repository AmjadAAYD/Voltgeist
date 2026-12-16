import {useTaskbarPercent} from "./lib/taskbar";
import {LiveController} from "./components/LiveController";
import {useGameProfiles} from "./hooks/useGameProfiles";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { listen } from "@tauri-apps/api/event";
import {
  backend,
  buildHapticsConfigPayload,
  buildPcModeConfigPayload,
  buildStudioApplyPayload,
  isGameSirModel,
  isTauriRuntime,
  type AppState,
  type ConnectionMode,
  type ControllerCatalogEntry,
  type ControllerModelId,
  type DiscordRpcStatus,
  type DiscoveryPreset,
  type ForegroundGameMatch,
  type GuideDaemonConfig,
  type IdentityVaultProfile,
  type PlayerSlot,
  type UpdateCheckResult,
} from "./bridge";
import {
  installGlobalConsoleFeedback,
  isAudioMuted,
  playCue,
  setAudioMuted,
} from "./audio";
import { ControllerZone } from "./views/ControllerZone";
import {
  getVisibleStudioTabs,
  StudioShell,
  type StudioTabId,
} from "./views/StudioShell";
import { ToolsHubView } from "./views/ToolsHubView";
import { PS5ThemeShell, type PS5Section } from "./views/PS5ThemeShell";
import { ChooseControllerView } from "./components/ChooseControllerView";
import { EcoDetailsModal } from "./components/EcoDetailsModal";
import {
  HandleClaimPromptModal,
  shouldShowHandleClaimPrompt,
} from "./components/HandleClaimPromptModal";
import { IntroOverlay, type WakeStage } from "./components/IntroOverlay";
import { UpdateFlowModal } from "./components/UpdateFlowModal";
import { ConsoleContextMenu, type ContextMenuItem } from "./components/ConsoleContextMenu";
import { ThemeRestartModal } from "./components/ThemeRestartModal";
import { TrayQuickPopover } from "./components/TrayQuickPopover";
import { PS5AccessoryPicker } from "./views/ps5/PS5AccessoryPicker";
import { invoke } from "@tauri-apps/api/core";
import { Welcome, useWelcome } from "./components/Welcome";
import { applyLocale } from "./uiText";
import { LANGUAGES, tr, type AppLang } from "./i18n";
import { useFocusModeLock, useFocusModeState } from "./lib/focusMode";
import {
  buildGameSirFullApplyPayload,
  loadGameSirStudioConfig as loadModelConfig,
  loadGameSirWorkspace,
  saveGameSirStudioConfig as saveModelConfig,
} from "./lib/gamesirStorage";
import { bootPreloadDashboardMedia, setOfflineArtworkMode } from "./lib/gameCovers";
import {
  fireTriggerRumbleFrame,
  stopTriggerRumble,
  supportsTriggerRumble,
} from "./lib/triggerRumble";
import { useConsoleNav } from "./hooks/useConsoleNav";
import {
  countStudioConfigDiffs,
  createDefaultStudioConfig,
  sanitizeStudioConfig,
  switchEdgeBank,
  type EdgeSlotIndex,
  type RgbHardwareMode,
  type StudioConfigState,
} from "./views/studio/studioConfig";

export type AppMode = "zone" | "studio" | "tools";
export type AppTheme = "v027" | "ps5";


const THEME_STORAGE_KEY = "voltgeist_ui_theme";
const LANG_STORAGE_KEY = "voltgeist_ui_lang";
const CONFIG_STORAGE_KEY = "voltgeist_studio_config_v2";
const CLOCK_FORMAT_KEY = "voltgeist_clock_24h";
const CACHED_IDENTITY_KEY = "voltgeist_cached_identity";
const DISCORD_ENABLED_KEY = "voltgeist_discord_rpc_enabled";
const DISCORD_TRACK_GAMES_KEY = "voltgeist_discord_rpc_track_games";
const DISCORD_CLIENT_ID_KEY = "voltgeist_discord_rpc_client_id";
const TRAY_POPOVER_MODE_KEY = "voltgeist_tray_popover_mode";
const INTRO_AT_LAUNCH_KEY = "voltgeist_intro_at_launch";
const GUIDE_DAEMON_KEY = "voltgeist_guide_daemon_v1";

function loadGuideDaemonConfig(): GuideDaemonConfig {
  const fallback: GuideDaemonConfig = {
    enabled: true,
    hold_ms: 750,
    quick_combo: "home_rb",
    fullscreen_on_wake: true,
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(GUIDE_DAEMON_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<GuideDaemonConfig>;
    return {
      enabled: parsed.enabled !== false,
      hold_ms:
        typeof parsed.hold_ms === "number"
          ? Math.max(350, Math.min(2000, Math.round(parsed.hold_ms)))
          : 750,
      quick_combo:
        parsed.quick_combo === "home_rb" ||
        parsed.quick_combo === "home_start" ||
        parsed.quick_combo === "double_tap" ||
        parsed.quick_combo === "disabled"
          ? parsed.quick_combo
          : "home_rb",
      fullscreen_on_wake: parsed.fullscreen_on_wake !== false,
    };
  } catch {
    return fallback;
  }
}

function loadBoolPref(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  const saved = window.localStorage.getItem(key);
  if (saved === "1") return true;
  if (saved === "0") return false;
  return fallback;
}

function loadStringPref(key: string): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(key) ?? "";
}

function formatTrayTransport(slot: PlayerSlot | null): string {
  if (!slot || !slot.connected) return "Offline";
  switch (slot.connection) {
    case "bluetooth_ble":
      return "Bluetooth";
    case "dongle24_g":
      return "2.4 GHz";
    case "usb_wired":
      return "USB";
    case "virtual_bridge":
      return "Virtual";
    default:
      return "Offline";
  }
}

function loadCachedIdentity(): IdentityVaultProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CACHED_IDENTITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as IdentityVaultProfile;
    return parsed && typeof parsed.handle === "string" && parsed.handle.trim() ? parsed : null;
  } catch {
    return null;
  }
}

function loadInitialClock24h(): boolean {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(CLOCK_FORMAT_KEY);
    if (saved === "12") return false;
    if (saved === "24") return true;
  }
  return true;
}

function loadInitialLangIdx(): number {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved) {
      const idx = LANGUAGES.indexOf(saved as AppLang);
      if (idx >= 0) return idx;
    }
  }
  return 0;
}

function loadInitialTheme(): AppTheme {
  if (typeof window !== "undefined") {
    const param = new URLSearchParams(window.location.search).get("theme")?.toLowerCase();
    if (param === "ps5" || param === "horizon") return "ps5";
    if (param === "v027" || param === "apex") return "v027";
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "ps5" || saved === "v027") return saved;
  }
  // Horizon is the official Main Theme on fresh launches
  return "ps5";
}

function shouldPlayWakeIntroAtBoot(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get("skipIntro") === "1" || params.get("popover") === "1") return false;
  return loadBoolPref(INTRO_AT_LAUNCH_KEY, true);
}

function stripTransientPcModes(cfg: StudioConfigState): StudioConfigState {
  if (!cfg.pcMode.enabled && !cfg.mouseMode.enabled) return cfg;
  return {
    ...cfg,
    pcMode: { ...cfg.pcMode, enabled: false },
    mouseMode: { ...cfg.mouseMode, enabled: false },
  };
}

function loadStudioConfig(): StudioConfigState {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
      if (raw) {
        return stripTransientPcModes(
          sanitizeStudioConfig(JSON.parse(raw) as Partial<StudioConfigState>)
        );
      }
    } catch {
      return createDefaultStudioConfig();
    }
  }
  return createDefaultStudioConfig();
}

import {PlayLearn} from "./components/PlayLearn";
export function App() {
  const [learning,learn]=useState(false);
  useEffect(()=>{
    const open=()=>learn(true);
    window.addEventListener("vg-learn",open);
    return ()=>window.removeEventListener("vg-learn",open);
  },[]);
  const [legacyConfig] = useState(() => ({ current: loadStudioConfig() }));
  const [appState, setAppState] = useState<AppState | null>(null);
  const [catalog, setCatalog] = useState<ControllerCatalogEntry[]>([]);
  const [presets, setPresets] = useState<DiscoveryPreset[]>([]);
  const [theme] = useState<AppTheme>(() => loadInitialTheme());
  const [mode, setMode] = useState<AppMode>("zone");
  const [ps5Section, setPs5Section] = useState<PS5Section>("games");
  const [focusedPlayer, setFocusedPlayer] = useState<number | null>(null);
  const [studioTab, setStudioTab] = useState<StudioTabId>("dashboard");
  const [savedConfigBaseline, setSavedConfigBaseline] = useState<StudioConfigState>(() =>
    loadStudioConfig()
  );
  const [studioConfig, setStudioConfig] = useState<StudioConfigState>(() =>
    loadStudioConfig()
  );
  const studioConfigRef = useRef(studioConfig);
  studioConfigRef.current = studioConfig;
  const [flipped, setFlipped] = useState(false);
  const [pickerSlot, setPickerSlot] = useState<number | null>(null);
  const [showEcoDetails, setShowEcoDetails] = useState(false);
  const [introAtLaunch, setIntroAtLaunch] = useState(() => loadBoolPref(INTRO_AT_LAUNCH_KEY, true));
  const [showIntro, setShowIntro] = useState(() => shouldPlayWakeIntroAtBoot());
  const [wakeStage, setWakeStage] = useState<WakeStage>(() =>
    shouldPlayWakeIntroAtBoot() ? "waking" : "done"
  );
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const promptedVersion = useRef("");
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [muted, setMuted] = useState(() => isAudioMuted());
  const [languageIdx, setLanguageIdx] = useState(() => loadInitialLangIdx());
  useEffect(() => {
    const lang = LANGUAGES[languageIdx];
    document.documentElement.lang = lang === "PT" ? "pt-BR" : lang === "ZH" ? "zh-CN" : lang.toLowerCase();
    document.documentElement.dir = lang === "AR" ? "rtl" : "ltr";
  }, [languageIdx]);
  const [pendingRestartTheme, setPendingRestartTheme] = useState<AppTheme | null>(null);
  const [guideControlSignal, setGuideControlSignal] = useState(0);
  const [autoUpdate, setAutoUpdate] = useState(()=>loadBoolPref("voltgeist.autoUpdate",true));
  useEffect(()=>{localStorage.setItem("voltgeist.autoUpdate",autoUpdate?"1":"0")},[autoUpdate]);
  const [offlineMode, setOfflineMode] = useState(false);
  const [currentlyPlaying, setCurrentlyPlaying] = useState<ForegroundGameMatch | null>(null);
  const [applyFeedback, setApplyFeedback] = useState<string | null>(null);
  const [clock24h, setClock24h] = useState<boolean>(() => loadInitialClock24h());
  const [clock, setClock] = useState(() => formatClock(new Date(), loadInitialClock24h()));
  const [localIdentity, setLocalIdentity] = useState<IdentityVaultProfile | null>(() =>
    loadCachedIdentity()
  );
  const [identityHydrated, setIdentityHydrated] = useState(false);
  const welcome = useWelcome();
  const [showHandleClaimPrompt, setShowHandleClaimPrompt] = useState(false);
  const handlePromptCheckedRef = useRef(false);
  const [discordEnabled, setDiscordEnabled] = useState<boolean>(() =>
    loadBoolPref(DISCORD_ENABLED_KEY, true)
  );
  const [discordTrackGames, setDiscordTrackGames] = useState<boolean>(() =>
    loadBoolPref(DISCORD_TRACK_GAMES_KEY, true)
  );
  const [discordClientId, setDiscordClientId] = useState<string>(() =>
    loadStringPref(DISCORD_CLIENT_ID_KEY)
  );
  const [discordStatus, setDiscordStatus] = useState<DiscordRpcStatus | null>(null);
  const [trayPopoverMode, setTrayPopoverMode] = useState<boolean>(() =>
    loadBoolPref(TRAY_POPOVER_MODE_KEY, true)
  );
  const [guideDaemonConfig, setGuideDaemonConfig] = useState<GuideDaemonConfig>(() =>
    loadGuideDaemonConfig()
  );
  const [inTrayPopover, setInTrayPopover] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("popover") === "1";
  });
  const pcRuntimeActiveRef = useRef(false);
  useEffect(() => {
    if (!showIntro || inTrayPopover) document.getElementById("vg-arrival")?.setAttribute("hidden", "");
  }, [showIntro, inTrayPopover]);
  const autoRgbReadDoneRef = useRef(false);
  const lastAutoPcSlotKeyRef = useRef<string | null>(null);
  const focusMode = useFocusModeState();
  const classicInputTabs: StudioTabId[] = [
    "buttons",
    "curves",
    "macros",
    "pcmode",
    "mouse",
    "device",
  ];
  useFocusModeLock(
    theme === "v027" && mode === "studio" && classicInputTabs.includes(studioTab),
    `Apex ${studioTab}`
  );
  const [horizonNavEvent, setHorizonNavEvent] = useState<{
    seq: number;
    kind: "left" | "right" | "enter" | "shoulderLeft" | "shoulderRight";
  } | null>(null);

  // Pause CSS animations automatically whenever the window is hidden or minimized to tray
  useEffect(() => {
    if (typeof document === "undefined") return;
    const syncHidden = () => {
      document.documentElement.classList.toggle("x20-window-hidden", document.hidden);
    };
    syncHidden();
    document.addEventListener("visibilitychange", syncHidden);
    return () => {
      document.removeEventListener("visibilitychange", syncHidden);
      document.documentElement.classList.remove("x20-window-hidden");
    };
  }, []);

  // Stable identity callback with equality bailout so Newsroom/Community sync never triggers an App re-render storm
  const handleIdentityChange = useCallback((id: IdentityVaultProfile | null) => {
    if (!id || !id.handle) return;
    setLocalIdentity((prev) => {
      if (
        prev &&
        prev.handle === id.handle &&
        prev.uid === id.uid &&
        prev.role_label === id.role_label &&
        prev.equipped_badge === id.equipped_badge &&
        prev.pfp_url === id.pfp_url && prev.karma === id.karma && prev.uploads === id.uploads &&
        JSON.stringify(prev.badges) === JSON.stringify(id.badges)
      ) {
        return prev;
      }
      try {
        window.localStorage.setItem(CACHED_IDENTITY_KEY, JSON.stringify(id));
      } catch {
        // ignore storage quota
      }
      return id;
    });
  }, []);

  const updateDiscordStatusIfChanged = useCallback((next: DiscordRpcStatus) => {
    setDiscordStatus((prev) => {
      if (
        prev &&
        prev.enabled === next.enabled &&
        prev.track_games === next.track_games &&
        prev.detected_game === next.detected_game &&
        prev.connected_to_discord === next.connected_to_discord &&
        prev.client_id === next.client_id &&
        prev.details === next.details &&
        prev.state === next.state &&
        prev.status_message === next.status_message
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const cleanupFeedback = installGlobalConsoleFeedback();
    setClock(formatClock(new Date(), clock24h));
    const id = setInterval(() => setClock(formatClock(new Date(), clock24h)), 15000);
    return () => {
      cleanupFeedback();
      clearInterval(id);
    };
  }, [clock24h]);

  const handleToggleClockFormat = () => {
    playCue("nav");
    setClock24h((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(CLOCK_FORMAT_KEY, next ? "24" : "12");
      }
      setClock(formatClock(new Date(), next));
      return next;
    });
  };

  useEffect(() => {
    void Promise.all([
      backend.getAppState(),
      backend.getControllerCatalog(),
      backend.getDiscoveryPresets(),
      backend.loadLocalStudioConfig().catch(() => null),
      backend.getLocalCommunityIdentity().catch(() => null),
    ]).then(([state, cat, pre, diskConfigRaw, diskIdentity]) => {
      setAppState(state);
      setCatalog(cat);
      setPresets(pre);
      if (diskIdentity && diskIdentity.handle) {
        setLocalIdentity(diskIdentity);
        try {
          window.localStorage.setItem(CACHED_IDENTITY_KEY, JSON.stringify(diskIdentity));
        } catch {
          // ignore storage quota
        }
      }
      setIdentityHydrated(true);
      if (diskConfigRaw) {
        try {
          const loaded = stripTransientPcModes(
            sanitizeStudioConfig(JSON.parse(diskConfigRaw) as Partial<StudioConfigState>)
          );
          legacyConfig.current = loaded;
          if (!state.slots.length) {
            setSavedConfigBaseline(loaded);
            setStudioConfig(loaded);
          }
        } catch {
          // Keep default config if file is malformed
        }
      }

      const params = new URLSearchParams(window.location.search);
      const view = params.get("view");
      if (params.get("mockUpdate") === "1") {
        setUpdateInfo({
          current_version: "0.029",
          available: {
            tag: "v0.030",
            version: "0.030",
            title: "Voltgeist V0.030 - Windows & Linux Preview",
            page_url: "https://github.com/AmjadAAYD/voltgeist/releases/latest",
            changelog:
              "### What's New in V0.030\n- Native Wayland and X11 bindings, gamepad isolation and rumble forwarding.\n- Gamescope fullscreen and Steam Deck guidance.\n- Per-player hardware checks for all six models from 8BitDo.",
            exe_name: "Voltgeist-V0.030-x64.exe",
            exe_url: "https://github.com/AmjadAAYD/voltgeist/releases/latest",
            exe_size: 24_200_000,
            sums_url: null,
            published_at: new Date().toISOString(),
          },
          checked_url: "https://api.github.com/repos/AmjadAAYD/voltgeist/releases?per_page=30",
          status_message: "Update V0.030 available from GitHub.",
          can_self_install: true,
        });
      }

      if (view === "tools") {
        setMode("tools");
        setPs5Section("games");
      } else if (view === "controllers") {
        setMode("zone");
        setPs5Section("controllers");
      } else if (view === "dashboard") {
        setMode("studio");
        setStudioTab("dashboard");
        setPs5Section("games");
      } else if (
        view === "buttons" ||
        view === "curves" ||
        view === "macros" ||
        view === "vibration" ||
        view === "pcmode" ||
        view === "rgb" ||
        view === "screen" ||
        view === "device" ||
        view === "setups" ||
        view === "community" ||
        view === "mouse"
      ) {
        setMode("studio");
        setStudioTab(view);
        setPs5Section("studio");
      } else if (view === "studio") {
        setMode("studio");
        setStudioTab("buttons");
        setPs5Section("studio");
      } else if (view === "zone") {
        setMode("zone");
        setPs5Section("games");
        setFocusedPlayer(null);
      }
    });
  }, []);

  // Auto-refresh physical USB/2.4GHz/BLE/XInput slots in Tauri (fast native <1ms async call, paused while hidden)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let inFlight = false;
    const pollSlots = async () => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const next = await backend.refreshLiveHardwareSlots();
        if (!active) return;
        setAppState((prev) => {
          if (!prev) return next;
          const prevSig = prev.slots
            .map(
              (s) =>
                `${s.slot_index}:${s.model_id}:${s.display_name}:${s.finish_id}:${s.connected}:${s.connection}:${s.transport_label}:${s.polling_hz}:${s.battery_pct}:${s.battery_label}:${s.firmware}`
            )
            .join("|");
          const nextSig = next.slots
            .map(
              (s) =>
                `${s.slot_index}:${s.model_id}:${s.display_name}:${s.finish_id}:${s.connected}:${s.connection}:${s.transport_label}:${s.polling_hz}:${s.battery_pct}:${s.battery_label}:${s.firmware}`
            )
            .join("|");
          const prevArtCount = prev.games.filter((g) => Boolean(g.cover_data_uri || g.logo_data_uri)).length;
          const nextArtCount = next.games.filter((g) => Boolean(g.cover_data_uri || g.logo_data_uri)).length;
          if (
            prevSig === nextSig &&
            prev.active_slot === next.active_slot &&
            prev.games.length === next.games.length &&
            prevArtCount === nextArtCount
          ) {
            return prev;
          }
          return next;
        });
      } catch {
        // Keep last known slots if a transient USB poll fails
      } finally {
        inFlight = false;
      }
    };
    const bootTimer = window.setTimeout(() => void pollSlots(), 3950);
    window.addEventListener("gamepadconnected", pollSlots);
    const interval = window.setInterval(() => void pollSlots(), 12000);
    const onVis = () => {
      if (!document.hidden) void pollSlots();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      active = false;
      window.removeEventListener("gamepadconnected", pollSlots);
      window.clearTimeout(bootTimer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  // Live-sync PC Mode, Mouse Mode & Keyboard runtime config whenever enabled or edited
  useEffect(() => {
    const shouldRun = Boolean(studioConfig.pcMode.enabled || studioConfig.mouseMode.enabled);
    if (!shouldRun && !pcRuntimeActiveRef.current) return;
    pcRuntimeActiveRef.current = shouldRun;
    const timer = window.setTimeout(() => {
      void backend
        .configurePcMode(buildPcModeConfigPayload(studioConfig))
        .catch(() => {});
    }, 110);
    return () => window.clearTimeout(timer);
  }, [
    studioConfig.pcMode,
    studioConfig.mouseMode,
    studioConfig.remaps,
    studioConfig.turboHz,
    studioConfig.curves,
    studioConfig.triggerStopLevel,
    studioConfig.rapidTriggerMm,
    studioConfig.invertY,
    studioConfig.swapSticks,
    appState?.active_slot,
    appState?.slots.map(s => s.eco_mode).join(","),
  ]);

  useEffect(() => {
    document.documentElement.dataset.offline=String(offlineMode);
    setOfflineArtworkMode(offlineMode);
  }, [offlineMode]);

  useEffect(()=>{
    if(welcome.open && appState && !inTrayPopover && !showIntro && wakeStage==="done") welcome.markShown();
  },[welcome.open,!!appState,inTrayPopover,showIntro,wakeStage]);

  // Claim remains available from the dashboard. Never repeat the setup invitation.
  useEffect(() => {
    if (handlePromptCheckedRef.current || welcome.open === null) return;
    if (welcome.open) { handlePromptCheckedRef.current = true; return; }
    if (!identityHydrated || !appState || inTrayPopover) return;
    if (showIntro || wakeStage !== "done") return;
    handlePromptCheckedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const forceTest = params.get("testHandlePrompt") === "1";
    if (!forceTest || localIdentity?.handle) return;
    if (shouldShowHandleClaimPrompt()) {
      setShowHandleClaimPrompt(true);
    }
  }, [welcome.open, identityHydrated, appState, inTrayPopover, showIntro, wakeStage, localIdentity?.handle]);

  // Console Boot Preloader: as soon as appState.games arrives at launch (while the 4.3s Wake Intro
  // plays), resolve official update art and pre-decode all visible dashboard wallpapers & logos so
  // every wallpaper is finalized on frame 0 and switching games has 0ms decode lag.
  const preloadedGamesSigRef = useRef<string>("");
  useEffect(() => {
    const list = appState?.games;
    if (!list || list.length === 0) return;
    const sig = list
      .map((g) => `${g.id}:${g.hero_data_uri ? 1 : 0}:${g.cover_data_uri ? 1 : 0}`)
      .join("|");
    if (sig === preloadedGamesSigRef.current) return;
    preloadedGamesSigRef.current = sig;
    if(showIntro){preloadedGamesSigRef.current="";return}
    const timer=setTimeout(()=>void bootPreloadDashboardMedia(list, 4),500);
    return ()=>{clearTimeout(timer);preloadedGamesSigRef.current=""};
  }, [appState?.games,showIntro]);

  // Silent startup GitHub release check against AmjadAAYD/voltgeist
  useEffect(() => {
    if (!autoUpdate || offlineMode || inTrayPopover || showIntro) return;
    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("mockUpdate") === "1"
    ) {
      return;
    }
    let active = true;
    try{
      if(localStorage.getItem("voltgeist.expected.version")==="0.029")localStorage.removeItem("voltgeist.expected.version");
    }catch{}
    let last=0;
    const check=()=>{
      if(document.hidden || Date.now()-last<30*60_000)return;
      last=Date.now();
      void backend
        .checkForGitHubUpdates()
        .then((res) => {
          if (active && (res.available||res.status_message.includes("newest version"))) {
            setUpdateInfo(res);
            if (res.available && promptedVersion.current !== res.available.version) {
              promptedVersion.current = res.available.version;
              setShowUpdateModal(true);
            }
          }
        })
        .catch(() => {});
    };
    const timer=setTimeout(check,6500);
    const interval=setInterval(check,30*60_000);
    window.addEventListener("focus",check);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus",check);
      active = false;
      window.clearTimeout(timer);
    };
  }, [autoUpdate, offlineMode, inTrayPopover, showIntro]);

  // Keep local signed-in user marked online in Community Workshop while app is running online
  useEffect(() => {
    if (offlineMode) return;
    const ping = () => {
      void backend.communityPulse().catch(() => {});
    };
    const startTimer = window.setTimeout(ping, 6000);
    const interval = window.setInterval(ping, 45_000);
    return () => {
      window.clearTimeout(startTimer);
      window.clearInterval(interval);
    };
  }, [offlineMode]);

  const activeSlot =
    appState?.slots.find((s) => s.slot_index === appState.active_slot) ??
    appState?.slots.find(s=>s.connected) ??
    null;

  const profileNotice=useGameProfiles(activeSlot,currentlyPlaying?.matched_game_title??null,studioConfig);
  const charge = useRef(new Map<string,number>());
  useEffect(()=>{
    if(!isTauriRuntime())return;
    for(const slot of appState?.slots ?? []){
      const key = slot.slot_index+":"+slot.model_id;
      const level = slot.battery_pct;
      if(!slot.connected||level==null) continue;
      const previous = charge.current.get(key);
      charge.current.set(key,level);
      if(localStorage.getItem("voltgeist.battery")==="off") continue;
      const low = [20,10].some(threshold=>(previous??101)>threshold && level<=threshold);
      if((low&&!/charging/i.test(slot.battery_label))||(level===100&&previous!==undefined&&previous<100)){
        void invoke("battery_alert",{slot:slot.slot_index,level}).catch(console.warn);
      }
    }
  },[appState?.slots]);
  // Live 4-motor WebView2 trigger-rumble bridge whenever Audio Haptics is running
  // (drives independent LT/RT trigger motors over BT/Impulse Triggers without XInput clobbering them)
  useEffect(() => {
    const slotIndex = activeSlot?.slot_index ?? 1;
    const eco = Boolean(activeSlot?.eco_mode);
    const active = Boolean(studioConfig.vibration.universalHaptics && !eco);
    if (!active) {
      void backend.setWasapiTriggerRumbleOwner(false).catch(() => {});
      void stopTriggerRumble(slotIndex);
      return;
    }

    let cancelled = false;
    let ownsTriggerRumble = false;
    let inFlight = false;

    const releaseOwner = () => {
      if (ownsTriggerRumble) {
        ownsTriggerRumble = false;
        void backend.setWasapiTriggerRumbleOwner(false).catch(() => {});
      }
    };

    const tick = async () => {
      if (cancelled || inFlight) return;
      const focused = typeof document !== "undefined" && !document.hidden && document.hasFocus();
      if (!focused || !supportsTriggerRumble(slotIndex)) {
        releaseOwner();
        return;
      }
      inFlight = true;
      try {
        const st = await backend.getWasapiHapticsStatus();
        if (cancelled) return;
        const a = st.last_telemetry?.analysis;
        if (!st.running || !a) {
          releaseOwner();
          return;
        }
        if (!ownsTriggerRumble) {
          ownsTriggerRumble = true;
          await backend.setWasapiTriggerRumbleOwner(true).catch(() => {});
        }
        const ok = fireTriggerRumbleFrame(
          slotIndex,
          a.left_grip_out,
          a.right_grip_out,
          a.left_trig_out,
          a.right_trig_out,
          160
        );
        if (!ok) {
          releaseOwner();
        }
      } catch {
        releaseOwner();
      } finally {
        inFlight = false;
      }
    };

    const interval = window.setInterval(() => void tick(), 50);
    const onBlur = () => releaseOwner();
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onBlur);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onBlur);
      releaseOwner();
      void stopTriggerRumble(slotIndex);
    };
  }, [studioConfig.vibration.universalHaptics, activeSlot?.slot_index, activeSlot?.eco_mode]);

  // Load the selected model before starting any virtual output. Never save a
  // transient connection toggle or a different model's profile to the shared legacy file.
  const previousPlayer = useRef("");
  useEffect(() => {
    const key = activeSlot ? [activeSlot.slot_index, activeSlot.model_id].join("/") : "";
    const changed = previousPlayer.current !== key;
    previousPlayer.current = key;
    if (changed) {
      lastAutoPcSlotKeyRef.current = null;
      if (activeSlot) {
        const cfg = stripTransientPcModes(loadModelConfig(activeSlot.model_id, legacyConfig.current));
        setSavedConfigBaseline(cfg);
        setStudioConfig(cfg);
        setApplyFeedback(null);
      }
    }
    if (!activeSlot?.connected) {
      lastAutoPcSlotKeyRef.current = null;
      if (pcRuntimeActiveRef.current) {
        pcRuntimeActiveRef.current = false;
        setStudioConfig(stripTransientPcModes);
        void backend.stopPcModeRuntime().catch(() => {});
      }
      return;
    }
    if (lastAutoPcSlotKeyRef.current === key) return;
    lastAutoPcSlotKeyRef.current = key;
    if (!activeSlot.native_supported && activeSlot.model_id !== "x01") {
      setStudioConfig(prev => ({ ...prev, pcMode: { ...prev.pcMode, enabled: true } }));
      setSavedConfigBaseline(prev => ({ ...prev, pcMode: { ...prev.pcMode, enabled: true } }));
      setApplyFeedback("PC Mode requested for " + activeSlot.display_name + ". Check output in PC Mode.");
    }
  }, [activeSlot?.slot_index, activeSlot?.model_id, activeSlot?.connected, activeSlot?.native_supported]);

  // Guard Apex studio tabs so unsupported RGB/Screen tabs never remain active after switching controllers
  useEffect(() => {
    if (!activeSlot) return;
    if (studioTab === "rgb" && !activeSlot.has_rgb) {
      setStudioTab(theme === "ps5" ? "buttons" : "dashboard");
    } else if (studioTab === "screen" && !activeSlot.has_screen) {
      setStudioTab(theme === "ps5" ? "buttons" : "dashboard");
    }
  }, [activeSlot?.model_id, activeSlot?.has_rgb, activeSlot?.has_screen, studioTab, theme]);

  // Automatically read live BLE telemetry from native wireless controllers on startup / reconnect + every 60s:
  // - KeyLinker BLE (X20 Pro, X20, Generic KeyLinker): 4-level battery + RGB lighting
  // - KRLY / QMacro BLE GATT (EasySMX X10): live 0-100% battery (0x31) + firmware (0x84)
  useEffect(() => {
    if (!isTauriRuntime() || !activeSlot || !activeSlot.connected) {
      autoRgbReadDoneRef.current = false;
      return;
    }
    const isX10Krly = activeSlot.model_id === "x10";
    const isKeyLinkerModel =
      activeSlot.model_id !== "x01" &&
      activeSlot.model_id !== "d10" &&
      !activeSlot.model_id.startsWith("eightbitdo_") &&
      !isGameSirModel(activeSlot.model_id) &&
      (activeSlot.has_rgb ||
        activeSlot.model_id === "x20_pro" ||
        activeSlot.model_id === "x20" ||
        activeSlot.model_id === "generic_keylinker");

    if (!isX10Krly && !isKeyLinkerModel) return;

    let cancelled = false;
    const syncLiveBle = (syncRgb: boolean) => {
      if (cancelled || document.hidden) return;
      if (isX10Krly) {
        void backend
          .x10ReadKrlySnapshot()
          .then((snap) => {
            if (cancelled || !snap.connected) return;
            const livePct = snap.battery?.percent ?? null;
            const liveCharging = Boolean(snap.battery?.charging);
            const liveFw = snap.version?.firmware ?? null;
            if (livePct != null || liveFw) {
              setAppState((prev) => {
                if (!prev) return prev;
                const targetIdx = activeSlot.slot_index;
                const nextSlots = prev.slots.map((s) => {
                  if (s.slot_index !== targetIdx) return s;
                  const nextPct = livePct ?? s.battery_pct;
                  const nextLabel =
                    livePct != null
                      ? liveCharging
                        ? `${livePct}% · Charging`
                        : `${livePct}%`
                      : s.battery_label;
                  return {
                    ...s,
                    battery_pct: nextPct,
                    battery_label: nextLabel,
                    firmware: liveFw || s.firmware,
                  };
                });
                return { ...prev, slots: nextSlots };
              });
            }
          })
          .catch(() => {});
        return;
      }

      void backend
        .bleReadControllerLighting()
        .then((live) => {
          if (cancelled || !live.connected) {
            if (syncRgb) autoRgbReadDoneRef.current = false;
            return;
          }
          if (live.battery_pct != null || live.firmware) {
            setAppState((prev) => {
              if (!prev) return prev;
              const targetIdx = activeSlot.slot_index;
              const nextSlots = prev.slots.map((s) => {
                if (s.slot_index !== targetIdx) return s;
                const nextPct = live.battery_pct ?? s.battery_pct;
                const nextLabel =
                  live.battery_pct != null
                    ? live.charging
                      ? `${live.battery_pct}% · Charging`
                      : `${live.battery_pct}%`
                    : s.battery_label;
                return {
                  ...s,
                  battery_pct: nextPct,
                  battery_label: nextLabel,
                  firmware: live.firmware || s.firmware,
                };
              });
              return { ...prev, slots: nextSlots };
            });
          }
          if (syncRgb && activeSlot.has_rgb && !activeSlot.eco_mode) {
            const currentRgb = studioConfigRef.current.rgb;
            if (currentRgb.effect !== "none" && currentRgb.mode !== "Off") {
              void backend
                .bleStartRgbEffect(
                  {
                    effect: currentRgb.effect,
                    color_hex: currentRgb.colorHex,
                    palette: currentRgb.palette,
                    brightness: currentRgb.brightness,
                    speed: currentRgb.speed,
                    write_cap_hz: currentRgb.writeCap,
                    idle_timeout_sec: currentRgb.idleTimeoutSec,
                    audio_style: currentRgb.audioStyle,
                    audio_sensitivity: currentRgb.audioSensitivity,
                    beat_flash_boost: currentRgb.beatFlashBoost,
                  }
                )
                .catch(() => {});
            } else {
              const modeMap: Record<string, RgbHardwareMode> = {
                Off: "Off",
                Rainbow: "Rainbow",
                Solid: "Solid",
                Breathe: "Breathe",
                Cycle: "Cycle",
              };
              const mappedMode = modeMap[live.mode_label] ?? "Solid";
              setStudioConfig((prev) => {
                if (prev.rgb.effect !== "none" && prev.rgb.mode !== "Off") {
                  return prev;
                }
                const next: StudioConfigState = {
                  ...prev,
                  rgb: {
                    ...prev.rgb,
                    colorHex: live.hex,
                    brightness: live.brightness_pct,
                    mode: mappedMode,
                    effect: "none",
                  },
                };
                setSavedConfigBaseline(next);
                return next;
              });
              setApplyFeedback(live.summary);
            }
          }
        })
        .catch(() => {
          if (syncRgb) autoRgbReadDoneRef.current = false;
        });
    };

    const initialSyncRgb = true;
    
    const bootTimer = window.setTimeout(() => { autoRgbReadDoneRef.current = true; void syncLiveBle(initialSyncRgb) }, 4200);
    const pollTimer = window.setInterval(() => syncLiveBle(!autoRgbReadDoneRef.current), 60_000);
    return () => {
      cancelled = true;
      window.clearTimeout(bootTimer);
      window.clearInterval(pollTimer);
    };
  }, [activeSlot?.slot_index, activeSlot?.connected, activeSlot?.has_rgb, activeSlot?.eco_mode, activeSlot?.model_id]);

  const slotsPresenceSig = (appState?.slots ?? [])
    .map((s) => `${s.slot_index}:${s.model_id}:${s.display_name}:${s.connected ? 1 : 0}`)
    .join("|");

  // Keep Windows System Tray (connection dimming, live battery bar, rich tooltip),
  const taskbarPercent = useTaskbarPercent();
  // ITaskbarList3 progress/low-battery overlay, and Discord Rich Presence continuously synced.
  useEffect(() => {
    if (!appState) return;
    const profileSlot = studioConfig.activeEdgeSlot;
    const profileName = studioConfig.edgeSlotNames[profileSlot] || "Default";
    const connected = Boolean(activeSlot?.connected);
    const controllerName = activeSlot?.display_name ?? "";
    const transport = formatTrayTransport(activeSlot);
    const batteryPct = connected ? (activeSlot?.battery_pct ?? null) : null;
    const charging = connected && Boolean(activeSlot?.battery_label?.toLowerCase().includes("charg"));
    const rgbEnabled = studioConfig.rgb.mode !== "Off" && !activeSlot?.eco_mode;


    void backend
      .updateTrayAndTaskbar({
        tab_percent: taskbarPercent,
        controller_name: controllerName || "Voltgeist Controller",
        connected,
        transport,
        battery_pct: batteryPct,
        charging,
        profile_slot: profileSlot,
        profile_name: profileName,
        rgb_enabled: rgbEnabled,
        eco_mode: Boolean(activeSlot?.eco_mode),
      })
      .catch(() => {});

  }, [Boolean(appState),activeSlot?.display_name,activeSlot?.connected,activeSlot?.connection,
    activeSlot?.battery_pct,activeSlot?.battery_label,activeSlot?.eco_mode,studioConfig.activeEdgeSlot,
    studioConfig.edgeSlotNames,studioConfig.rgb.mode,taskbarPercent]);

  useEffect(() => {
    if (!appState) return;
    const profileSlot = studioConfig.activeEdgeSlot;
    const profileName = studioConfig.edgeSlotNames[profileSlot] || "Default";
    const connected = Boolean(activeSlot?.connected);
    const controllerName = activeSlot?.display_name ?? "";
    const transport = formatTrayTransport(activeSlot);
    const batteryPct = connected ? (activeSlot?.battery_pct ?? null) : null;
    const extraControllers = (appState.slots ?? []).filter(s=>s.slot_index!==activeSlot?.slot_index && s.connected).map(s=>s.display_name);
    void backend
      .updateDiscordPresence({
        enabled: discordEnabled && !offlineMode,
        track_games: discordTrackGames,
        client_id: discordClientId.trim(),
        controller_name: controllerName,
        model_id: activeSlot?.model_id ?? "",
        connected,
        transport,
        battery_pct: batteryPct,
        polling_hz: activeSlot?.polling_hz ?? 0,
        extra_controllers: extraControllers,
        profile_name: profileName,
        active_game: null,
        theme_name: theme === "ps5" ? "Horizon" : "Apex",
      })
      .then((status) => updateDiscordStatusIfChanged(status))
      .catch(() => {});
  }, [
    Boolean(appState),
    appState?.active_slot,
    slotsPresenceSig,
    activeSlot?.slot_index,
    activeSlot?.model_id,
    activeSlot?.display_name,
    activeSlot?.finish_id,
    activeSlot?.connected,
    activeSlot?.connection,
    activeSlot?.battery_pct,
    activeSlot?.battery_label,
    activeSlot?.polling_hz,
    activeSlot?.eco_mode,
    theme,
    studioConfig.activeEdgeSlot,
    studioConfig.edgeSlotNames,
    studioConfig.rgb.mode,
    offlineMode,
    discordEnabled,
    discordTrackGames,
    discordClientId,
    updateDiscordStatusIfChanged,
  ]);

  // Refresh live Discord RPC status every 6s while visible so Settings & Quick Blade show exact live detected game
  useEffect(() => {
    if (!isTauriRuntime() || !discordEnabled || offlineMode) return;
    let active = true;
    const pollStatus = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      void backend
        .getDiscordPresenceStatus()
        .then((st) => {
          if (active) updateDiscordStatusIfChanged(st);
        })
        .catch(() => {});
    };
    const id = window.setInterval(pollStatus, 6000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [discordEnabled, offlineMode, updateDiscordStatusIfChanged]);

  useEffect(() => {
    void backend.setTrayPopoverMode(trayPopoverMode).catch(() => {});
  }, [trayPopoverMode]);

  useEffect(() => {
    void backend.setGuideDaemonConfig(guideDaemonConfig).catch(() => {});
  }, [guideDaemonConfig]);

  const handleUpdateGuideDaemonConfig = (patch: Partial<GuideDaemonConfig>) => {
    setGuideDaemonConfig((prev) => {
      const next: GuideDaemonConfig = { ...prev, ...patch };
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(GUIDE_DAEMON_KEY, JSON.stringify(next));
        } catch {
          // ignore storage quota
        }
      }
      return next;
    });
  };

  const handleToggleDiscord = () => {
    playCue("button");
    setDiscordEnabled((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(DISCORD_ENABLED_KEY, next ? "1" : "0");
      }
      return next;
    });
  };

  const handleToggleDiscordTrackGames = () => {
    playCue("button");
    setDiscordTrackGames((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(DISCORD_TRACK_GAMES_KEY, next ? "1" : "0");
      }
      return next;
    });
  };

  const handleChangeDiscordClientId = (id: string) => {
    setDiscordClientId(id);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(DISCORD_CLIENT_ID_KEY, id);
    }
  };

  const handleToggleTrayPopoverMode = () => {
    playCue("button");
    setTrayPopoverMode((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(TRAY_POPOVER_MODE_KEY, next ? "1" : "0");
      }
      return next;
    });
  };

  const handlePreviewTrayPopover = () => {
    if (isTauriRuntime()) {
      void backend.trayShowPopover().catch(() => {});
    } else {
      setInTrayPopover(true);
    }
  };

  const handleQuickSelectProfileBank = (bank: EdgeSlotIndex) => {
    const nextCfg = switchEdgeBank(studioConfig, bank);
    const cleanSnapshot: StudioConfigState = { ...nextCfg, dirtyCount: 0 };
    setSavedConfigBaseline(cleanSnapshot);
    setStudioConfig(cleanSnapshot);
    if (activeSlot && !saveModelConfig(activeSlot.model_id, cleanSnapshot)) {
      setApplyFeedback("Unable to save this profile. Check available storage.");
      return;
    }
    if (activeSlot?.connected && activeSlot.native_supported && !isGameSirModel(activeSlot.model_id)) {
      void backend
        .applyStudioConfig(activeSlot.slot_index, buildStudioApplyPayload(cleanSnapshot))
        .catch(() => {});
    }
  };

  const handleQuickToggleRgb = () => {
    if (!activeSlot?.has_rgb || activeSlot?.eco_mode || isGameSirModel(activeSlot.model_id)) return;
    playCue("button");
    const nextMode = studioConfig.rgb.mode === "Off" ? "Solid" : "Off";
    const nextCfg: StudioConfigState = {
      ...studioConfig,
      rgb: { ...studioConfig.rgb, mode: nextMode },
      dirtyCount: 0,
    };
    setSavedConfigBaseline(nextCfg);
    setStudioConfig(nextCfg);
    saveModelConfig(activeSlot.model_id, nextCfg);
    void backend
      .bleApplyLightingFast(nextCfg.rgb.colorHex, nextMode, nextCfg.rgb.brightness)
      .catch(() => {});
  };

  const handleQuickSleepController = () => {
    playCue("back");
    const targetSlot = activeSlot?.slot_index ?? 1;
    void backend
      .sleepActiveController(targetSlot)
      .then((msg) => {
        setApplyFeedback(msg);
        return backend.refreshLiveHardwareSlots();
      })
      .then((nextState) => setAppState(nextState))
      .catch(() => {});
  };

  const trayActionHandlersRef = useRef({
    switchProfile: handleQuickSelectProfileBank,
    toggleRgb: handleQuickToggleRgb,
    toggleEco: () => {
      if (activeSlot) void handleToggleEco(activeSlot.slot_index);
    },
    sleepController: handleQuickSleepController,
  });
  trayActionHandlersRef.current = {
    switchProfile: handleQuickSelectProfileBank,
    toggleRgb: handleQuickToggleRgb,
    toggleEco: () => {
      if (activeSlot) void handleToggleEco(activeSlot.slot_index);
    },
    sleepController: handleQuickSleepController,
  };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlistenPopover: (() => void) | null = null;
    let unlistenAction: (() => void) | null = null;
    let unlistenConsoleWake: (() => void) | null = null;
    let unlistenGamesRefreshed: (() => void) | null = null;
    let unlistenSlotsUpdated: (() => void) | null = null;
    let unlistenPcDisconnected: (() => void) | null = null;

    void listen<AppState>("app-state-games-refreshed", (event) => {
      if (event.payload) {
        setAppState(event.payload);
      }
    }).then((fn) => {
      unlistenGamesRefreshed = fn;
    });

    void listen<{ slots: AppState["slots"]; active_slot: number }>(
      "app-state-slots-updated",
      (event) => {
        if (!event.payload) return;
        const { slots, active_slot } = event.payload;
        setAppState((prev) => (prev ? { ...prev, slots, active_slot } : prev));
      }
    ).then((fn) => {
      unlistenSlotsUpdated = fn;
    });

    void listen<{ slot_index: number }>("pc-mode-auto-disconnected", () => {
      setStudioConfig((prev) => ({
        ...prev,
        pcMode: { ...prev.pcMode, enabled: false },
        mouseMode: { ...prev.mouseMode, enabled: false },
      }));
    }).then((fn) => {
      unlistenPcDisconnected = fn;
    });

    void listen<boolean>("tray-popover-mode", (event) => {
      const nextPopover = Boolean(event.payload);
      setInTrayPopover(nextPopover);
      if (nextPopover) {
        setShowIntro(false);
        setWakeStage("done");
      }
    }).then((fn) => {
      unlistenPopover = fn;
    });

    void listen<boolean>("guide-console-wake", (event) => {
      const replayWake = Boolean(event.payload);
      setInTrayPopover(false);
      setPs5Section("games");
      setMode("zone");
      if (replayWake) {
        setWakeStage("waking");
        setShowIntro(true);
      } else {
        setWakeStage("done");
      }
    }).then((fn) => {
      unlistenConsoleWake = fn;
    });

    void listen<{ kind: string; value?: number | null }>("tray-action", (event) => {
      const payload = event.payload;
      if (!payload) return;
      if (payload.kind === "switch_profile") {
        const bank = Math.max(1, Math.min(4, Number(payload.value ?? 1))) as EdgeSlotIndex;
        trayActionHandlersRef.current.switchProfile(bank);
      } else if (payload.kind === "toggle_rgb") {
        trayActionHandlersRef.current.toggleRgb();
      } else if (payload.kind === "toggle_eco") {
        trayActionHandlersRef.current.toggleEco();
      } else if (payload.kind === "sleep_controller") {
        trayActionHandlersRef.current.sleepController();
      }
    }).then((fn) => {
      unlistenAction = fn;
    });

    return () => {
      unlistenPopover?.();
      unlistenAction?.();
      unlistenConsoleWake?.();
      unlistenGamesRefreshed?.();
      unlistenSlotsUpdated?.();
      unlistenPcDisconnected?.();
    };
  }, []);

  // Live "Currently Playing" game detector (starts after wake intro, polls every 4s while visible)
  useEffect(() => {
    let alive = true;
    const poll = () => {
      if (!alive) return;
      void backend
        .detectForegroundGame()
        .then((match) => {
          if (!alive) return;
          const next = match?.matched_game_title ? match : null;
          setCurrentlyPlaying((prev) => {
            const prevTitle = prev?.matched_game_title ?? null;
            const nextTitle = next?.matched_game_title ?? null;
            if (prevTitle === nextTitle && prev?.window_title === next?.window_title && prev?.recommended_profile === next?.recommended_profile) return prev;
            return next;
          });
        })
        .catch(() => {});
    };
    const bootTimer = window.setTimeout(poll, 5000);
    const id = window.setInterval(poll, 4500);
    const onFocus = () => poll();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.clearTimeout(bootTimer);
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const handleCheckUpdatesNow = async () => {
    playCue("button");
    setCheckingUpdates(true);
    try {
      const res = offlineMode ? await Promise.resolve({current_version:"0.029",available:null,can_self_install:false,checked_url:"",status_message:"Go online to check GitHub for updates."}) : await backend.checkForGitHubUpdates();
      setUpdateInfo(res);
      setShowUpdateModal(true);
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleUpdateConfig = (
    updater: (prev: StudioConfigState) => StudioConfigState
  ) => {
    setStudioConfig((prev) => {
      const updated = updater(prev);
      const next = {
        ...updated,
        dirtyCount: countStudioConfigDiffs(updated, savedConfigBaseline),
      };
      if (activeSlot && (isGameSirModel(activeSlot.model_id) || activeSlot.model_id === "x01")) {
        saveModelConfig(activeSlot.model_id, next);
      }
      return next;
    });
  };

  const applyGeneration=useRef(0);
  useEffect(()=>{applyGeneration.current++},[activeSlot?.model_id,activeSlot?.slot_index]);
  const handleApplyConfig = () => {
    const request=++applyGeneration.current;
    const result=(sent:boolean,message:string)=>{
      if(request!==applyGeneration.current)return;
      setApplyFeedback((sent?"":"Saved locally · Retry device sync · ")+message)
    };
    const failed=(err:unknown)=>result(false,err instanceof Error?err.message:String(err));
    playCue("enter");
    const targetSlot = activeSlot?.slot_index ?? 1;
    const payload = buildStudioApplyPayload(studioConfig);
    const cleanSnapshot: StudioConfigState = { ...studioConfig, dirtyCount: 0 };
    if (!activeSlot || !saveModelConfig(activeSlot.model_id, cleanSnapshot)) {
      setApplyFeedback(activeSlot ? "Unable to save this profile. Check available storage." : "Select a controller first.");
      return;
    }
    setSavedConfigBaseline(cleanSnapshot);
    setStudioConfig(cleanSnapshot);
    if (cleanSnapshot.pcMode.enabled) {
      void backend.configurePcMode(buildPcModeConfigPayload(cleanSnapshot)).catch(() => {});
    }
    if (cleanSnapshot.vibration.universalHaptics) {
      void backend
        .updateWasapiHapticsConfig(
          targetSlot,
          buildHapticsConfigPayload(cleanSnapshot),
          Boolean(activeSlot?.eco_mode)
        )
        .catch(() => {});
    }
    if (activeSlot?.model_id === "x01") {

      setApplyFeedback("X01 profile saved on this PC. Use the wired reader and PC Mode for virtual output.");
      return;
    }
    if (activeSlot.model_id.startsWith("eightbitdo_") || !activeSlot.connected) {
      setApplyFeedback(activeSlot.display_name + " profile saved on this PC. " +
        (!activeSlot.connected ? "Controller offline." : "Use PC Mode for virtual output."));
      return;
    }
    setApplyFeedback("Saved locally · Sending to controller…");
    if (isGameSirModel(activeSlot.model_id)) {
      const gsWs = loadGameSirWorkspace(activeSlot.model_id);
      const fullPayload = buildGameSirFullApplyPayload(
        activeSlot.model_id,
        activeSlot.eco_mode,
        cleanSnapshot,
        gsWs
      );
      void backend
        .gamesirApplyFullConfig(fullPayload)
        .then(rep=>result(rep.hardware_written,rep.summary)).catch(failed);
      return;
    }
    void backend
      .applyStudioConfig(targetSlot, payload)
      .then((rep) => {
        result(rep.write_unlocked && rep.packet_count > 0, rep.summary);
        if (
          activeSlot.has_rgb &&
          !activeSlot.eco_mode &&
          cleanSnapshot.rgb.effect !== "none" &&
          cleanSnapshot.rgb.mode !== "Off"
        ) {
          void backend
            .bleStartRgbEffect(
              {
                effect: cleanSnapshot.rgb.effect,
                color_hex: cleanSnapshot.rgb.colorHex,
                palette: cleanSnapshot.rgb.palette,
                brightness: cleanSnapshot.rgb.brightness,
                speed: cleanSnapshot.rgb.speed,
                write_cap_hz: cleanSnapshot.rgb.writeCap,
                idle_timeout_sec: cleanSnapshot.rgb.idleTimeoutSec,
                audio_style: cleanSnapshot.rgb.audioStyle,
                audio_sensitivity: cleanSnapshot.rgb.audioSensitivity,
                beat_flash_boost: cleanSnapshot.rgb.beatFlashBoost,
              }
            )
            .catch(() => {});
        }
      })
      .catch(failed);
  };

  const handleSelectTheme = (next: AppTheme) => {
    if (next === theme) return;
    playCue("enter");
    setPendingRestartTheme(next);
  };

  const handleConfirmThemeRestart = () => {
    if (!pendingRestartTheme) return;
    const next = pendingRestartTheme;
    setPendingRestartTheme(null);
    void backend.restartApp(next);
  };

  const handleToggleMuted = () => {
    const next = !muted;
    setAudioMuted(next);
    setMuted(next);
    if (!next) {
      playCue("enter");
    }
  };

  const handleSelectLanguage = (code: AppLang) => {
    const idx = LANGUAGES.indexOf(code);
    if (idx < 0) return;
    playCue("nav");
    applyLocale(code);
    setLanguageIdx(idx);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LANG_STORAGE_KEY, code);
    }
  };

  const handleCycleLanguage = () => {
    playCue("nav");
    applyLocale(LANGUAGES[(languageIdx+1)%LANGUAGES.length]);
    setLanguageIdx((i) => {
      const next = (i + 1) % LANGUAGES.length;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(LANG_STORAGE_KEY, LANGUAGES[next]);
      }
      return next;
    });
  };

  const handleFocusPlayer = async (slotIndex: number | null) => {
    playCue("nav");
    setFocusedPlayer(slotIndex);
    if (
      slotIndex !== null &&
      appState?.slots.some((s) => s.slot_index === slotIndex)
    ) {
      setAppState(await backend.selectSlot(slotIndex));
    }
  };

  const handleOpenStudio = async (
    slotIndex: number,
    initialTab: StudioTabId = "dashboard"
  ) => {
    playCue("enter");
    if (appState?.slots.some((s) => s.slot_index === slotIndex)) {
      setAppState(await backend.selectSlot(slotIndex));
    }
    setStudioTab(initialTab);
    setFlipped(false);
    setMode("studio");
  };

  const handleAssignSlot = async (
    slotIndex: number,
    modelId: ControllerModelId,
    connection: ConnectionMode,
    enterStudio = false,
    finishId?: string
  ) => {
    playCue("enter");
    let next = await backend.addControllerToSlot(
      slotIndex,
      modelId,
      null,
      connection
    );
    if (finishId && next.slots.find(s=>s.slot_index===slotIndex)?.finish_id!==finishId) {
      next=await backend.setSlotFinish(slotIndex,finishId);
    }
    setAppState(next);
    setFocusedPlayer(slotIndex);
    setPickerSlot(null);
    const assigned = next.slots.find((s) => s.slot_index === slotIndex);
    if (assigned?.model_id === "x01") {
      setApplyFeedback("X01 assigned. Choose its wired input in Studio.");
    } else if (assigned && assigned.connected && !assigned.native_supported) {
      setApplyFeedback(assigned.display_name + " selected.");
    } else if (assigned && !assigned.connected && !assigned.native_supported) {
      setApplyFeedback(
        `${assigned.display_name} assigned offline. Connect your controller to auto-enable PC Mode.`
      );
    } else if (assigned) {
      if (assigned.model_id === "x10") {
        setApplyFeedback("EasySMX X10 active: Native KRLY BLE GATT (0xFF00) ready.");
      } else if (assigned.model_id === "d10") {
        setApplyFeedback("EasySMX D10 active: Native Direct USB / WinUSB (PadLab) ready.");
      } else {
        setApplyFeedback(null);
      }
    }
    if (enterStudio) {
      if (theme === "ps5") {
        setPs5Section("studio");
        setStudioTab("buttons");
      } else {
        setStudioTab("dashboard");
        setMode("studio");
      }
    }
  };

  const handleRemoveSlot = async (slotIndex: number) => {
    playCue("back");
    const wasActiveOrLast =
      !appState || appState.active_slot === slotIndex || appState.slots.length <= 1;
    const next = await backend.removeSlot(slotIndex);
    setAppState(next);
    if (wasActiveOrLast || next.slots.length === 0) {
      setStudioConfig((prev) => ({
        ...prev,
        pcMode: { ...prev.pcMode, enabled: false },
        mouseMode: { ...prev.mouseMode, enabled: false },
      }));
      void backend.stopPcModeRuntime().catch(() => {});
    }
    if (focusedPlayer === slotIndex) {
      setFocusedPlayer(null);
    }
  };

  const handleScanLiveControllers = async () => {
    playCue("button");
    const next = await backend.refreshLiveHardwareSlots();
    setAppState(next);
  };

  const handleChangeColor = async (slotIndex: number) => {
    playCue("button");
    setAppState(await backend.cycleSlotFinish(slotIndex));
  };

  const handleCycleDemo = async () => {
    playCue("button");
    const next = await backend.cycleDemoScenario();
    setAppState(next);
    setFocusedPlayer(null);
  };

  const handleToggleEco = async (slotIndex: number) => {
    playCue("button");
    setAppState(await backend.toggleEcoMode(slotIndex));
  };

  const handleRescanGames = async () => {
    playCue("button");
    setAppState(await backend.scanLocalGames());
  };

  const handleAddGameExe = async (exePath: string, _title?: string) => {
    playCue("enter");
    setAppState(await backend.addCustomGame(exePath));
  };

  const handleAddGameFolder = async (folderPath: string) => {
    playCue("enter");
    setAppState(await backend.addCustomFolder(folderPath));
  };

  const handleFuzzyAddGame = async (query: string) => {
    playCue("enter");
    setAppState(await backend.matchAndAddGame(query));
  };

  const stepStudioTab = (dir: -1 | 1) => {
    const visible = getVisibleStudioTabs(activeSlot);
    const idx = Math.max(0, visible.findIndex((t) => t.id === studioTab));
    const next = visible[(idx + dir + visible.length) % visible.length];
    playCue("nav");
    setStudioTab(next.id);
  };

  const stepSlot = async (dir: -1 | 1) => {
    if (!appState) return;
    const current = focusedPlayer ?? appState.active_slot ?? 1;
    const nextNum = ((current - 1 + dir + 4) % 4) + 1;
    await handleFocusPlayer(nextNum);
  };

  useConsoleNav({
    disabled: learning || Boolean(welcome.open),
    gamepadDisabled: learning || focusMode.active || Boolean(welcome.open),
    onToggleFullscreen: () => {
      void backend.windowToggleFullscreen();
    },
    onLeft: () => {
      if (pickerSlot !== null || showEcoDetails || showUpdateModal || mode === "tools") {
        return;
      }
      if (theme === "ps5") {
        setHorizonNavEvent((e) => ({ seq: (e?.seq ?? 0) + 1, kind: "left" }));
        return;
      }
      if (mode === "zone") void stepSlot(-1);
      else stepStudioTab(-1);
    },
    onRight: () => {
      if (pickerSlot !== null || showEcoDetails || showUpdateModal || mode === "tools") {
        return;
      }
      if (theme === "ps5") {
        setHorizonNavEvent((e) => ({ seq: (e?.seq ?? 0) + 1, kind: "right" }));
        return;
      }
      if (mode === "zone") void stepSlot(1);
      else stepStudioTab(1);
    },
    onEnter: () => {
      if (pickerSlot !== null || showEcoDetails || showUpdateModal || mode === "tools") {
        return;
      }
      if (theme === "ps5") {
        setHorizonNavEvent((e) => ({ seq: (e?.seq ?? 0) + 1, kind: "enter" }));
        return;
      }
      if (mode === "zone") {
        const target = focusedPlayer ?? appState?.active_slot ?? 1;
        if (
          focusedPlayer === target &&
          appState?.slots.some((s) => s.slot_index === target)
        ) {
          void handleOpenStudio(target, "dashboard");
        } else {
          void handleFocusPlayer(target);
        }
      }
    },
    onBack: () => {
      // Only reached when NO modal/popover/drawer/sub-editor consumed Escape via escapeStack
      if (theme === "ps5") {
        if (ps5Section !== "games") {
          playCue("back");
          setPs5Section("games");
        }
        return;
      }
      if (mode === "tools") {
        playCue("back");
        setMode("zone");
        return;
      }
      if (mode === "studio") {
        if (studioTab !== "dashboard") {
          playCue("back");
          setStudioTab("dashboard");
        } else {
          playCue("back");
          setMode("zone");
        }
        return;
      }
      if (focusedPlayer !== null) {
        playCue("back");
        setFocusedPlayer(null);
      }
    },
    onShoulderLeft: () => {
      if (theme === "ps5") {
        setHorizonNavEvent((e) => ({ seq: (e?.seq ?? 0) + 1, kind: "shoulderLeft" }));
        return;
      }
      if (mode === "studio") stepStudioTab(-1);
    },
    onShoulderRight: () => {
      if (theme === "ps5") {
        setHorizonNavEvent((e) => ({ seq: (e?.seq ?? 0) + 1, kind: "shoulderRight" }));
        return;
      }
      if (mode === "studio") stepStudioTab(1);
    },
    onToggleEco: () => {
      if (activeSlot) void handleToggleEco(activeSlot.slot_index);
    },
    onFlipController: () => {
      if (mode === "studio" || theme === "ps5") {
        playCue("button");
        setFlipped((v) => !v);
      }
    },
    onRescanGames: () => {
      if (mode === "studio" || theme === "ps5") void handleRescanGames();
    },
    onChangeColor: () => {
      const target = focusedPlayer ?? activeSlot?.slot_index;
      if (target) void handleChangeColor(target);
    },
    onSwitchController: () => {
      if (mode === "zone") {
        const target = focusedPlayer ?? appState?.active_slot ?? 1;
        setPickerSlot(target);
      }
    },
    onDemoScenario: () => {
      if (mode === "zone") void handleCycleDemo();
    },
    onGuideHold: () => {
      if (theme === "ps5") {
        setGuideControlSignal((n) => n + 1);
      } else {
        setMode((m) => (m === "tools" ? "zone" : "tools"));
      }
    },
  });

  const currentLang = LANGUAGES[languageIdx];

  const contextMenuItems: ContextMenuItem[] =
    theme === "ps5"
      ? [
          {
            id: "games",
            label: tr(currentLang, "games"),
            shortcut: "Home",
            onSelect: () => setPs5Section("games"),
          },
          {
            id: "studio",
            label: tr(currentLang, "openStudio"),
            shortcut: "Studio",
            onSelect: () => setPs5Section("studio"),
          },
          {
            id: "docks",
            label: tr(currentLang, "playerDocks"),
            onSelect: () => setPs5Section("controllers"),
          },
          {
            id: "switch-pad",
            label: tr(currentLang, "switchController"),
            dividerBefore: true,
            onSelect: () => setPickerSlot(activeSlot?.slot_index ?? 1),
          },
          {
            id: "flip-pad",
            label: tr(currentLang, "flipController"),
            shortcut: "F",
            onSelect: () => setFlipped((v) => !v),
          },
          {
            id: "rescan-games",
            label: tr(currentLang, "rescanGames"),
            shortcut: "Y",
            onSelect: () => void handleRescanGames(),
          },
          {
            id: "control-center",
            label: tr(currentLang, "controlCenter"),
            shortcut: "Tab",
            dividerBefore: true,
            onSelect: () => setGuideControlSignal((n) => n + 1),
          },
          {
            id: "fullscreen",
            label: tr(currentLang, "fullscreen"),
            shortcut: "F11",
            onSelect: () => void backend.windowToggleFullscreen(),
          },
        ]
      : [
          {
            id: "zone",
            label: "Controller Zone",
            onSelect: () => setMode("zone"),
          },
          {
            id: "studio",
            label: tr(currentLang, "openStudio"),
            onSelect: () => {
              if (activeSlot) void handleOpenStudio(activeSlot.slot_index, "dashboard");
              else setPickerSlot(1);
            },
          },
          {
            id: "tools",
            label: tr(currentLang, "tools"),
            onSelect: () => setMode("tools"),
          },
          {
            id: "switch-pad",
            label: tr(currentLang, "switchController"),
            shortcut: "X",
            dividerBefore: true,
            onSelect: () => setPickerSlot(activeSlot?.slot_index ?? 1),
          },
          {
            id: "rescan-games",
            label: tr(currentLang, "rescanGames"),
            shortcut: "Y",
            onSelect: () => void handleRescanGames(),
          },
          {
            id: "fullscreen",
            label: tr(currentLang, "fullscreen"),
            shortcut: "F11",
            dividerBefore: true,
            onSelect: () => void backend.windowToggleFullscreen(),
          },
        ];

  const handleToggleIntroAtLaunch = () => {
    playCue("button");
    setIntroAtLaunch((v) => {
      const next = !v;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(INTRO_AT_LAUNCH_KEY, next ? "1" : "0");
      }
      return next;
    });
  };

  const handleReplayIntro = () => {
    playCue("enter");
    window.dispatchEvent(new Event("voltgeist-preview-intro"));
    setWakeStage("waking");
    setShowIntro(true);
  };

  if (inTrayPopover && appState) {
    return (
      <TrayQuickPopover
        activeSlot={activeSlot}
        studioConfig={studioConfig}
        discordEnabled={discordEnabled && !offlineMode}
        discordStatus={discordStatus}
        onSelectProfileBank={handleQuickSelectProfileBank}
        onToggleRgb={handleQuickToggleRgb}
        onChangeRgbBrightness={(pct) => {
          if (isGameSirModel(activeSlot?.model_id)) return;
          const nextMode = pct > 0 && studioConfig.rgb.mode === "Off" ? "Solid" : studioConfig.rgb.mode;
          handleUpdateConfig((prev) => ({
            ...prev,
            rgb: { ...prev.rgb, brightness: pct, mode: nextMode },
          }));
          void backend.bleApplyLightingFast(studioConfig.rgb.colorHex, nextMode, pct).catch(() => {});
        }}
        onChangeMasterVibration={(pct) => {
          handleUpdateConfig((prev) => ({
            ...prev,
            vibration: { ...prev.vibration, masterIntensity: pct },
          }));
        }}
        onToggleEco={() => {
          if (activeSlot) void handleToggleEco(activeSlot.slot_index);
        }}
        onTogglePcMode={() => {
          const nextOn = !studioConfig.pcMode.enabled;
          const nextCfg = { ...studioConfig, pcMode: { ...studioConfig.pcMode, enabled: nextOn } };
          handleUpdateConfig(() => nextCfg);
          if (nextOn || nextCfg.mouseMode.enabled) {
            void backend.startPcModeRuntime(activeSlot?.slot_index ?? 1, buildPcModeConfigPayload(nextCfg));
          } else {
            void backend.stopPcModeRuntime();
          }
        }}
        onToggleMouseMode={() => {
          const nextOn = !studioConfig.mouseMode.enabled;
          const nextCfg = { ...studioConfig, mouseMode: { ...studioConfig.mouseMode, enabled: nextOn } };
          handleUpdateConfig(() => nextCfg);
          if (nextOn || nextCfg.pcMode.enabled) {
            void backend.startPcModeRuntime(activeSlot?.slot_index ?? 1, buildPcModeConfigPayload(nextCfg));
          } else {
            void backend.stopPcModeRuntime();
          }
        }}
        onToggleHaptics={() => {
          const nextOn = !studioConfig.vibration.universalHaptics;
          const nextCfg = {
            ...studioConfig,
            vibration: { ...studioConfig.vibration, universalHaptics: nextOn },
          };
          handleUpdateConfig(() => nextCfg);
          if (nextOn) {
            void backend.startWasapiHaptics(
              activeSlot?.slot_index ?? 1,
              buildHapticsConfigPayload(nextCfg),
              activeSlot?.eco_mode ?? false
            );
          } else {
            void backend.stopWasapiHaptics();
          }
        }}
        onToggleDiscord={handleToggleDiscord}
        onVibrateTest={() => {
          if (activeSlot && !activeSlot.eco_mode) {
            void backend.sendRumblePulse(activeSlot.slot_index, 72, 85, 220).catch(() => {});
          }
        }}
        onSleepController={handleQuickSleepController}
        onExpandFullApp={() => {
          if (isTauriRuntime()) {
            void backend.trayExpandFullWindow().catch(() => {});
          } else {
            setInTrayPopover(false);
          }
        }}
        onHidePopover={() => {
          if (isTauriRuntime()) {
            void backend.trayHidePopover().catch(() => {});
          } else {
            setInTrayPopover(false);
          }
        }}
        onQuitApp={() => {
          void backend.quitApp().catch(() => {});
        }}
      />
    );
  }

  if (inTrayPopover && !appState) {
    return <div style={{ width: "100vw", height: "100vh", background: "#0E1117" }} />;
  }

  return (
    <div
      className={theme === "ps5" ? "ps5-stage" : "console-stage"}
      data-wake-phase={wakeStage}
      style={!appState ? { backgroundColor: "#101722" } : undefined}
    >
      <LiveController slot={activeSlot} config={studioConfig}/>
      {!appState ? null : theme === "ps5" ? (
        <PS5ThemeShell dashboardSelected={!!activeSlot&&(activeSlot.connected||focusedPlayer===activeSlot.slot_index)}
          section={ps5Section}
          onSelectSection={(sec) => {
            playCue("nav");
            setPs5Section(sec);
          }}
          slots={appState.slots}
          activeSlot={activeSlot}
          studioTab={studioTab}
          onSelectStudioTab={(tab) => {
            playCue("nav");
            setStudioTab(tab);
          }}
          flipped={flipped}
          onToggleFlip={() => {
            playCue("button");
            setFlipped((v) => !v);
          }}
          clock={clock}
          clock24h={clock24h}
          onToggleClockFormat={handleToggleClockFormat}
          horizonNavEvent={horizonNavEvent}
          muted={muted}
          onToggleMuted={handleToggleMuted}
          games={appState.games}
          currentlyPlaying={currentlyPlaying}
          presets={presets}
          studioConfig={studioConfig}
          onUpdateConfig={handleUpdateConfig}
          onApplyConfig={handleApplyConfig}
          applyFeedback={applyFeedback}
          onFocusPlayer={(idx) => void handleFocusPlayer(idx)}
          onOpenPickerForSlot={(idx) => {
            playCue("enter");
            setPickerSlot(idx);
          }}
          onScanLiveControllers={() => void handleScanLiveControllers()}
          onChangeColor={(idx) => void handleChangeColor(idx)}
          onRemoveSlot={(idx) => void handleRemoveSlot(idx)}
          onToggleEco={(idx) => void handleToggleEco(idx)}
          onOpenEcoDetails={() => {
            playCue("enter");
            setShowEcoDetails(true);
          }}
          onRescanGames={() => void handleRescanGames()}
          onAddGameExe={handleAddGameExe}
          onAddGameFolder={handleAddGameFolder}
          onFuzzyAddGame={handleFuzzyAddGame}
          onSelectTheme={handleSelectTheme}
          autoUpdate={autoUpdate}
          introAtLaunch={introAtLaunch}
          offlineMode={offlineMode}
          updateInfo={updateInfo}
          checkingUpdates={checkingUpdates}
          onOpenUpdateModal={() => {
            playCue("enter");
            if(!updateInfo?.available){void handleCheckUpdatesNow();return}
            setShowUpdateModal(true);
          }}
          onCheckUpdatesNow={() => void handleCheckUpdatesNow()}
          onToggleAutoUpdate={() => {
            playCue("button");
            setAutoUpdate((v) => !v);
          }}
          onToggleIntroAtLaunch={handleToggleIntroAtLaunch}
          onToggleOfflineMode={() => {
            playCue("button");
            void backend.communitySyncOnline(offlineMode).catch(console.warn);
            setOfflineMode(!offlineMode);
          }}
          language={currentLang}
          onCycleLanguage={handleCycleLanguage}
          onSelectLanguage={handleSelectLanguage}
          guideControlSignal={guideControlSignal}
          initialIdentity={localIdentity}
          onIdentityChange={handleIdentityChange}
          onReplayIntro={handleReplayIntro}
          discordEnabled={discordEnabled}
          discordTrackGames={discordTrackGames}
          discordClientId={discordClientId}
          discordStatus={discordStatus}
          trayPopoverMode={trayPopoverMode}
          guideDaemonConfig={guideDaemonConfig}
          onUpdateGuideDaemonConfig={handleUpdateGuideDaemonConfig}
          onToggleDiscord={handleToggleDiscord}
          onToggleDiscordTrackGames={handleToggleDiscordTrackGames}
          onChangeDiscordClientId={handleChangeDiscordClientId}
          onToggleTrayPopoverMode={handleToggleTrayPopoverMode}
          onPreviewTrayPopover={handlePreviewTrayPopover}
        />
      ) : mode === "tools" ? (
        <ToolsHubView
          muted={muted}
          autoUpdate={autoUpdate}
          introAtLaunch={introAtLaunch}
          offlineMode={offlineMode}
          activeTheme={theme}
          updateInfo={updateInfo}
          checkingUpdates={checkingUpdates}
          onCheckUpdatesNow={() => void handleCheckUpdatesNow()}
          onOpenUpdateModal={() => setShowUpdateModal(true)}
          onReplayIntro={handleReplayIntro}
          onSelectTheme={handleSelectTheme}
          onToggleMuted={handleToggleMuted}
          onToggleAutoUpdate={() => {
            playCue("button");
            setAutoUpdate((v) => !v);
          }}
          onToggleIntroAtLaunch={handleToggleIntroAtLaunch}
          onToggleOfflineMode={() => {
            playCue("button");
            void backend.communitySyncOnline(offlineMode).catch(console.warn);
            setOfflineMode(!offlineMode);
          }}
          onOpenStudioTab={(tab) => {
            if (!activeSlot) {
              setPickerSlot(1);
              return;
            }
            void handleOpenStudio(activeSlot.slot_index, tab);
          }}
          onBackToZone={() => {
            playCue("back");
            setMode("zone");
          }}
        />
      ) : mode === "zone" || !activeSlot ? (
        <ControllerZone
          slots={appState.slots}
          focusedPlayer={focusedPlayer}
          selectedSlotIndex={appState.active_slot}
          demoScenario={appState.demo_scenario}
          clock={clock}
          language={LANGUAGES[languageIdx]}
          updateInfo={updateInfo}
          onOpenUpdateModal={() => {
            playCue("enter");
            setShowUpdateModal(true);
          }}
          onCycleLanguage={handleCycleLanguage}
          onFocusPlayer={(idx) => void handleFocusPlayer(idx)}
          onEnterStudio={(idx) => void handleOpenStudio(idx, "dashboard")}
          onOpenPickerForSlot={(idx) => {
            playCue("enter");
            setPickerSlot(idx);
          }}
          onScanLiveControllers={() => void handleScanLiveControllers()}
          onChangeColor={(idx) => void handleChangeColor(idx)}
          onRemoveSlot={(idx) => void handleRemoveSlot(idx)}
          onCycleDemo={() => void handleCycleDemo()}
          onOpenTools={() => {
            playCue("enter");
            setMode("tools");
          }}
        />
      ) : (
        <StudioShell
          slot={activeSlot}
          activeTab={studioTab}
          flipped={flipped}
          clock={clock}
          games={appState.games}
          currentlyPlaying={currentlyPlaying}
          presets={presets}
          studioConfig={studioConfig}
          updateInfo={updateInfo}
          onOpenUpdateModal={() => {
            playCue("enter");
            setShowUpdateModal(true);
          }}
          onUpdateConfig={handleUpdateConfig}
          onApplyConfig={handleApplyConfig}
          applyFeedback={applyFeedback}
          onSelectTab={(tab) => {
            playCue("nav");
            setStudioTab(tab);
          }}
          onShoulderStep={stepStudioTab}
          onToggleFlip={() => {
            playCue("button");
            setFlipped((v) => !v);
          }}
          onBackToZone={() => {
            playCue("back");
            setMode("zone");
          }}
          onToggleEco={(idx) => void handleToggleEco(idx)}
          onOpenEcoDetails={() => {
            playCue("enter");
            setShowEcoDetails(true);
          }}
          onRescanGames={() => void handleRescanGames()}
          onAddGameExe={handleAddGameExe}
          onAddGameFolder={handleAddGameFolder}
          onFuzzyAddGame={handleFuzzyAddGame}
          onOpenTools={() => {
            playCue("enter");
            setMode("tools");
          }}
        />
      )}

      <AnimatePresence>
        {pickerSlot !== null &&
          (theme === "ps5" ? (
            <PS5AccessoryPicker
              slotIndex={pickerSlot}
              catalog={catalog}
              language={currentLang}
              onAssign={(idx, modelId, conn, enterStudio, finishId) =>
                void handleAssignSlot(idx, modelId, conn, enterStudio,finishId).catch(e=>setApplyFeedback(String(e)))
              }
              onClose={() => {
                playCue("back");
                setPickerSlot(null);
              }}
            />
          ) : (
            <ChooseControllerView
              slotIndex={pickerSlot}
              catalog={catalog}
              variant="v027"
              onAssign={(idx, modelId, conn, enterStudio) =>
                void handleAssignSlot(idx, modelId, conn, enterStudio)
              }
              onClose={() => {
                playCue("back");
                setPickerSlot(null);
              }}
            />
          ))}
      </AnimatePresence>

      <AnimatePresence>
        {pendingRestartTheme && (
          <ThemeRestartModal
            targetTheme={pendingRestartTheme}
            language={currentLang}
            onConfirmRestart={handleConfirmThemeRestart}
            onCancel={() => setPendingRestartTheme(null)}
          />
        )}
      </AnimatePresence>

      <ConsoleContextMenu variant={theme} items={contextMenuItems} />

      <AnimatePresence>
        {showIntro && appState && (
          <IntroOverlay
            muted={muted}
            onToggleMuted={handleToggleMuted}
            onStageChange={setWakeStage}
            onFinish={() => {
              setWakeStage("done");
              setShowIntro(false);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showEcoDetails && activeSlot && (
          <EcoDetailsModal
            ecoActive={activeSlot.eco_mode}
            modelId={activeSlot.model_id}
            onToggleEco={() => void handleToggleEco(activeSlot.slot_index)}
            onClose={() => {
              playCue("back");
              setShowEcoDetails(false);
            }}
          />
        )}
      </AnimatePresence>

      {learning&&appState&&<PlayLearn slot={activeSlot} cfg={studioConfig} games={appState.games} member={!!localIdentity?.handle} change={handleUpdateConfig} close={()=>learn(false)}/>}
      <AnimatePresence>
        {profileNotice&&<div role="status" className="vg-profile-toast">{profileNotice}</div>}
        {welcome.open && !showIntro && wakeStage === "done" && appState && (
          <Welcome lang={currentLang} change={handleSelectLanguage}
            hasController={!!activeSlot} finish={welcome.finish}
            identity={localIdentity} hydrated={identityHydrated} onClaim={handleIdentityChange}
            classic={theme==="v027"}
            navigate={section => {
              setPs5Section(section);
              if(theme==="v027"){
                setMode(section==="controllers"?"zone":"studio");
                setStudioTab(section==="community"?"community":section==="studio"?"buttons":"dashboard");
              }
            }}
          />
        )}
        {showHandleClaimPrompt && !welcome.open && (
          <HandleClaimPromptModal
            language={currentLang}
            onClaimed={(profile) => {
              handleIdentityChange(profile);
              setShowHandleClaimPrompt(false);
            }}
            onOpenCommunity={() => {
              setShowHandleClaimPrompt(false);
              if (theme === "ps5") {
                setPs5Section("community");
              } else if (activeSlot) {
                void handleOpenStudio(activeSlot.slot_index, "community");
              }
            }}
            onClose={() => setShowHandleClaimPrompt(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showUpdateModal && updateInfo && (
          <UpdateFlowModal
            canInstall={updateInfo.can_self_install && !new URLSearchParams(location.search).has("mockUpdate")}
            release={updateInfo.available}
            message={updateInfo.status_message}
            offline={offlineMode}
            currentVersion={updateInfo.current_version}
            variant={theme}
            onClose={() => {
              playCue("back");
              setShowUpdateModal(false);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function formatClock(d: Date, hour24: boolean): string {
  return d.toLocaleTimeString([], {
    hour: hour24 ? "2-digit" : "numeric",
    minute: "2-digit",
    hour12: !hour24,
  });
}
