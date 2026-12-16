import {uiText} from "../uiText";

import {getGameSirModelSpec} from "../lib/gamesirModels";
import {ProfilePicture} from "../components/ProfilePicture";
import {useGameRail} from "./ps5/useGameRail";
import {bindGame,gameBank} from "../hooks/useGameProfiles";
import { memo, useLayoutEffect, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  backend,
  buildHapticsConfigPayload,
  buildPcModeConfigPayload,
  buildStudioApplyPayload,
  isGameSirModel,
  type CommunityItem,
  
  type DiscordRpcStatus,
  type DiscoveryPreset,
  type ForegroundGameMatch,
  type GameEntry,
  type GuideDaemonConfig,
  type IdentityVaultProfile,
  type NewsroomFeedResponse,
  type PlayerSlot,
  type UpdateCheckResult,
} from "../bridge";
import { playCue } from "../audio";
import { tr, type AppLang } from "../i18n";
import { linux } from "../lib/platform";
import { type StudioTabId } from "./StudioShell";
import {
  GameCoverArt,
  getGameCoverUrls,
  isImagePredecoded,
} from "../lib/gameCovers";
import { GameWallpaperModal } from "../components/GameWallpaperModal";
function KeyBadge({glyph,label,onClick}:{glyph:string;label:string;color:string;onClick:()=>void}){
  return <button type="button" className="vg-shortcut" title={label} onClick={onClick}>
    {glyph.split(" / ").map(k=><kbd key={k} className={k.length===1?"vg-pad-key":"vg-wide-key"}>{k}</kbd>)}
    <span>{label}</span>
  </button>
}
import { PS5Backdrop } from "../components/PS5Backdrop";
import { formatSlotPillShort, formatSlotTransport } from "../components/HardwareRender";
import { UpdateBanner } from "../components/UpdateBanner";
import { UnsavedChangesModal } from "../components/UnsavedChangesModal";
import { CommunityPage } from "./studio/SetupsCommunityMousePages";
import { useEscapeLayer } from "../lib/escapeStack";
import { toggleManualFocusMode, useFocusModeState } from "../lib/focusMode";
import {
  countStudioConfigDiffs,
  switchEdgeBank,
  type EdgeSlotIndex,
  type StudioConfigState,
} from "./studio/studioConfig";
import {
  buildGameSirFullApplyPayload,
  loadGameSirWorkspace,
  reportRateCodeToHz,
  saveGameSirWorkspace,
  type GameSirBankNumber,
} from "../lib/gamesirStorage";
import {
  getVisiblePs5StudioTabs,
  PS5StudioWorkspace,
  type PS5StudioCategory,
} from "./ps5/PS5StudioWorkspace";
import { HorizonNewsHub, HorizonRainmeterGreeting } from "./ps5/PS5NewsAndGreeting";
import { PS5SettingsView } from "./ps5/PS5SettingsView";
import { PS5ControlCenter } from "./ps5/PS5ControlCenter";
import { PS5BottomControllerDock } from "./ps5/PS5BottomControllerDock";
import { HorizonSupportWidget } from "./ps5/HorizonSupportWidget";

import {useTabPosition} from "../lib/taskbar";
export type PS5Section = "games" | "controllers" | "studio" | "community";

export const HIDDEN_GAMES_STORAGE_KEY = "voltgeist_hidden_games_v1";

function loadHiddenGameIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HIDDEN_GAMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveHiddenGameIds(ids: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HIDDEN_GAMES_STORAGE_KEY, JSON.stringify(ids));
    window.dispatchEvent(new CustomEvent("x20-hidden-games-updated"));
  } catch {
    // ignore storage errors
  }
}

interface PS5ThemeShellProps {
  section: PS5Section;
  onSelectSection: (section: PS5Section) => void;
  slots: PlayerSlot[];
  dashboardSelected:boolean;
  activeSlot: PlayerSlot | null;
  studioTab: StudioTabId;
  onSelectStudioTab: (tab: StudioTabId) => void;
  flipped: boolean;
  onToggleFlip: () => void;
  clock: string;
  clock24h?: boolean;
  onToggleClockFormat?: () => void;
  horizonNavEvent?: {
    seq: number;
    kind: "left" | "right" | "enter" | "shoulderLeft" | "shoulderRight";
  } | null;
  muted: boolean;
  onToggleMuted: () => void;
  games: GameEntry[];
  currentlyPlaying?: ForegroundGameMatch | null;
  presets: DiscoveryPreset[];
  studioConfig: StudioConfigState;
  onUpdateConfig: (updater: (prev: StudioConfigState) => StudioConfigState) => void;
  onApplyConfig: () => void;
  onFocusPlayer: (slotIndex: number) => void;
  onOpenPickerForSlot: (slotIndex: number) => void;
  onScanLiveControllers: () => void;
  onChangeColor: (slotIndex: number) => void;
  onRemoveSlot: (slotIndex: number) => void;
  onToggleEco: (slotIndex: number) => void;
  onOpenEcoDetails: () => void;
  onRescanGames: () => void;
  onAddGameExe: (exePath: string, title?: string) => Promise<void>;
  onAddGameFolder: (folderPath: string) => Promise<void>;
  onFuzzyAddGame: (query: string) => Promise<void>;
  onSelectTheme: (theme: "v027" | "ps5") => void;
  autoUpdate: boolean;
  introAtLaunch: boolean;
  offlineMode: boolean;
  updateInfo: UpdateCheckResult | null;
  checkingUpdates: boolean;
  onOpenUpdateModal: () => void;
  onCheckUpdatesNow: () => void;
  onToggleAutoUpdate: () => void;
  onToggleIntroAtLaunch: () => void;
  onToggleOfflineMode: () => void;
  applyFeedback?: string | null;
  language?: string;
  onCycleLanguage?: () => void;
  onSelectLanguage?: (lang: AppLang) => void;
  guideControlSignal?: number;
  initialIdentity?: IdentityVaultProfile | null;
  onIdentityChange?: (id: IdentityVaultProfile | null) => void;
  onReplayIntro?: () => void;
  discordEnabled?: boolean;
  discordTrackGames?: boolean;
  discordClientId?: string;
  discordStatus?: DiscordRpcStatus | null;
  trayPopoverMode?: boolean;
  guideDaemonConfig?: GuideDaemonConfig;
  onUpdateGuideDaemonConfig?: (patch: Partial<GuideDaemonConfig>) => void;
  onToggleDiscord?: () => void;
  onToggleDiscordTrackGames?: () => void;
  onChangeDiscordClientId?: (id: string) => void;
  onToggleTrayPopoverMode?: () => void;
  onPreviewTrayPopover?: () => void;
}

function GameLine({text}:{text:string}) {
  const ref=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    const frame=ref.current!
    const line=frame.firstElementChild as HTMLElement
    const measure=()=>{
      const overflow=line.offsetWidth-frame.clientWidth
      const direction=getComputedStyle(frame).direction==="rtl"?1:-1
      line.style.setProperty("--travel",direction*overflow+"px")
      line.style.setProperty("--duration",Math.max(4,overflow/29+2)+"s")
      line.classList.toggle("movingGameText",overflow>1 && frame.clientWidth>0)
    }
    const observer=new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(line)
    return ()=>observer.disconnect()
  },[text])
  return <span className="gameLine" ref={ref} title={text}><span key={text} dir="auto">{text}</span></span>
}

export function PS5ThemeShell({
  section,
  onSelectSection,
  slots,
  dashboardSelected,activeSlot,
  studioTab: _studioTab,
  onSelectStudioTab,
  clock,
  clock24h = true,
  onToggleClockFormat,
  horizonNavEvent,
  muted,
  onToggleMuted,
  games,
  currentlyPlaying = null,
  presets,
  studioConfig,
  onUpdateConfig,
  onApplyConfig,
  onFocusPlayer,
  onOpenPickerForSlot,
  onScanLiveControllers,
  onChangeColor,
  onRemoveSlot,
  onToggleEco,
  onOpenEcoDetails,
  onRescanGames,
  onAddGameExe,
  onAddGameFolder,
  onFuzzyAddGame,
  onSelectTheme,
  autoUpdate,
  introAtLaunch,
  offlineMode,
  updateInfo,
  checkingUpdates,
  onOpenUpdateModal,
  onCheckUpdatesNow,
  onToggleAutoUpdate,
  onToggleIntroAtLaunch,
  onToggleOfflineMode,
  applyFeedback,
  language = "EN",
  onSelectLanguage,
  guideControlSignal = 0,
  initialIdentity = null,
  onIdentityChange,
  onReplayIntro,
  discordEnabled = true,
  discordTrackGames = true,
  discordClientId = "",
  discordStatus = null,
  trayPopoverMode = true,
  guideDaemonConfig,
  onUpdateGuideDaemonConfig,
  onToggleDiscord,
  onToggleDiscordTrackGames,
  onChangeDiscordClientId,
  onToggleTrayPopoverMode,
  onPreviewTrayPopover,
}: PS5ThemeShellProps) {
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [cardFlipped, setCardFlipped] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [customExePath, setCustomExePath] = useState("");
  const [customFolderPath, setCustomFolderPath] = useState("");
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [ps5StudioCat, setPs5StudioCat] = useState<PS5StudioCategory>(() =>
    mapStudioTabToPs5Cat(_studioTab)
  );
  const [shareTitle,setShareTitle]=useState("");
  useEffect(()=>{if(section!=="community")setShareTitle("")},[section]);
  const [toolsOverlayOpen, setToolsOverlayOpen] = useState(false);
  const [controlCenterOpen, setControlCenterOpen] = useState(false);
  const [controlCenterRequestedDock, setControlCenterRequestedDock] = useState<"deck" | "docks" | "agent" | "feel" | "language" | "settings" | null>(null);
  const [agentInitialPrompt, setAgentInitialPrompt] = useState<string | null>(null);
  const gameSirBrightness=()=>{
    const model=activeSlot?.model_id;
    if(!model||!isGameSirModel(model))return studioConfig.rgb.brightness;
    const style=getGameSirModelSpec(model)?.lightingStyle;
    const ws=loadGameSirWorkspace(model);
    if(style==="home_ring_8k")return ws.homeRing.brightness;
    const light=ws.lightProfile;
    return light.animations[light.active_animation]?.brightness??studioConfig.rgb.brightness;
  };
  function setDockBrightness(value:number){
    const model=activeSlot?.model_id;
    if(!model||activeSlot?.eco_mode)return;
    if(isGameSirModel(model)){
      const style=getGameSirModelSpec(model)?.lightingStyle;
      const ws=loadGameSirWorkspace(model);
      if(style==="home_ring_8k")ws.homeRing.brightness=value;
      else if(style==="cyclone_4zone"&&ws.lightProfile.animations[ws.lightProfile.active_animation])
        ws.lightProfile.animations[ws.lightProfile.active_animation].brightness=value;
      else return;
      if(!saveGameSirWorkspace(model,ws)){setActionToast("Could not save lighting. Check storage.");return}
      window.dispatchEvent(new Event("x20-gamesir-workspace-updated"))
    }
    onUpdateConfig(prev=>({...prev,rgb:{...prev.rgb,brightness:value}}));
  }
  const [controllerPopoverOpen, setControllerPopoverOpen] = useState(false);
  const [communityIdentity, setCommunityIdentity] = useState<IdentityVaultProfile | null>(
    () => initialIdentity
  );
  const [communitySpotlight, setCommunitySpotlight] = useState<CommunityItem | null>(null);
  const [topCommunityItems, setTopCommunityItems] = useState<CommunityItem[]>([]);
  const [newsroomFeed, setNewsroomFeed] = useState<NewsroomFeedResponse | null>(null);
  const [resolvedHeroSrc, setResolvedHeroSrc] = useState<string | null>(null);
  const [surpriseNote, setSurpriseNote] = useState<string | null>(null);
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);
  const [hiddenGameIds, setHiddenGameIds] = useState<string[]>(() => loadHiddenGameIds());
  const [gameContextMenu, setGameContextMenu] = useState<{
    game: GameEntry;
    x: number;
    y: number;
  } | null>(null);
  const [playWithProfileGame, setPlayWithProfileGame] = useState<GameEntry | null>(null);
  const [removeConfirmGame, setRemoveConfirmGame] = useState<GameEntry | null>(null);
  const [pendingNav, setPendingNav] = useState<{
    tabLabel: string;
    tabEditCount: number;
    run: () => void;
  } | null>(null);
  const tabEntryConfigRef = useRef<StudioConfigState>(structuredClone(studioConfig));
  const prevSectionRef = useRef<PS5Section>(section);
  const focusMode = useFocusModeState();

  const STUDIO_CAT_LABELS: Record<PS5StudioCategory, string> = {
    onboard:"Onboard",depth:"Resolution",banks:"Banks",inputs:"X01 inputs",
    profiles: "Overview",
    game_profiles: "Game Profiles",
    buttons: "Buttons",
    curves: "Curves",
    triggers: "Triggers",
    macros: "Macros",
    haptics: "Vibration",
    rgb: "RGB",
    motion: "Gyro & Audio",
    precision_lab: "Precision Lab",
    screen: "Screen",
    pcmode: "PC Mode",
    keyboard: "Keyboard",
    mouse: "Mouse",
    hardware: "Device",
    setups: "Setups",
  };

  useEffect(() => {
    if (studioConfig.dirtyCount === 0) {
      tabEntryConfigRef.current = structuredClone(studioConfig);
    }
  }, [studioConfig]);

  useEffect(() => {
    if (section === "studio" && prevSectionRef.current !== "studio") {
      tabEntryConfigRef.current = structuredClone(studioConfig);
    }
    prevSectionRef.current = section;
  }, [section, studioConfig]);

  function guardStudioSwitch(run: () => void) {
    if (section !== "studio") {
      run();
      return;
    }
    const tabDiffs = countStudioConfigDiffs(studioConfig, tabEntryConfigRef.current);
    if (tabDiffs <= 0) {
      tabEntryConfigRef.current = structuredClone(studioConfig);
      run();
      return;
    }
    playCue("nav");
    setPendingNav({
      tabLabel: STUDIO_CAT_LABELS[ps5StudioCat] ?? "Studio",
      tabEditCount: tabDiffs,
      run,
    });
  }

  useEffect(() => {
    if (_studioTab && _studioTab !== "dashboard") {
      setPs5StudioCat(mapStudioTabToPs5Cat(_studioTab));
    }
  }, [_studioTab]);

  // Open/toggle PS5 Control Center when user holds Xbox/Guide button (600ms) or chooses Context Menu -> Control Center
  useEffect(() => {
    if (guideControlSignal > 0) {
      setControllerPopoverOpen(false);
      setSearchOpen(false);
      setToolsOverlayOpen(false);
      setControlCenterOpen((v) => !v);
    }
  }, [guideControlSignal]);

  // Immediately adopt local disk identity as soon as App.tsx hydrates it (zero network wait)
  useEffect(() => {
    if (initialIdentity?.handle) {
      setCommunityIdentity(initialIdentity);
    }
  }, [initialIdentity]);

  const onIdentityChangeRef = useRef(onIdentityChange);
  onIdentityChangeRef.current = onIdentityChange;
  const lastNewsRefreshRef = useRef<number>(0);
  const newsRefreshInFlightRef = useRef<boolean>(false);
  const lastNewsFeedSigRef = useRef<string>("");
  const lastCommunitySigRef = useRef<string>("");

  const refreshNewsroom = useCallback(
    async (force = false) => {
      if (offlineMode || newsRefreshInFlightRef.current) return;
      const now = Date.now();
      if (!force && now - lastNewsRefreshRef.current < 4000) return;
      lastNewsRefreshRef.current = now;
      newsRefreshInFlightRef.current = true;
      try {
        try {
          const feed = await backend.fetchNewsroomFeed();
          if (feed?.success) {
            const sig = JSON.stringify(feed);
            if (sig !== lastNewsFeedSigRef.current) {
              lastNewsFeedSigRef.current = sig;
              setNewsroomFeed(feed);
            }
          }
        } catch {
          // Keep last good newsroom snapshot on transient network errors
        }
        try {
          const res = await backend.communityListItems(null, "local-device");
          if (res.identity?.handle) {
            setCommunityIdentity((prev) =>
              prev && JSON.stringify(prev) === JSON.stringify(res.identity)
                ? prev
                : res.identity!
            );
            onIdentityChangeRef.current?.(res.identity);
          }
          const sorted = [...(res.items ?? [])].sort(
            (a, b) => b.votes - a.votes || b.installs - a.installs
          );
          const highlights = [...sorted.slice(0,3),...sorted.filter(it=>it.asset_url).slice(0,40)];
          const commSig=JSON.stringify(highlights.map(({id,author,votes,installs,title,description,asset_url,target_model})=>[id,author,votes,installs,title,description,asset_url,target_model]));
          if (commSig !== lastCommunitySigRef.current) {
            lastCommunitySigRef.current = commSig;
            setCommunitySpotlight(highlights[0] ?? null);
            setTopCommunityItems(highlights);
          }
        } catch {
          // Ignore transient community spotlight errors
        }
      } finally {
        newsRefreshInFlightRef.current = false;
      }
    },
    [offlineMode]
  );

  // Load local identity once + initial Newsroom feed after first paint settles
  useEffect(() => {
    let mounted = true;
    const bootTimer = window.setTimeout(() => {
      if (!mounted) return;
      if(offlineMode)return;
      void refreshNewsroom(true);
    }, 450);
    return () => {
      mounted = false;
      window.clearTimeout(bootTimer);
    };
  }, [refreshNewsroom]);

  // Live auto-refresh for Cloudflare Newsroom: polls every 15s while visible + refreshes on focus / tab return
  useEffect(() => {
    if (offlineMode) return;
    const onFocusOrVisible = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      void refreshNewsroom(false);
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    const interval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void refreshNewsroom(false);
    }, 15_000);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      window.clearInterval(interval);
    };
  }, [offlineMode, refreshNewsroom]);

  // Refresh when returning to Games Home so newly published Newsroom cards show right away
  useEffect(() => {
    if (section === "games" && !offlineMode) {
      void refreshNewsroom(false);
    }
  }, [section, offlineMode, refreshNewsroom]);

  useEscapeLayer(searchOpen, () => setSearchOpen(false));
  useEscapeLayer(commandOpen, () => setCommandOpen(false));

  useEscapeLayer(gameContextMenu !== null, () => setGameContextMenu(null));
  useEscapeLayer(playWithProfileGame !== null, () => setPlayWithProfileGame(null));
  useEscapeLayer(removeConfirmGame !== null, () => setRemoveConfirmGame(null));

  useEffect(() => {
    const syncHidden = () => setHiddenGameIds(loadHiddenGameIds());
    window.addEventListener("x20-hidden-games-updated", syncHidden);
    return () => window.removeEventListener("x20-hidden-games-updated", syncHidden);
  }, []);

  // Global keyboard shortcuts: Ctrl+K, Tab, and Alt+1..4 (instant bank switching)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        playCue("nav");
        setControllerPopoverOpen(false);
        setControlCenterOpen(false);
        setSearchOpen(false);
        setCommandOpen((v) => !v);
        return;
      }
      if (e.altKey) {
        const digitMap: Record<string, EdgeSlotIndex> = {
          Digit1: 1,
          Digit2: 2,
          Digit3: 3,
          Digit4: 4,
          "1": 1,
          "2": 2,
          "3": 3,
          "4": 4,
        };
        const idx = digitMap[e.code] ?? digitMap[e.key];
        if (idx) {
          e.preventDefault();
          const bankLabels = [
            "Bank 1 (Default)",
            "Bank 2 (Competitive FPS)",
            "Bank 3 (Sim Racing)",
            "Bank 4 (Endurance)",
          ];
          playCue("enter");
          onUpdateConfig((prev) => switchEdgeBank(prev, idx));
          setActionToast(`Switched to ${bankLabels[idx - 1]} (Alt+${idx})`);
          if (activeSlot && !activeSlot.eco_mode) {
            void backend.sendRumblePulse(activeSlot.slot_index, 28, 35, 95).catch(() => {});
          }
          return;
        }
      }
      if (e.key === "Tab") {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
        e.preventDefault();
        playCue("nav");
        setControllerPopoverOpen(false);
        setControlCenterOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeSlot?.slot_index, activeSlot?.eco_mode]);

  function openPs5StudioCategory(cat: PS5StudioCategory) {
    playCue("enter");
    setPs5StudioCat(cat);
    onSelectSection("studio");
    setControlCenterOpen(false);
    setControllerPopoverOpen(false);
  }

  function mapStudioTabToPs5Cat(tab?: StudioTabId): PS5StudioCategory {
    switch (tab) {
      case "buttons":
        return "buttons";
      case "curves":
        return "curves";
      case "macros":
        return "macros";
      case "vibration":
        return "haptics";
      case "rgb":
        return "rgb";
      case "screen":
        return "screen";
      case "pcmode":
        return "pcmode";
      case "mouse":
        return "mouse";
      case "setups":
      case "community":
        return "setups";
      case "device":
        return "hardware";
      default:
        return "profiles";
    }
  }

  const orderedGames = [...games]
    .filter((g) => !hiddenGameIds.includes(g.id));

  const featuredGame =
    (selectedGameId ? orderedGames.find((g) => g.id === selectedGameId) : null) ??
    orderedGames[0] ??
    null;

  // Wire full Arrow / Enter / LB / RB navigation across Horizon Mode
  const visibleStudioCats: PS5StudioCategory[] = getVisiblePs5StudioTabs(
    activeSlot,
    studioConfig.pcMode.enabled
  ).map((tab) => tab.id);
  const inStudio = section==="studio" && !!activeSlot;
  useTabPosition(inStudio ? visibleStudioCats.indexOf(ps5StudioCat) :
    section==="games"?0:section==="community"?2:1, inStudio ? visibleStudioCats.length : 3);

  useEffect(() => {
    if (!horizonNavEvent) return;
    if (
      commandOpen ||
      searchOpen ||
      toolsOverlayOpen ||
      controlCenterOpen ||
      wallpaperModalOpen ||
      pendingNav !== null
    ) {
      return;
    }
    const { kind } = horizonNavEvent;
    if (kind === "left" || kind === "right") {
      const dir = kind === "right" ? 1 : -1;
      if (section === "games" && orderedGames.length > 0) {
        const idx = Math.max(0, orderedGames.findIndex((g) => g.id === featuredGame?.id));
        const next = orderedGames[(idx + dir + orderedGames.length) % orderedGames.length];
        if (next) {
          playCue("nav");
          setSelectedGameId(next.id);
        }
      } else if (section === "studio") {
        const idx = Math.max(0, visibleStudioCats.indexOf(ps5StudioCat));
        const next = visibleStudioCats[(idx + dir + visibleStudioCats.length) % visibleStudioCats.length];
        guardStudioSwitch(() => {
          playCue("nav");
          setPs5StudioCat(next);
        });
      }
    } else if (kind === "enter") {
      if (section === "games" && featuredGame) {
        void handlePlayFeatured();
      }
    } else if (kind === "shoulderLeft" || kind === "shoulderRight") {
      const dir = kind === "shoulderRight" ? 1 : -1;
      if (section === "studio") {
        const idx = Math.max(0, visibleStudioCats.indexOf(ps5StudioCat));
        const next = visibleStudioCats[(idx + dir + visibleStudioCats.length) % visibleStudioCats.length];
        guardStudioSwitch(() => {
          playCue("nav");
          setPs5StudioCat(next);
        });
      } else {
        const order: PS5Section[] = ["games", "studio", "community"];
        const idx = Math.max(0, order.indexOf(section));
        playCue("nav");
        onSelectSection(order[(idx + dir + order.length) % order.length]);
      }
    }
  }, [horizonNavEvent?.seq]);

  function handleVibratePadTest() {
    if (!activeSlot || activeSlot.eco_mode) return;
    playCue("enter");
    void backend.sendRumblePulse(activeSlot.slot_index, 72, 85, 240).catch(() => {});
    setSurpriseNote(`Sent dual-motor rumble pulse to ${activeSlot.display_name}.`);
  }

  function handleSurpriseMe() {
    playCue("enter");
    const moods = [
      { label: "Apex Hair-Trigger Pulse", color: "#38BDF8", l: 45, r: 80, ms: 220 },
      { label: "Neon Drift Surge", color: "#F59E0B", l: 75, r: 45, ms: 260 },
      { label: "Velvet Aurora Glow", color: "#A855F7", l: 35, r: 65, ms: 190 },
      { label: "Emerald Precision Pulse", color: "#10B981", l: 55, r: 55, ms: 210 },
    ];
    const pick = moods[Math.floor(Math.random() * moods.length)];
    if (activeSlot && !activeSlot.eco_mode) {
      void backend.sendRumblePulse(activeSlot.slot_index, pick.l, pick.r, pick.ms).catch(() => {});
    }
    if (activeSlot?.has_rgb && !activeSlot.eco_mode && !isGameSirModel(activeSlot.model_id)) {
      onUpdateConfig((prev) => ({
        ...prev,
        rgb: { ...prev.rgb, colorHex: pick.color },
      }));
    }
    setSurpriseNote(`Surprise activated: ${pick.label}!`);
    setActionToast(`Surprise Me: ${pick.label}`);
  }

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    try {
      setSearchError(null);
      await onFuzzyAddGame(searchQuery);
      setSearchQuery("");
      setSelectedGameId(null);
      setSearchOpen(false);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handlePlayGameById(game: GameEntry) {
    playCue("enter");
    setSelectedGameId(game.id);
    try {
      const target = game.launch_uri || game.exe_path || game.id;
      const res = await backend.launchGame(target, game.install_dir);
      setActionToast(res);
    } catch (err) {
      setActionToast(err instanceof Error ? err.message : `Failed to launch ${game.title}`);
    }
  }

  async function handlePlayFeatured() {
    if (!featuredGame) return;
    await handlePlayGameById(featuredGame);
  }

  function handleRemoveGameFromDashboard(game: GameEntry) {
    playCue("back");
    const next = Array.from(new Set([...hiddenGameIds, game.id]));
    setHiddenGameIds(next);
    saveHiddenGameIds(next);
    setRemoveConfirmGame(null);
    if (selectedGameId === game.id) {
      setSelectedGameId(null);
    }
    setActionToast(`Removed "${game.title}" from the Dashboard. Restore anytime in Settings.`);
  }

  async function handleLaunchWithBankProfile(game: GameEntry, bankIdx: EdgeSlotIndex) {
    playCue("enter");
    setPlayWithProfileGame(null);
    if (activeSlot && isGameSirModel(activeSlot.model_id)) {
      const ws = loadGameSirWorkspace(activeSlot.model_id);
      const bNum = bankIdx as GameSirBankNumber;
      const bank = ws.banks[bNum] ?? ws.banks[1];
      const nextWs = { ...ws, activeBank: bNum };
      saveGameSirWorkspace(activeSlot.model_id, nextWs);
      window.dispatchEvent(
        new CustomEvent("x20-gamesir-workspace-updated", { detail: { modelId: activeSlot.model_id } })
      );
      const nextCfg: StudioConfigState = {
        ...studioConfig,
        curves: {
          ...studioConfig.curves,
          l_stick: {
            ...studioConfig.curves.l_stick,
            innerDeadzone: bank.left_stick.deadzone.start,
            outerFull: bank.left_stick.deadzone.end,
            antiDeadzone: bank.left_stick.deadzone.anti_start,
          },
          r_stick: {
            ...studioConfig.curves.r_stick,
            innerDeadzone: bank.right_stick.deadzone.start,
            outerFull: bank.right_stick.deadzone.end,
            antiDeadzone: bank.right_stick.deadzone.anti_start,
          },
          lt: {
            ...studioConfig.curves.lt,
            innerDeadzone: bank.lt.deadzone.start,
            outerFull: bank.lt.deadzone.end,
          },
          rt: {
            ...studioConfig.curves.rt,
            innerDeadzone: bank.rt.deadzone.start,
            outerFull: bank.rt.deadzone.end,
          },
        },
        gate: bank.right_stick.square === 1 ? "Square" : "Circular",
        vibration: {
          ...studioConfig.vibration,
          leftGrip: bank.fun.motors.left,
          rightGrip: bank.fun.motors.right,
          leftTrigger: bank.fun.motors.left_trigger,
          rightTrigger: bank.fun.motors.right_trigger,
        },
        dirtyCount: 0,
      };
      onUpdateConfig(() => nextCfg);
      void backend.gamesirSwitchProfile(bNum).catch(() => {});
      void backend
        .gamesirApplyFullConfig(
          buildGameSirFullApplyPayload(activeSlot.model_id, activeSlot.eco_mode, nextCfg, nextWs)
        )
        .catch(() => {});
      setActionToast(`Loaded GameSir Bank ${bNum} (${bank.name}) & launching ${game.title}...`);
    } else {
      const switched = switchEdgeBank(studioConfig, bankIdx);
      onUpdateConfig(() => switched);
      if (activeSlot) {
        void backend
          .applyStudioConfig(activeSlot.slot_index, buildStudioApplyPayload(switched))
          .catch(() => {});
        if (switched.pcMode.enabled) {
          void backend.configurePcMode(buildPcModeConfigPayload(switched)).catch(() => {});
        }
      }
      const bankLabel = switched.edgeSlotNames[bankIdx] || `Bank ${bankIdx}`;
      setActionToast(`Loaded "${bankLabel}" & launching ${game.title}...`);
    }
    await handlePlayGameById(game);
  }

  async function handleLaunchWithSavedSetup(game: GameEntry, setupId: string) {
    playCue("enter");
    setPlayWithProfileGame(null);
    if(!activeSlot){setActionToast("Connect the matching controller first.");return}
    try{
    if (activeSlot && isGameSirModel(activeSlot.model_id)) {
      const ws = loadGameSirWorkspace(activeSlot.model_id);
      const gsProf = ws.gameProfiles.find((p) => p.id === setupId);
      if(!gsProf)throw Error("No matching game profile.");
      if (gsProf) {
        const nextWs = {
          ...ws,
          activeGameProfileId: gsProf.id,
          banks: { ...ws.banks, [ws.activeBank]: gsProf.bank },
          lightProfile: gsProf.light,
          homeRing: gsProf.homeRing,
        };
        saveGameSirWorkspace(activeSlot.model_id, nextWs);
        window.dispatchEvent(
          new CustomEvent("x20-gamesir-workspace-updated", { detail: { modelId: activeSlot.model_id } })
        );
        const nextCfg = gsProf.studioSnapshot ? { ...gsProf.studioSnapshot, dirtyCount: 0 } : studioConfig;
        if (gsProf.studioSnapshot) {
          onUpdateConfig(() => nextCfg);
        }
        if(activeSlot.connected){
          const result=await backend.gamesirApplyFullConfig(buildGameSirFullApplyPayload(activeSlot.model_id,activeSlot.eco_mode,nextCfg,nextWs));
          if(!result.hardware_written)throw Error(result.summary);
        }
        setActionToast(`Loaded GameSir profile "${gsProf.gameName}" & launching ${game.title}...`);
      }
    } else {
      const found = studioConfig.setups.find((s) => s.id === setupId);
      if (!found?.values || found.model!==activeSlot?.model_id) {setActionToast("No compatible tuning in this setup.");return;}
      {
        const applied: StudioConfigState = {
          ...structuredClone(found.values),setups:studioConfig.setups,
          dirtyCount: 0,
        };
        onUpdateConfig(() => applied);
        if(activeSlot.connected&&!activeSlot.model_id.startsWith("eightbitdo_")&&activeSlot.model_id!=="x01"){
          const result=await backend.applyStudioConfig(activeSlot.slot_index,buildStudioApplyPayload(applied));
          if(!result.write_unlocked||!result.packet_count)throw Error(result.summary);
        }
        if(applied.pcMode.enabled)await backend.configurePcMode(buildPcModeConfigPayload(applied));
        setActionToast(`Loaded setup "${found.name}" & launching ${game.title}...`);
      }
    }
    }catch(e){setActionToast("Setup could not be applied. "+String(e));return}
    await handlePlayGameById(game);
  }

  function handleToggleHapticsLive() {
    const nextOn = !studioConfig.vibration.universalHaptics;
    const nextCfg = {
      ...studioConfig,
      vibration: { ...studioConfig.vibration, universalHaptics: nextOn },
    };
    onUpdateConfig((prev) => ({
      ...prev,
      vibration: { ...prev.vibration, universalHaptics: nextOn },
      dirtyCount: prev.dirtyCount + 1,
    }));
    if (nextOn) {
      void backend.startWasapiHaptics(
        activeSlot?.slot_index ?? 1,
        buildHapticsConfigPayload(nextCfg),
        activeSlot?.eco_mode ?? false
      );
    } else {
      void backend.stopWasapiHaptics();
    }
  }

  function handleToggleMouseLive() {
    const nextOn = !studioConfig.mouseMode.enabled;
    const nextCfg = {
      ...studioConfig,
      mouseMode: { ...studioConfig.mouseMode, enabled: nextOn },
    };
    onUpdateConfig((prev) => ({
      ...prev,
      mouseMode: { ...prev.mouseMode, enabled: nextOn },
      dirtyCount: prev.dirtyCount + 1,
    }));
    const payload = buildPcModeConfigPayload(nextCfg);
    if (nextOn || nextCfg.pcMode.enabled) {
      void backend.startPcModeRuntime(activeSlot?.slot_index ?? 1, payload);
    } else {
      void backend.stopPcModeRuntime();
    }
  }

  function handleTogglePcModeLive() {
    const nextOn = !studioConfig.pcMode.enabled;
    const nextCfg = {
      ...studioConfig,
      pcMode: { ...studioConfig.pcMode, enabled: nextOn },
    };
    onUpdateConfig((prev) => ({
      ...prev,
      pcMode: { ...prev.pcMode, enabled: nextOn },
      dirtyCount: prev.dirtyCount + 1,
    }));
    const payload = buildPcModeConfigPayload(nextCfg);
    if (nextOn || nextCfg.mouseMode.enabled) {
      void backend.startPcModeRuntime(activeSlot?.slot_index ?? 1, payload);
    } else {
      void backend.stopPcModeRuntime();
    }
  }

  const railRef=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const rail=railRef.current!
    const header=rail.parentElement!
    const position=()=>{
      const box=rail.getBoundingClientRect()
      if(box.width)rail.style.setProperty("--center",((window.innerWidth/2-box.left)*rail.offsetWidth/box.width)+"px")
    }
    const observer=new ResizeObserver(position)
    for(const child of Array.from(header.children))observer.observe(child)
    window.addEventListener("resize",position)
    position()
    return ()=>{observer.disconnect();window.removeEventListener("resize",position)}
  },[])

  const gameTitle=currentlyPlaying?.matched_game_title
  const caption=currentlyPlaying?.window_title?.trim()??""
  const suffix=gameTitle&&caption.toLowerCase().startsWith(gameTitle.toLowerCase())
    ?caption.slice(gameTitle.length).replace(/^[\s:|–—-]+/,"").trim():""
  const phase=/^(?:in (?:a )?match|match in progress|live match)$/i.test(suffix)?"In match"
    :/^(?:in (?:the )?lobby|lobby)$/i.test(suffix)?"In lobby"
    :/^(?:searching for (?:a )?match|matchmaking)$/i.test(suffix)?"Matchmaking":"In Game"
  const [minutes,elapsed]=useState(0)
  useEffect(()=>{
    if(!gameTitle)return
    const since=Date.now()
    elapsed(0)
    const timer=setInterval(()=>elapsed(Math.floor((Date.now()-since)/60000)),60000)
    return ()=>clearInterval(timer)
  },[gameTitle])
  const [online,setOnline]=useState(()=>navigator.onLine)
  useEffect(()=>{
    const sync=()=>setOnline(navigator.onLine)
    window.addEventListener("online",sync)
    window.addEventListener("offline",sync)
    sync()
    return ()=>{
      window.removeEventListener("online",sync)
      window.removeEventListener("offline",sync)
    }
  },[])
  const connectedPad=activeSlot?.connected?activeSlot:slots.find(slot=>slot?.connected)
  const statusColor=!online?"#8591A2":connectedPad?"#34D399":"#FF535C"
  const transport=connectedPad?formatSlotPillShort(connectedPad):online?"No controller":"Offline"
  const pillLabel=[!online&&connectedPad?uiText("Offline"):null,uiText(transport),uiText("Player")+" "+(connectedPad?.slot_index??activeSlot?.slot_index??1)].filter(Boolean).join(" · ")

  return (
    <div className="ps5-stage" data-testid="ps5-theme-shell">
      <PS5Backdrop
        scope={section==="games"||section==="studio"?section:undefined}
        mode={section === "games" ? "games" : section === "controllers" ? "controllers" : "studio"}
        featuredGame={featuredGame}
        games={orderedGames}
        activeSlot={activeSlot}
        onHeroSrcResolved={setResolvedHeroSrc}
      />

      {/* Frameless Horizon Mode Top Bar */}
      <header
        data-tauri-drag-region
        className="x20-drag-region wake-ui-part wake-ui-d1 vg-top"
        style={{
          position: "relative",
          zIndex: 10,
          height: 68,
          padding: "0 24px 0 44px",
          display: "grid",
          gridTemplateColumns: "auto minmax(0,1fr) auto",
          alignItems: "center",
          flexShrink: 0,
        }}
      >
        {/* Main navigation */}
        <div
          className="x20-no-drag"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            width: "fit-content",
          }}
        >
          <button
            type="button"
            data-testid="horizon-brand-logo"
            onClick={() => onSelectSection("games")}
            title="Voltgeist Home"
            className="vg-home-mark"
          >
            <img src="/brand/voltgeist-mark.png" width={36} height={36} alt="Voltgeist" />
          </button>

          <nav
            className="vg-nav" aria-label="Main"
            data-testid="ps5-primary-nav-pill"
          >
            {(
              [
                { id: "games", label: tr(language, "games") },
                { id: "studio", label: tr(language, "studio") },
                { id: "community", label: tr(language, "community") },
              ] as { id: PS5Section; label: string }[]
            ).map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === section) return;
                    guardStudioSwitch(() => onSelectSection(item.id));
                  }}
                  data-testid={`ps5-nav-${item.id}`}
                  aria-current={active?"page":undefined}
                >
                  {active && <motion.span className="vg-track" layoutId="console-top-nav-line"
                    transition={{duration:0.24,ease:[.22,1,.36,1]}}/>}
                  <span style={{ position: "relative", zIndex: 1 }}>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <HorizonSupportWidget />

        </div>
        <div ref={railRef} data-searching={commandOpen} className="x20-no-drag searchRail" data-playing={!!currentlyPlaying?.matched_game_title}>
          <button
            type="button"
            data-testid="console-cmd-palette-btn"
            onClick={() => {
              playCue("nav");
              setControllerPopoverOpen(false);
              setControlCenterOpen(false);
              setSearchOpen(false);
              setCommandOpen((v) => !v);
            }}
            title="Search commands, settings, tabs, and games (Ctrl+K)"
            className="vg-cmd-bar" aria-keyshortcuts="Control+k" aria-expanded={commandOpen}
          >
            <SearchGlyph />
            <span className="vg-cmd-bar-placeholder">Search Voltgeist...</span>

          </button>
          {updateInfo?.available &&
            <UpdateBanner release={updateInfo.available} variant="ps5" onClick={onOpenUpdateModal}/>}
          <AnimatePresence>{
            currentlyPlaying?.matched_game_title && (() => {
            const matchedLibraryGame = games.find(
              (g) =>
                g.title.toLowerCase() ===
                currentlyPlaying.matched_game_title!.toLowerCase()
            );
            return (
              <motion.button
                type="button"
                data-testid="currently-playing-pill"
                className="gameReveal"
                key="active-game"
                initial={{opacity:0,x:10}}
                animate={{opacity:1,x:0,transition:{duration:.19,delay:.17}}}
                exit={{opacity:0,x:10,transition:{duration:.12}}}
                onClick={() => {
                  playCue("nav");
                  if (matchedLibraryGame) {
                    setSelectedGameId(matchedLibraryGame.id);
                    if (section !== "games") {
                      guardStudioSwitch(() => onSelectSection("games"));
                    }
                  } else {
                    openPs5StudioCategory("profiles");
                  }
                }}
                title={
                  currentlyPlaying.recommended_profile
                    ? `Currently Playing ${currentlyPlaying.matched_game_title} · Setup: ${currentlyPlaying.recommended_profile}`
                    : `Currently Playing ${currentlyPlaying.matched_game_title}`
                }
              >
                {matchedLibraryGame?.cover_data_uri ? (
                  <img
                    src={matchedLibraryGame.cover_data_uri}
                    alt=""
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 5,
                      objectFit: "cover",
                      flexShrink: 0,
                      border: "1px solid rgba(255, 255, 255, 0.12)",
                    }}
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 5,
                      background: "rgba(255, 255, 255, 0.08)",
                      border: "1px solid rgba(255, 255, 255, 0.10)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                      <path d="M3.2 2.2L10 6L3.2 9.8V2.2Z" fill="rgba(248,250,252,0.88)" />
                    </svg>
                  </span>
                )}
                <span className="gameInfo">
                  <strong><GameLine text={currentlyPlaying.matched_game_title}/></strong>
                  <small><GameLine text={[uiText(phase),String(Math.floor(minutes/60)).padStart(2,"0")+":"+String(minutes%60).padStart(2,"0"),currentlyPlaying.recommended_profile].filter(Boolean).join(" · ")}/></small>
                </span>
              </motion.button>
            );
          })()}</AnimatePresence>
        </div>

        {/* Right Controls: Focus Mode, Control Center (Tools), Controllers, Settings, Controller Pill, Clock, Window Chrome */}
        <div
          className="x20-no-drag"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 9,
          }}
        >
          {focusMode.active && (
            <button
              type="button"
              data-testid="focus-mode-pill"
              onClick={() => {
                playCue("button");
                toggleManualFocusMode();
              }}
              title={`Focus Mode (${focusMode.reason ?? "Active"}): Gamepad menu navigation paused so B and other buttons stay in the editor.`}
              style={{
                height: 36,
                padding: "0 13px",
                borderRadius: 999,
                background: "rgba(16, 185, 129, 0.16)",
                border: "1px solid rgba(52, 211, 153, 0.52)",
                color: "#A7F3D0",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                whiteSpace: "nowrap",
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  background: "#34D399",
                  boxShadow: "0 0 8px rgba(52, 211, 153, 0.9)",
                }}
              />
              <span>Focus Mode</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playCue("nav");
              setControllerPopoverOpen(false);
              setSearchOpen(false);
              setControlCenterOpen((v) => !v);
            }}
            data-testid="ps5-control-center-btn"
            title="Open Control Center & Tools (Tab)"
            className="ps5-icon-circle"
            style={{
              width: 36,
              height: 36,
              borderColor: controlCenterOpen
                ? "rgba(137, 194, 255, 0.85)"
                : undefined,
            }}
          >
            <ControlCenterGlyph />
          </button>

          {/* Detached Standalone Player Docks / Controllers Button */}
          <button
            type="button"
            data-testid="ps5-nav-controllers"
            onClick={() => {
              playCue("nav");
              setControllerPopoverOpen(false);
              setControlCenterOpen(false);
              setSearchOpen(false);
              onSelectSection(section === "controllers" ? "games" : "controllers");
            }}
            title={tr(language, "playerDocks")}
            className="ps5-icon-circle"
            style={{
              width: 36,
              height: 36,
              borderColor: section === "controllers" ? "rgba(137, 194, 255, 0.9)" : undefined,
              backgroundColor: section === "controllers" ? "rgba(46, 124, 246, 0.34)" : undefined,
            }}
          >
            <PadIconGlyph />
          </button>

          {/* Settings / Tools Gear Button right beside Search */}
          <button
            type="button"
            data-testid="ps5-tools-settings-btn"
            onClick={() => {
              playCue("enter");
              setControllerPopoverOpen(false);
              setControlCenterOpen(false);
              setSearchOpen(false);
              setToolsOverlayOpen((v) => !v);
            }}
            title="Tools & Settings (Diagnostics, Write Scan, Themes, Updates, Bluetooth, Support)"
            className="ps5-icon-circle"
            style={{
              width: 36,
              height: 36,
              borderColor: toolsOverlayOpen ? "rgba(137, 194, 255, 0.9)" : undefined,
              backgroundColor: toolsOverlayOpen ? "rgba(61, 139, 255, 0.3)" : undefined,
            }}
          >
            <SettingsGearGlyph />
          </button>

          {section==="games"&&<ProfilePicture key={communityIdentity?.uid} user={communityIdentity} updated={p=>{setCommunityIdentity(p);onIdentityChange?.(p)}}/>}
          {/* Compact Top Status Pill: "2.4 GHz · Player 1" (Quick Panel moved to bottom-right RGB pill!) */}
          <button
            type="button"
            data-testid="ps5-controller-pill"
            onClick={() => {
              playCue("nav");
              setControlCenterOpen(false);
              setSearchOpen(false);
              if (section === "games") {
                setControllerPopoverOpen((v) => !v);
              } else {
                onSelectSection("controllers");
              }
            }}
            title={
              section === "games"
                ? "Expand bottom controller dock"
                : "Open Player Docks & Controllers"
            }
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              height: 36,
              padding: "0 14px",
              borderRadius: 999,
              backgroundColor: "rgba(14, 20, 34, 0.84)",
              border: "1px solid rgba(255, 255, 255, 0.16)",
              boxShadow: "0 6px 18px rgba(0, 0, 0, 0.32)",
              fontSize: 12.5,
              color: "#FFFFFF",
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                backgroundColor: statusColor,
                boxShadow: online&&connectedPad?"0 0 8px #34D39999":undefined,
              }}
            />
            <span style={{ fontWeight: 600 }}>{pillLabel}</span>
          </button>

          {/* Clickable 12h / 24h Clock Toggle */}
          <button
            type="button"
            data-testid="horizon-clock-btn"
            onClick={() => onToggleClockFormat?.()}
            title={`Click to switch clock format (currently ${clock24h ? "24-hour" : "12-hour"})`}
            style={{
              background: "rgba(255, 255, 255, 0.05)",
              border: "1px solid rgba(255, 255, 255, 0.10)",
              borderRadius: 999,
              height: 34,
              padding: "0 12px",
              fontFamily: "var(--font-display)",
              fontSize: 15,
              fontWeight: 500,
              color: "rgba(255,255,255,0.92)",
              fontVariantNumeric: "tabular-nums",
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            {clock}
          </button>

          {/* Crisp Balanced Frameless Window Controls */}
          <div
            className="x20-no-drag"
            onMouseDown={(e) => e.stopPropagation()}
            style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: 4 }}
          >
            <button
              type="button"
              aria-label="Minimize window"
              title="Minimize"
              data-testid="win-min-btn"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => void backend.windowMinimize()}
              className="x20-win-btn x20-no-drag"
              style={{ width: 32, height: 28, borderRadius: 8 }}
            >
              &#x2013;
            </button>
            <button
              type="button"
              aria-label="Toggle window or fullscreen"
              title="Window / Maximize"
              data-testid="win-max-btn"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => void backend.windowToggleMaximize()}
              className="x20-win-btn x20-no-drag"
              style={{ width: 32, height: 28, borderRadius: 8 }}
            >
              &#9633;
            </button>
            <button
              type="button"
              aria-label="Close window"
              title="Close"
              data-testid="win-close-btn"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => void backend.windowClose()}
              className="x20-win-btn x20-win-btn-close x20-no-drag"
              style={{ width: 32, height: 28, borderRadius: 8 }}
            >
              &times;
            </button>
          </div>
        </div>
      </header>

      {/* Bottom-Right RGB Controller Pill + Upward Quick Panel + Center RGB Controller + Piston Greeting */}
      {section === "games" && (
        <PS5BottomControllerDock dashboardSelected={dashboardSelected}
          open={controllerPopoverOpen}
          onToggleOpen={() => {
            setControlCenterOpen(false);
            setSearchOpen(false);
            setControllerPopoverOpen((v) => !v);
          }}
          onClose={() => setControllerPopoverOpen(false)}
          slots={slots}
          activeSlot={activeSlot}
          studioConfig={{...studioConfig,rgb:{...studioConfig.rgb,brightness:controllerPopoverOpen?gameSirBrightness():studioConfig.rgb.brightness}}}
          cardFlipped={cardFlipped}
          onToggleCardFlip={() => {
            playCue("button");
            setCardFlipped((v) => !v);
          }}
          muted={muted}
          surpriseFeedback={surpriseNote}
          pistonHeader={
            <HorizonRainmeterGreeting
              identity={communityIdentity}
              language={language}
              heroImageSrc={resolvedHeroSrc}
              accentHex={featuredGame?.accent_hex}
              onOpenClaimHandle={() => {
                playCue("enter");
                setControllerPopoverOpen(false);
                onSelectSection("community");
              }}
            />
          }
          onSelectSlot={(idx) => onFocusPlayer(idx)}
          onOpenPickerForSlot={(idx) => {
            setControllerPopoverOpen(false);
            onOpenPickerForSlot(idx);
          }}
          onRemoveSlot={(idx) => onRemoveSlot(idx)}
          onChangeFinish={(idx) => onChangeColor(idx)}
          onRefreshLive={() => onScanLiveControllers()}
          onToggleEco={(idx) => onToggleEco(idx)}
          onTogglePcMode={handleTogglePcModeLive}
          onToggleHaptics={handleToggleHapticsLive}
          onToggleMouseMode={handleToggleMouseLive}
          onOpenControllers={() => {
            setControllerPopoverOpen(false);
            onSelectSection("controllers");
          }}
          onOpenStudio={() => {
            setControllerPopoverOpen(false);
            onSelectSection("studio");
          }}
          onToggleMuted={onToggleMuted}
          onChangeMasterVibration={(val) =>
            onUpdateConfig((prev) => ({
              ...prev,
              vibration: { ...prev.vibration, masterIntensity: val },
              dirtyCount: prev.dirtyCount + 1,
            }))
          }
          onChangeRgbBrightness={setDockBrightness}
          onVibrateTest={handleVibratePadTest}
          onSurpriseMe={handleSurpriseMe}
        />
      )}

      {/* Search & Add Game / Folder Sheet */}
      {searchOpen && (
        <div
          className="ps5-glass-sheet fx-popover-drop"
          data-testid="ps5-search-sheet"
          style={{
            position: "absolute",
            top: 76,
            right: 48,
            width: 500,
            padding: "18px 20px",
            borderRadius: 20,
            zIndex: 55,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#FFFFFF" }}>
              Add or Search Games
            </div>
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              className="ps5-chip"
              style={{ height: 26, fontSize: 11.5 }}
            >
              Close
            </button>
          </div>

          <form onSubmit={handleSearchSubmit} style={{ display: "flex", gap: 8 }}>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title (e.g. wukong, sekiro, valorant, genshin...)"
              style={{
                flex: 1,
                height: 36,
                padding: "0 14px",
                borderRadius: 999,
                border: "1px solid rgba(255,255,255,0.24)",
                backgroundColor: "rgba(0,0,0,0.48)",
                color: "#FFFFFF",
                fontSize: 13,
                outline: "none",
              }}
            />
            <button
              type="submit"
              className="ps5-frosted-pill-primary"
              style={{ height: 36, padding: "0 16px", fontSize: 12.5 }}
            >
              Match &amp; Add
            </button>
          </form>

          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
            <input
              type="text"
              value={customExePath}
              onChange={(e) => setCustomExePath(e.target.value)}
              placeholder="Add a game .exe path (e.g. C:\Games\MyGame\game.exe)"
              style={{
                height: 34,
                padding: "0 12px",
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.18)",
                backgroundColor: "rgba(0,0,0,0.4)",
                color: "#FFFFFF",
                fontSize: 12,
                outline: "none",
              }}
            />
            <button
              type="button"
              onClick={() => {
                if (!customExePath.trim()) return;
                void onAddGameExe(customExePath.trim())
                  .then(() => {
                    setCustomExePath("");
                    setSearchOpen(false);
                  })
                  .catch((e) => setSearchError(String(e)));
              }}
              className="ps5-frosted-pill"
              style={{ height: 34, padding: "0 14px", fontSize: 12 }}
            >
              Add Game
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
            <input
              type="text"
              value={customFolderPath}
              onChange={(e) => setCustomFolderPath(e.target.value)}
              placeholder="Scan a custom game folder (e.g. D:\Games)"
              style={{
                height: 34,
                padding: "0 12px",
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.18)",
                backgroundColor: "rgba(0,0,0,0.4)",
                color: "#FFFFFF",
                fontSize: 12,
                outline: "none",
              }}
            />
            <button
              type="button"
              onClick={() => {
                if (!customFolderPath.trim()) return;
                void onAddGameFolder(customFolderPath.trim())
                  .then(() => {
                    setCustomFolderPath("");
                    setSearchOpen(false);
                  })
                  .catch((e) => setSearchError(String(e)));
              }}
              className="ps5-frosted-pill"
              style={{ height: 34, padding: "0 14px", fontSize: 12 }}
            >
              Add Folder
            </button>
          </div>

          {searchError && <div style={{ fontSize: 12, color: "#FCA5A5" }}>{searchError}</div>}
        </div>
      )}

      {/* Main Content: Instant Zero-Lag Section Switch (no exit-wait delay blocking clicks!) */}
      <main
        className="wake-ui-part wake-ui-d2"
        style={{
          position: "relative",
          zIndex: 3,
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          className="vg-section"
          key={section}
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
          }}
        >
            {section === "games" && (
          <PS5GamesHome
            games={orderedGames}
            featuredGame={featuredGame}
            studioConfig={studioConfig}
            toast={actionToast}
            onSelectGame={(id) => {
              playCue("nav");
              setSelectedGameId(id);
              setActionToast(null);
            }}
            onOpenSearch={() => setSearchOpen((v) => !v)}
            onOpenStudio={(tab) => {
              if (tab) {
                onSelectStudioTab(tab);
                setPs5StudioCat(mapStudioTabToPs5Cat(tab));
              }
              onSelectSection("studio");
            }}
            onRescan={onRescanGames}
            onPlayGame={() => void handlePlayFeatured()}
            newsroom={newsroomFeed}
            spotlightItem={communitySpotlight}
            topCommunityItems={topCommunityItems}
            updateInfo={updateInfo}
            language={language}
            onOpenCommunity={() => {
              playCue("nav");
              onSelectSection("community");
            }}
            onOpenUpdateModal={onOpenUpdateModal}
            currentlyPlayingTitle={currentlyPlaying?.matched_game_title ?? null}
            offline={offlineMode}
            onRefreshNewsroom={() => void refreshNewsroom(false)}
            onOpenWallpaperPicker={() => {
              playCue("button");
              setWallpaperModalOpen(true);
            }}
            onOpenGameContextMenu={(game, clientX, clientY) => {
              playCue("nav");
              setSelectedGameId(game.id);
              const menuW = 256;
              const menuH = 212;
              const x = Math.min(Math.max(12, clientX), Math.max(12, window.innerWidth - menuW - 12));
              const y = Math.min(Math.max(12, clientY), Math.max(12, window.innerHeight - menuH - 12));
              setGameContextMenu({ game, x, y });
            }}
          />
        )}

        {section === "community" && (
          <div style={{ flex: 1, minHeight: 0, padding: "4px 44px 10px", display: "flex", flexDirection: "column" }}>
            <CommunityPage initialIdentity={communityIdentity}
              draftTitle={shareTitle} canPublish={!!activeSlot}
              slot={
                activeSlot ?? {
                  slot_index: 1,
                  model_id: "x20_pro",
                  display_name: "EasySMX X20 Pro",
                  nickname: "",
                  connection: "dongle24_g",
                  transport_label: "Offline",
                  connected: false,
                  battery_pct: null,
                  battery_label: "Not reported",
                  firmware: "",
                  polling_hz: 1000,
                  eco_mode: false,
                  discovery_mode: "manual",
                  accent_hex: "#4C8BFF",
                  finish_id: "native",
                  image_path: "/controllers/x20_pro/front-full.webp",
                  rear_image_path: "/controllers/x20_pro/rear-full.webp",
                  available_finishes: [],
                  has_screen: true,
                  has_rgb: true,
                  has_gyro: true,
                  has_trigger_haptics: true,
                  motor_count: 4,
                  macro_slots: ["M1", "M2", "M3", "M4", "M5", "M6"],
                  native_supported: true,
                  capabilities: {
                    sticks: 2,
                    triggers: 2,
                    motors: 4,
                    turbo: 1,
                    macros: 6,
                    changekey: 1,
                    lighting: 1,
                    engine: 1,
                    nfc: 0,
                    sensor: 1,
                    raw_hex: "",
                  },
                }
              }
              config={studioConfig}
              language={language}
              onIdentityChanged={(id) => {
                setCommunityIdentity(id);
                onIdentityChange?.(id);
              }}
              onOpenStudioCategory={(cat) => {
                const mapped: PS5StudioCategory =
                  cat === "vibration" ? "haptics" : cat === "overview" ? "profiles" : cat;
                setPs5StudioCat(mapped);
                onSelectSection("studio");
              }}
              onChange={onUpdateConfig}
              variant="ps5"
            />
          </div>
        )}

        {section === "controllers" && (
          <PS5ControllersView
            slots={slots}
            activeSlot={activeSlot}
            cardFlipped={cardFlipped}
            onToggleCardFlip={() => {
              playCue("button");
              setCardFlipped((v) => !v);
            }}
            onSelectSlot={(idx) => onFocusPlayer(idx)}
            onConfigureStudio={() => {
              playCue("enter");
              onSelectSection("studio");
            }}
            onSwitchController={(idx) => onOpenPickerForSlot(idx)}
            onChangeFinish={(idx) => onChangeColor(idx)}
            onRemoveSlot={(idx) => onRemoveSlot(idx)}
            onScanHardware={onScanLiveControllers}
          />
        )}

        {section === "studio" &&
          (activeSlot ? (
            <PS5StudioWorkspace
              slot={activeSlot}
              featuredGame={featuredGame}
              games={games}
              currentlyPlayingGame={currentlyPlaying?.matched_game_title ?? null}
              category={ps5StudioCat}
              language={language}
              onSelectCategory={(cat) => {
                if (cat === ps5StudioCat) return;
                playCue("nav");
                setPs5StudioCat(cat);
              }}
              onOpenCommunity={(share) => {
                if(share){
                  setShareTitle(activeSlot.display_name+" · "+studioConfig.edgeSlotNames[studioConfig.activeEdgeSlot]);
                  onSelectSection("community");
                  return;
                }
                guardStudioSwitch(() => {
                  playCue("nav");
                  onSelectSection("community");
                });
              }}
              presets={presets}
              studioConfig={studioConfig}
              onUpdateConfig={onUpdateConfig}
              onApplyConfig={onApplyConfig}
              onToggleEco={() => onToggleEco(activeSlot.slot_index)}
              onOpenEcoDetails={onOpenEcoDetails}
            />
          ) : (
            <div data-testid="ps5-studio-empty-state" className="studioOffline fx-fwoosh-in">
              <h2>Connect a controller</h2><p>Connect via USB, receiver or Bluetooth to open Studio.</p>
              <button data-testid="ps5-empty-scan-btn" onClick={onScanLiveControllers}>Scan again</button>
              <button onClick={()=>onSelectSection("games")}>Back to Games</button>
            </div>
          ))}
        </div>
      </main>

      {/* Bottom Bar: Clean Xbox/Console Prompts */}
      <footer
        style={{
          position: "relative",
          zIndex: 5,
          height: 54,
          padding: "0 48px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexShrink: 0,
        }}
      >
        <div className="vg-key-guide">
          <KeyBadge
            glyph="A"
            label="Select"
            color="#78C39D"
            onClick={() => {
              if (section === "games" && featuredGame) void handlePlayFeatured();
              else if (section === "controllers") onSelectSection("studio");
            }}
          />
          <KeyBadge
            glyph="B"
            label="Back"
            color="#D78286"
            onClick={() => {
              if (section !== "games") {
                guardStudioSwitch(() => onSelectSection("games"));
              }
            }}
          />
          <KeyBadge
            glyph="Y"
            label="Rescan"
            color="#D9B675"
            onClick={onRescanGames}
          />
          <KeyBadge
            glyph="LB / RB"
            label="Switch tabs"
            color="#C4D1E6"
            onClick={() => {
              if (section === "studio") {
                const idx = Math.max(0, visibleStudioCats.indexOf(ps5StudioCat));
                const next = visibleStudioCats[(idx + 1) % visibleStudioCats.length];
                guardStudioSwitch(() => {
                  playCue("nav");
                  setPs5StudioCat(next);
                });
              } else {
                onSelectSection(section === "games" ? "studio" : "games");
              }
            }}
          />
          <KeyBadge
            glyph="Tab"
            label="Control Center"
            color="#89C2FF"
            onClick={() => {
              playCue("nav");
              setControlCenterOpen((v) => !v);
            }}
          />
        </div>

        {section === "studio" && activeSlot && (
          <div style={{ display: "flex", alignItems: "center", gap: 12,minWidth:0 }}>
            <span role="status" title={applyFeedback||undefined}
              style={{
                fontSize: 12.5,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",
                color:
                  studioConfig.dirtyCount === 0 && applyFeedback?.includes("Retry device sync")
                    ? "#ffd09a"
                    : "rgba(255,255,255,0.72)",
              }}
            >
              {studioConfig.dirtyCount === 0
                ? applyFeedback || (activeSlot.connected ? "No pending edits" : "Offline draft")
                : `${studioConfig.dirtyCount} ${uiText("unsaved edits")}`}
            </span>
            <button
              type="button"
              disabled={studioConfig.dirtyCount === 0 && !isGameSirModel(activeSlot?.model_id) && !applyFeedback?.includes("Retry device sync")}
              onClick={onApplyConfig}
              className="ps5-frosted-pill-primary"
              style={{ borderRadius: 4, height: 34, padding: "0 18px", fontSize: 13,flexShrink:0 }}
            >
              Apply Changes
            </button>
          </div>
        )}
      </footer>

      {/* Pop-Up Bottom Circular Dock Control Center (always mounted so portal AnimatePresence animates enter & exit) */}
      <PS5ControlCenter
        open={controlCenterOpen}
        slots={slots}
        activeSlot={activeSlot}
        studioConfig={studioConfig}
        muted={muted}
        language={language}
        onClose={() => setControlCenterOpen(false)}
        onUpdateConfig={onUpdateConfig}
        onFocusPlayer={onFocusPlayer}
        onOpenPickerForSlot={onOpenPickerForSlot}
        onScanLiveControllers={onScanLiveControllers}
        onToggleEco={onToggleEco}
        onTogglePcMode={handleTogglePcModeLive}
        onToggleHaptics={handleToggleHapticsLive}
        onToggleMouseMode={handleToggleMouseLive}
        onToggleMuted={onToggleMuted}
        onSelectLanguage={(lang) => onSelectLanguage?.(lang)}
        onOpenSettings={() => setToolsOverlayOpen(true)}
        onOpenControllers={() => onSelectSection("controllers")}
        onOpenStudioCategory={(cat) => openPs5StudioCategory(cat)}
        requestedDock={controlCenterRequestedDock}
        onRequestedDockConsumed={() => setControlCenterRequestedDock(null)}
        initialAgentPrompt={agentInitialPrompt}
        onInitialAgentPromptConsumed={() => setAgentInitialPrompt(null)}
      />

      {/* macOS Spotlight Ctrl+K Quick Command Palette */}
      <AnimatePresence>
        {commandOpen && (
          <motion.div
            data-testid="console-command-palette"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={() => setCommandOpen(false)}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 95,
              background: "rgba(4, 8, 18, 0.65)",
              backdropFilter: "blur(12px)",
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "center",
              paddingTop: 110,
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.97 }}
              transition={{ duration: 0.14, ease: "easeOut" }}
              onClick={(e) => e.stopPropagation()}
              className="ps5-glass-sheet"
              style={{
                width: "min(580px, 92vw)",
                borderRadius: 22,
                padding: 16,
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <input
                autoFocus
                type="text"
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    playCue("back");
                    setCommandOpen(false);
                  }
                }}
                placeholder="Jump to a game, Studio workbench, Diagnostics, Theme, or Action..."
                style={{
                  height: 44,
                  padding: "0 16px",
                  borderRadius: 14,
                  background: "rgba(5, 10, 22, 0.72)",
                  border: "1px solid rgba(138, 175, 235, 0.3)",
                  color: "#FFFFFF",
                  fontSize: 14.5,
                  outline: "none",
                }}
              />
              <div className="scroll-clean" style={{ maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                {[
                  ...(commandQuery.trim().length > 0
                    ? [
                        {
                          label: `Ask Voltgeist: "${commandQuery.trim()}"`,
                          run: () => {
                            setAgentInitialPrompt(commandQuery.trim());
                            setControlCenterRequestedDock("agent");
                            setControlCenterOpen(true);
                          },
                        },
                      ]
                    : []),
                  {
                    label: "Open Voltgeist (Control Center Pop-Up)",
                    run: () => {
                      setControlCenterRequestedDock("agent");
                      setControlCenterOpen(true);
                    },
                  },
                  { label: "Open Buttons & 6-Box Showcase", run: () => openPs5StudioCategory("buttons") },
                  { label: "Open Stick Curves & Analog Studio", run: () => openPs5StudioCategory("curves") },
                  { label: "Open Paddles & Macros (M1-M6)", run: () => openPs5StudioCategory("macros") },
                  { label: "Open Audio Haptics & Kinetic Orb", run: () => openPs5StudioCategory("haptics") },
                  ...(activeSlot?.has_rgb
                    ? [{ label: "Open RGB Lighting (Dual LED Strips)", run: () => openPs5StudioCategory("rgb") }]
                    : []),
                  ...(activeSlot?.has_screen
                    ? [{ label: "Open Screen Studio (160x80 LCD)", run: () => openPs5StudioCategory("screen") }]
                    : []),
                  { label: "Open Controllers & Player Docks", run: () => onSelectSection("controllers") },
                  { label: "Open Community Workshop & Chat", run: () => onSelectSection("community") },
                  { label: "Open Hardware Diagnostics & Device", run: () => openPs5StudioCategory("hardware") },
                  { label: "Open Tools & Settings Hub", run: () => setToolsOverlayOpen(true) },
                  { label: "Open Quick Tray Popover", run: () => onPreviewTrayPopover?.() },
                  ...(section==="games"?[{ label: "Choose / Scan Controller", run: () => onOpenPickerForSlot(activeSlot?.slot_index ?? 1) }]:[]),
                  { label: "Rescan All Installed Games", run: () => onRescanGames() },
                  { label: "Replay Console Wake Intro", run: () => onReplayIntro?.() },
                  { label: "Switch to Apex Theme", run: () => onSelectTheme("v027") },
                  ...orderedGames.map((g) => ({
                    label: `Select Game: ${g.title} (${g.platform})`,
                    run: () => {
                      setSelectedGameId(g.id);
                      onSelectSection("games");
                    },
                  })),
                ]
                  .filter((cmd) => cmd.label.toLowerCase().includes(commandQuery.trim().toLowerCase()))
                  .slice(0, 10)
                  .map((cmd) => (
                    <button
                      key={cmd.label}
                      type="button"
                      onClick={() => {
                        playCue("enter");
                        setCommandOpen(false);
                        setCommandQuery("");
                        cmd.run();
                      }}
                      style={{
                        height: 38,
                        padding: "0 14px",
                        borderRadius: 10,
                        border: "none",
                        background: "rgba(255,255,255,0.05)",
                        color: "#EDF2F8",
                        textAlign: "left",
                        fontSize: 13,
                        cursor: "pointer",
                      }}
                    >
                      {cmd.label}
                    </button>
                  ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 100% Unique Console OS Settings & System Tools View */}
      <AnimatePresence>
        {toolsOverlayOpen && (
          <PS5SettingsView
            open={toolsOverlayOpen}
            activeSlot={activeSlot}
            studioConfig={studioConfig}
            muted={muted}
            autoUpdate={autoUpdate}
            introAtLaunch={introAtLaunch}
            offlineMode={offlineMode}
            language={language}
            updateInfo={updateInfo}
            checkingUpdates={checkingUpdates}
            discordEnabled={discordEnabled}
            discordTrackGames={discordTrackGames}
            discordClientId={discordClientId}
            discordStatus={discordStatus}
            trayPopoverMode={trayPopoverMode}
            guideDaemonConfig={guideDaemonConfig}
            onUpdateGuideDaemonConfig={onUpdateGuideDaemonConfig}
            onClose={() => setToolsOverlayOpen(false)}
            onSelectTheme={(t) => {
              setToolsOverlayOpen(false);
              onSelectTheme(t);
            }}
            onSelectLanguage={(lang) => onSelectLanguage?.(lang)}
            onToggleMuted={onToggleMuted}
            onToggleAutoUpdate={onToggleAutoUpdate}
            onToggleIntroAtLaunch={onToggleIntroAtLaunch}
            onToggleOfflineMode={onToggleOfflineMode}
            onToggleDiscord={onToggleDiscord}
            onToggleDiscordTrackGames={onToggleDiscordTrackGames}
            onChangeDiscordClientId={onChangeDiscordClientId}
            onToggleTrayPopoverMode={onToggleTrayPopoverMode}
            onPreviewTrayPopover={onPreviewTrayPopover}
            onCheckUpdatesNow={onCheckUpdatesNow}
            onOpenUpdateModal={() => {
              setToolsOverlayOpen(false);
              onOpenUpdateModal();
            }}
            onReplayIntro={() => {
              setToolsOverlayOpen(false);
              onReplayIntro?.();
            }}
            onTogglePcMode={handleTogglePcModeLive}
            onToggleHaptics={handleToggleHapticsLive}
            onToggleMouseMode={handleToggleMouseLive}
            onScanLiveControllers={onScanLiveControllers}
          />
        )}
      </AnimatePresence>

      {/* Unsaved-Changes Confirmation Modal on Studio Tab Switch */}
      <UnsavedChangesModal
        open={pendingNav !== null}
        tabLabel={pendingNav?.tabLabel ?? "Studio"}
        tabEditCount={pendingNav?.tabEditCount ?? 1}
        totalUnsavedCount={studioConfig.dirtyCount}
        onYes={() => {
          const action = pendingNav;
          setPendingNav(null);
          onApplyConfig();
          tabEntryConfigRef.current = { ...structuredClone(studioConfig), dirtyCount: 0 };
          action?.run();
        }}
        onNotNow={() => {
          const action = pendingNav;
          setPendingNav(null);
          tabEntryConfigRef.current = structuredClone(studioConfig);
          action?.run();
        }}
        onNo={() => {
          const action = pendingNav;
          setPendingNav(null);
          const reverted = structuredClone(tabEntryConfigRef.current);
          onUpdateConfig(() => reverted);
          action?.run();
        }}
        onCancel={() => setPendingNav(null)}
      />

      {/* Per-Game 10-Wallpaper Gallery & Custom Wallpaper Modal */}
      <GameWallpaperModal
        open={wallpaperModalOpen}
        game={featuredGame}
        onClose={() => setWallpaperModalOpen(false)}
        onToast={setActionToast}
      />

      {/* Game Tile Right-Click Context Menu */}
      <AnimatePresence>
        {gameContextMenu && (
          <>
            <div
              onClick={() => setGameContextMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setGameContextMenu(null);
              }}
              style={{ position: "fixed", inset: 0, zIndex: 205 }}
            />
            <motion.div
              data-testid="game-tile-context-menu"
              role="menu"
              initial={{ opacity: 0, scale: 0.94, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -2 }}
              transition={{ type: "spring", stiffness: 520, damping: 34 }}
              className="ps5-gloss-panel"
              style={{
                position: "fixed",
                left: gameContextMenu.x,
                top: gameContextMenu.y,
                width: 256,
                zIndex: 210,
                padding: "8px 6px",
                borderRadius: 18,
                background: "rgba(11, 16, 28, 0.94)",
                backdropFilter: "blur(28px) saturate(145%)",
                display: "flex",
                flexDirection: "column",
                gap: 2,
              }}
            >
              <div
                style={{
                  padding: "6px 12px 8px",
                  fontSize: 11,
                  fontWeight: 700,
                  color: "rgba(255,255,255,0.62)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  borderBottom: "1px solid rgba(255,255,255,0.08)",
                  marginBottom: 4,
                }}
              >
                {gameContextMenu.game.title}
              </div>
              <button
                type="button"
                role="menuitem"
                data-testid="game-ctx-play"
                onClick={() => {
                  const target = gameContextMenu.game;
                  setGameContextMenu(null);
                  void handlePlayGameById(target);
                }}
                style={{
                  height: 36,
                  padding: "0 12px",
                  borderRadius: 11,
                  border: "none",
                  background: "transparent",
                  color: "#FFFFFF",
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                {tr(language, "ctx_play")}
              </button>
              <button
                type="button"
                role="menuitem"
                data-testid="game-ctx-play-profile"
                onClick={() => {
                  const target = gameContextMenu.game;
                  playCue("nav");
                  setGameContextMenu(null);
                  setPlayWithProfileGame(target);
                }}
                style={{
                  height: 36,
                  padding: "0 12px",
                  borderRadius: 11,
                  border: "none",
                  background: "transparent",
                  color: "#E2EEFF",
                  fontSize: 13.5,
                  fontWeight: 500,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                {tr(language, "ctx_play_with_profile")}
              </button>
              <button
                type="button"
                role="menuitem"
                data-testid="game-ctx-wallpaper"
                onClick={() => {
                  const target = gameContextMenu.game;
                  playCue("button");
                  setGameContextMenu(null);
                  setSelectedGameId(target.id);
                  setWallpaperModalOpen(true);
                }}
                style={{
                  height: 36,
                  padding: "0 12px",
                  borderRadius: 11,
                  border: "none",
                  background: "transparent",
                  color: "#E2EEFF",
                  fontSize: 13.5,
                  fontWeight: 500,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                {tr(language, "ctx_change_wallpaper")}
              </button>
              <div style={{ height: 1, margin: "4px 10px", background: "rgba(255,255,255,0.1)" }} />
              <button
                type="button"
                role="menuitem"
                data-testid="game-ctx-remove"
                onClick={() => {
                  const target = gameContextMenu.game;
                  playCue("nav");
                  setGameContextMenu(null);
                  setRemoveConfirmGame(target);
                }}
                style={{
                  height: 36,
                  padding: "0 12px",
                  borderRadius: 11,
                  border: "none",
                  background: "transparent",
                  color: "#FDA4AF",
                  fontSize: 13.5,
                  fontWeight: 500,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                {tr(language, "ctx_remove_game")}
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Play with a Profile Modal */}
      <AnimatePresence>
        {playWithProfileGame && (
          <div
            data-testid="play-with-profile-modal"
            role="dialog"
            aria-modal="true"
            onClick={() => setPlayWithProfileGame(null)}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 215,
              backgroundColor: "rgba(3, 6, 15, 0.78)",
              backdropFilter: "blur(16px)",
              display: "grid",
              placeItems: "center",
              padding: 24,
            }}
          >
            <motion.div
              className="ps5-gloss-panel"
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "min(560px, 100%)",
                padding: "26px 28px",
                display: "flex",
                flexDirection: "column",
                gap: 16,
              }}
            >
              <div>
                <div style={{ fontSize: 12, color: "rgba(205, 222, 245, 0.7)" }}>
                  {activeSlot ? activeSlot.display_name : "Controller Profile"}
                </div>
                <h2 style={{ margin: "4px 0 0", fontFamily: "var(--font-display)", fontSize: 23, fontWeight: 500, color: "#FFFFFF" }}>
                  Play {playWithProfileGame.title} with a Profile
                </h2>
                <p style={{ margin: "6px 0 0", fontSize: 13.5, color: "rgba(214, 226, 244, 0.76)", lineHeight: 1.5 }}>
                  Choose a bank to use now, or link one to switch automatically when the game starts.
                </p>
              </div>

              {activeSlot&&!isGameSirModel(activeSlot.model_id)&&<label className="vg-bank">
                Switch automatically and restore on exit
                <select key={activeSlot.model_id+playWithProfileGame.id} defaultValue={gameBank(activeSlot.model_id,playWithProfileGame.title)}
                  onChange={e=>bindGame(activeSlot.model_id,playWithProfileGame.title,Number(e.target.value))}>
                  <option value={0}>Off</option>
                  {([1,2,3,4] as EdgeSlotIndex[]).map(i=><option key={i} value={i}>{i} · {studioConfig.edgeSlotNames[i]}</option>)}
                </select>
              </label>}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {([1, 2, 3, 4] as EdgeSlotIndex[]).map((bankIdx) => {
                  const isGs = Boolean(activeSlot && isGameSirModel(activeSlot.model_id));
                  const gsWs = isGs && activeSlot ? loadGameSirWorkspace(activeSlot.model_id) : null;
                  const gsBank = gsWs ? gsWs.banks[bankIdx as GameSirBankNumber] : null;
                  const title = gsBank
                    ? gsBank.name
                    : studioConfig.edgeSlotNames[bankIdx] || `Bank ${bankIdx}`;
                  const meta = gsBank
                    ? `${reportRateCodeToHz(gsBank.fun.report_rate)} Hz · RS DZ ${gsBank.right_stick.deadzone.start}%`
                    : `Onboard Bank ${bankIdx} · Alt+${bankIdx}`;
                  return (
                    <button
                      key={bankIdx}
                      type="button"
                      data-testid={`play-profile-bank-${bankIdx}`}
                      onClick={() => void handleLaunchWithBankProfile(playWithProfileGame, bankIdx)}
                      className="ps5-gloss-tile"
                      style={{
                        padding: "14px 16px",
                        textAlign: "left",
                        cursor: "pointer",
                        color: "#FFFFFF",
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                      }}
                    >
                      <span style={{ fontSize: 11, color: "rgba(195, 214, 240, 0.68)", fontWeight: 600 }}>
                        Bank {bankIdx}
                      </span>
                      <span style={{ fontSize: 15, fontWeight: 600 }}>{title}</span>
                      <span style={{ fontSize: 12, color: "rgba(205, 222, 245, 0.72)" }}>{meta}</span>
                    </button>
                  );
                })}
              </div>

              {(() => {
                const isGs = Boolean(activeSlot && isGameSirModel(activeSlot.model_id));
                const gsProfiles = isGs && activeSlot ? loadGameSirWorkspace(activeSlot.model_id).gameProfiles : [];
                const savedList = isGs
                  ? gsProfiles.map((p) => ({
                      id: p.id,
                      name: p.gameName,
                      meta: `${p.exeHint || "GameSir Profile"} · ${reportRateCodeToHz(p.bank.fun.report_rate)} Hz`,
                    }))
                  : studioConfig.setups.map((s) => ({
                      id: s.id,
                      name: s.name,
                      meta: `${s.gameTag || "Custom Setup"} · by ${s.author || "You"}`,
                    }));
                if (savedList.length === 0) return null;
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: "0.08em", color: "rgba(205, 222, 245, 0.64)", textTransform: "uppercase" }}>
                      Saved Custom Profiles
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 160, overflowY: "auto" }}>
                      {savedList.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => void handleLaunchWithSavedSetup(playWithProfileGame, item.id)}
                          className="ps5-gloss-tile"
                          style={{
                            padding: "10px 14px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            cursor: "pointer",
                            color: "#FFFFFF",
                          }}
                        >
                          <span style={{ fontSize: 13.5, fontWeight: 600 }}>{item.name}</span>
                          <span style={{ fontSize: 12, color: "rgba(205, 222, 245, 0.7)" }}>{item.meta}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  onClick={() => setPlayWithProfileGame(null)}
                  className="ps5-frosted-pill"
                  style={{ height: 40, padding: "0 20px", fontSize: 13.5 }}
                >
                  {tr(language, "cancel")}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Permanent Dashboard Removal Warning Modal */}
      <AnimatePresence>
        {removeConfirmGame && (
          <div
            data-testid="remove-game-confirm-modal"
            role="dialog"
            aria-modal="true"
            onClick={() => setRemoveConfirmGame(null)}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 215,
              backgroundColor: "rgba(3, 6, 15, 0.78)",
              backdropFilter: "blur(16px)",
              display: "grid",
              placeItems: "center",
              padding: 24,
            }}
          >
            <motion.div
              className="ps5-gloss-panel"
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "min(480px, 100%)",
                padding: "26px 28px",
                display: "flex",
                flexDirection: "column",
                gap: 14,
              }}
            >
              <h2 style={{ margin: 0, fontFamily: "var(--font-display)", fontSize: 22, fontWeight: 600, color: "#FFFFFF" }}>
                Remove {removeConfirmGame.title}?
              </h2>
              <p style={{ margin: 0, fontSize: 14, color: "rgba(220, 230, 246, 0.84)", lineHeight: 1.55 }}>
                Warning: Removing this game hides it permanently from your Dashboard so it will not reappear during automatic library scans. Your actual game files on disk are not deleted, and you can restore hidden games later in Settings.
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => setRemoveConfirmGame(null)}
                  className="ps5-frosted-pill"
                  style={{ height: 40, padding: "0 20px", fontSize: 13.5 }}
                >
                  {tr(language, "cancel")}
                </button>
                <button
                  type="button"
                  data-testid="confirm-remove-game-btn"
                  onClick={() => handleRemoveGameFromDashboard(removeConfirmGame)}
                  className="ps5-frosted-pill"
                  style={{
                    height: 40,
                    padding: "0 22px",
                    fontSize: 13.5,
                    color: "#FCA5A5",
                    background: "rgba(185, 28, 28, 0.28)",
                    borderColor: "rgba(248, 113, 113, 0.45)",
                  }}
                >
                  Remove Permanently
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function PS5ControllersView({
  slots,
  activeSlot,
  cardFlipped,
  onToggleCardFlip,
  onSelectSlot,
  onConfigureStudio,
  onSwitchController,
  onChangeFinish,
  onRemoveSlot,
  onScanHardware,
}: {
  slots: PlayerSlot[];
  activeSlot: PlayerSlot | null;
  cardFlipped: boolean;
  onToggleCardFlip: () => void;
  onSelectSlot: (slotIndex: number) => void;
  onConfigureStudio: () => void;
  onSwitchController: (slotIndex: number) => void;
  onChangeFinish: (slotIndex: number) => void;
  onRemoveSlot: (slotIndex: number) => void;
  onScanHardware: () => void;
}) {
  const activeIdx = activeSlot?.slot_index ?? 1;
  const transportText = formatSlotTransport(activeSlot);

  return (
    <div
      data-testid="ps5-controllers-view"
      className="fx-fwoosh-in"
      style={{
        flex: 1,
        minHeight: 0,
        padding: "10px 48px 14px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: 18,
      }}
    >
      {/* Upper Showcase Split: Left Hero Metadata & Actions | Right Frameless Floating Controller */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "grid",
          gridTemplateColumns: "1.05fr 0.95fr",
          alignItems: "center",
          gap: 32,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 620 }}>
          <div>
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: "0.14em",
                color: "#7DB6FF",
                textTransform: "uppercase",
              }}
            >
              PLAYER {activeIdx} ACCESSORY
            </div>
            <h1
              style={{
                marginTop: 6,
                fontFamily: "var(--font-display)",
                fontSize: 48,
                fontWeight: 700,
                letterSpacing: "-0.025em",
                color: "#FFFFFF",
                lineHeight: 1.04,
              }}
            >
              {activeSlot ? activeSlot.display_name : "Empty Player Dock"}
            </h1>
            <p
              style={{
                marginTop: 8,
                fontSize: 14.5,
                color: "rgba(215, 228, 248, 0.78)",
              }}
            >
              {activeSlot
                ? activeSlot.connected
                  ? `${transportText} · ${activeSlot.polling_hz} Hz${activeSlot.firmware ? ` · Firmware ${activeSlot.firmware}` : ""}${activeSlot.battery_label && activeSlot.battery_label !== "Not reported" ? ` · ${activeSlot.battery_label}` : activeSlot.battery_pct !== null ? ` · ${activeSlot.battery_pct}% Battery` : ""}`
                  : `Offline (assigned locally) · ${activeSlot.macro_slots.length} macro paddles · ${activeSlot.motor_count} motors`
                : "Assign an EasySMX or GameSir controller or run a live hardware scan."}
            </p>
          </div>

          {activeSlot && activeSlot.available_finishes.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.68)" }}>Finish:</span>
              {activeSlot.available_finishes.map((fin) => {
                const selected = activeSlot.finish_id === fin.id;
                return (
                  <button
                    key={fin.id}
                    type="button"
                    onClick={() => !selected && onChangeFinish(activeSlot.slot_index)}
                    style={{
                      height: 30,
                      padding: "0 13px",
                      borderRadius: 999,
                      border: selected
                        ? "1.5px solid #FFFFFF"
                        : "1px solid rgba(255,255,255,0.18)",
                      backgroundColor: selected
                        ? "rgba(255,255,255,0.14)"
                        : "rgba(12, 18, 32, 0.55)",
                      color: "#FFFFFF",
                      fontSize: 12,
                      fontWeight: selected ? 700 : 500,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                    }}
                  >
                    <span
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: "50%",
                        backgroundColor: fin.swatch_hex || "#CBD5E1",
                        border: "1px solid rgba(255,255,255,0.5)",
                      }}
                    />
                    {fin.label}
                  </button>
                );
              })}
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: 11, flexWrap: "wrap", marginTop: 4 }}>
            {activeSlot ? (
              <>
                <button
                  type="button"
                  data-testid="ps5-ctrl-configure-btn"
                  onClick={onConfigureStudio}
                  className="ps5-frosted-pill-primary"
                  style={{ height: 46, padding: "0 26px", fontSize: 14.5 }}
                >
                  Configure Studio
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchController(activeSlot.slot_index)}
                  className="ps5-frosted-pill"
                  style={{ height: 46, padding: "0 20px", fontSize: 14 }}
                >
                  Switch Controller
                </button>
                <button
                  type="button"
                  onClick={onToggleCardFlip}
                  className="ps5-frosted-pill"
                  style={{ height: 46, padding: "0 20px", fontSize: 14 }}
                >
                  {cardFlipped ? "Show Front" : "Show Rear"}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveSlot(activeSlot.slot_index)}
                  className="ps5-frosted-pill"
                  style={{
                    height: 46,
                    padding: "0 18px",
                    fontSize: 14,
                    color: "#FCA5A5",
                    borderColor: "rgba(248, 113, 113, 0.32)",
                  }}
                >
                  Remove
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onSwitchController(activeIdx)}
                  className="ps5-frosted-pill-primary"
                  style={{ height: 46, padding: "0 26px", fontSize: 14.5 }}
                >
                  Choose Controller
                </button>
                <button
                  type="button"
                  onClick={onScanHardware}
                  className="ps5-frosted-pill"
                  style={{ height: 46, padding: "0 20px", fontSize: 14 }}
                >
                  Scan Hardware
                </button>
              </>
            )}
          </div>
        </div>

        {/* Right Frameless Floating Hero Controller */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            position: "relative",
            minHeight: 300,
          }}
        >
          {activeSlot && <div aria-hidden style={{position:"absolute",inset:"5% 0",borderRadius:"50%",background:"radial-gradient(closest-side,"+activeSlot.accent_hex+"47,transparent)",pointerEvents:"none"}}/>}
          {activeSlot ? (
            <motion.img
              key={`${activeSlot.model_id}-${activeSlot.finish_id}-${cardFlipped}`}
              className="vg-controller"
              initial={{ opacity: 0, scale: 0.96, rotateY:cardFlipped?-50:50,transformPerspective:1100 }}
              animate={{ opacity: 1, scale: 1, rotateY:0, y: [0, -7, 0] }}
              transition={{
                opacity: { duration: 0.29 },
                rotateY:{duration:.51,ease:[.22,.74,.2,1]},
                scale: { type: "spring", stiffness: 230, damping: 26 },
                y: { repeat: Infinity, duration: 5.2, ease: "easeInOut" },
              }}
              src={cardFlipped ? activeSlot.rear_image_path : activeSlot.image_path}
              alt={activeSlot.display_name}
              onClick={onToggleCardFlip}
              style={{
                maxHeight: 336,
                maxWidth: "94%",
                objectFit: "contain",
                cursor: "pointer",
                filter: "drop-shadow(0 30px 48px rgba(0, 0, 0, 0.72))",
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => onSwitchController(activeIdx)}
              style={{
                width: 300,
                height: 200,
                borderRadius: 28,
                border: "1.5px dashed rgba(137, 194, 255, 0.35)",
                background: "rgba(12, 20, 38, 0.45)",
                color: "#93C5FD",
                fontSize: 15,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              + Assign Controller
            </button>
          )}
        </div>
      </div>

      {/* Bottom 4 Player Dock Cards matching Image 4 */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: 14,
          flexShrink: 0,
        }}
      >
        {[1, 2, 3, 4].map((num) => {
          const s = slots.find((item) => item.slot_index === num) ?? null;
          const isActive = activeIdx === num;
          return (
            <motion.button
              key={num}
              type="button"
              data-testid={`ps5-player-dock-${num}`}
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.99 }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
              onClick={() => {
                if (s) {
                  playCue("nav");
                  onSelectSlot(num);
                } else {
                  playCue("enter");
                  onSwitchController(num);
                }
              }}
              className={isActive ? "ps5-focus-halo" : undefined}
              style={{
                height: 102,
                padding: "14px 18px",
                borderRadius: 18,
                background: isActive
                  ? "rgba(22, 32, 54, 0.84)"
                  : "rgba(14, 20, 34, 0.64)",
                backdropFilter: "blur(18px)",
                border: isActive ? "none" : "1px solid rgba(255, 255, 255, 0.14)",
                color: "#FFFFFF",
                textAlign: "left",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,0.62)", fontWeight: 600 }}>
                  Player {num}
                </div>
                <div
                  style={{
                    marginTop: 3,
                    fontSize: 15.5,
                    fontWeight: 700,
                    color: "#FFFFFF",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {s ? s.display_name : "Empty Dock"}
                </div>
                <div style={{ marginTop: 4, fontSize: 11.5, color: s?.connected ? "#6EE7B7" : "#93B4E8" }}>
                  {s ? formatSlotTransport(s) : "Click to assign"}
                </div>
              </div>

              {s ? (
                <img
                  src={s.image_path}
                  alt={s.display_name}
                  style={{
                    width: 82,
                    height: 62,
                    objectFit: "contain",
                    flexShrink: 0,
                    filter: "drop-shadow(0 8px 14px rgba(0,0,0,0.55))",
                  }}
                />
              ) : (
                <div
                  style={{
                    width: 68,
                    height: 46,
                    borderRadius: 12,
                    border: "1px dashed rgba(137, 194, 255, 0.34)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#93C5FD",
                    fontSize: 18,
                    flexShrink: 0,
                  }}
                >
                  +
                </div>
              )}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}

const failedLogoUrls = new Set<string>();

const HeroGameTitleWordmark = memo(function HeroGameTitleWordmark({ game }: { game: GameEntry | null }) {
  const [, setLogoTick] = useState(0);
  const [logoLoadedSrc, setLogoLoadedSrc] = useState<string | null>(null);

  if (!game) {
    return (
      <h1
        style={{
          fontFamily: "var(--font-display)",
          fontSize: 52,
          fontWeight: 700,
          letterSpacing: "-0.028em",
          color: "#FFFFFF",
          lineHeight: 1.04,
          textShadow: "0 6px 28px rgba(0,0,0,0.75)",
        }}
      >
        Your Game Library
      </h1>
    );
  }

  const urls = getGameCoverUrls(game);
  // Prefer local Steam cached logo / predecoded 2x Steam logo first, skipping known failed URLs on frame 0.
  const logoCandidates = [urls.localLogoUrl, urls.logo2xUrl, urls.logoUrl].filter(
    (u, i, arr): u is string => Boolean(u) && arr.indexOf(u) === i && !failedLogoUrls.has(u as string)
  );
  const wordmarkSrc = logoCandidates[0] ?? null;
  const wordmarkReady = Boolean(
    wordmarkSrc &&
      (logoLoadedSrc === wordmarkSrc ||
        wordmarkSrc.startsWith("data:") ||
        isImagePredecoded(wordmarkSrc))
  );

  if (wordmarkSrc) {
    return (
      <div
        data-testid="horizon-hero-wordmark-wrap"
        data-contrast-boost="on"
        style={{
          position: "relative",
          display: "inline-flex",
          alignItems: "center",
          minHeight: 88,
          marginBottom: 10,
          padding: "4px 14px 4px 2px",
        }}
      >
        {wordmarkReady && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: "-6px -16px -6px -12px",
              borderRadius: 28,
              background:
                "radial-gradient(ellipse 68% 64% at 44% 52%, rgba(240, 246, 255, 0.18) 0%, rgba(220, 232, 248, 0.06) 48%, transparent 78%)",
              pointerEvents: "none",
            }}
          />
        )}
        <img
          key={wordmarkSrc}
          src={wordmarkSrc}
          alt={game.title}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth > 0 && e.currentTarget.naturalHeight > 0) {
              setLogoLoadedSrc(wordmarkSrc);
            } else {
              failedLogoUrls.add(wordmarkSrc);
              setLogoTick((n) => n + 1);
            }
          }}
          onError={() => {
            failedLogoUrls.add(wordmarkSrc);
            setLogoTick((n) => n + 1);
          }}
          style={{
            position: "relative",
            opacity: wordmarkReady ? 1 : 0,
            pointerEvents: "none",
            zIndex: 1,
            maxHeight: 92,
            maxWidth: 440,
            objectFit: "contain",
            transition: "opacity 140ms ease-out",
            filter: "drop-shadow(0 6px 16px rgba(0, 0, 0, 0.86))",
          }}
        />
      </div>
    );
  }

  return (
    <h1
      data-testid="horizon-hero-title-text"
      style={{
        fontFamily: "var(--font-display)",
        fontSize: "clamp(38px, 3.6vw, 56px)",
        fontWeight: 800,
        letterSpacing: "-0.03em",
        color: "#FFFFFF",
        lineHeight: 1.04,
        textShadow: "0 6px 28px rgba(0,0,0,0.82)",
        marginBottom: 6,
      }}
    >
      {game.title}
    </h1>
  );
});

export const PS5GamesHome = memo(function PS5GamesHome({
  games,
  featuredGame,
  studioConfig,
  toast,
  onSelectGame,
  onOpenSearch,
  onOpenStudio,
  onRescan,
  onPlayGame,
  newsroom,
  spotlightItem,
  topCommunityItems,
  updateInfo,
  language,
  onOpenCommunity,
  onOpenUpdateModal,
  currentlyPlayingTitle,
  offline = false,
  onRefreshNewsroom,
  onOpenWallpaperPicker,
  onOpenGameContextMenu,
}: {
  games: GameEntry[];
  featuredGame: GameEntry | null;
  studioConfig: StudioConfigState;
  toast: string | null;
  onSelectGame: (id: string) => void;
  onOpenSearch: () => void;
  onOpenStudio: (tab?: StudioTabId) => void;
  onRescan: () => void;
  onPlayGame: () => void;
  newsroom: NewsroomFeedResponse | null;
  spotlightItem: CommunityItem | null;
  topCommunityItems: CommunityItem[];
  updateInfo: UpdateCheckResult | null;
  language: string;
  onOpenCommunity: () => void;
  onOpenUpdateModal: () => void;
  currentlyPlayingTitle?: string | null;
  offline?: boolean;
  onRefreshNewsroom?: () => void;
  onOpenWallpaperPicker: () => void;
  onOpenGameContextMenu: (game: GameEntry, clientX: number, clientY: number) => void;
}) {
  const rail=useGameRail(featuredGame?.id);
  const focusIndex=games.findIndex(g=>g.id===featuredGame?.id);
  const start=Math.max(0,focusIndex-13);
  const shelfGames = games.slice(start,start+14);
  const activeBankName =
    studioConfig.edgeSlotNames[studioConfig.activeEdgeSlot] || "Default";
  const accentColor = featuredGame?.accent_hex || "#3B82F6";

  return (
    <div
      data-testid="ps5-games-home"
      className="fx-fwoosh-in"
      style={{
        flex: 1,
        minHeight: 0,
        padding: "10px 48px 18px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      {/* Top Large Console OS Game Dock (Pure GPU transform scale, ZERO layout reflows!) */}
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <div
          ref={rail}
          className="vg-game-rail"
          style={{
            position:"relative",
            display: "flex",
            alignItems: "center",
            gap: 22,
            overflowX: "auto",
            overflowY: "hidden",
            width: "100%",
            padding: "36px 32px 42px",
            margin: "-24px -22px -28px",
          }}
        >
          {shelfGames.map((g) => {
            const isSelected = featuredGame?.id === g.id;
            const playing = currentlyPlayingTitle?.toLowerCase() === g.title.toLowerCase();
            const status = playing ? "Playing" : null;
            const label = status && <span className="vg-game-status" data-playing={!!playing}>{status}</span>;
            return (
              <div
                key={g.id} className="vg-rail-cell"
                style={{ display: "flex", alignItems: "center", gap: 22, flexShrink: 0 }}
              >
                <button
                  type="button"
                  data-custom-context-menu="true"
                  aria-current={isSelected?"true":undefined}
                  onClick={() => onSelectGame(g.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onOpenGameContextMenu(g, e.clientX, e.clientY);
                  }}
                  aria-label={status ? g.title + ", " + status : g.title}
                  data-testid={`ps5-game-tile-${g.id}`}
                  className={`ps5-game-tile no-spring${isSelected ? " ps5-game-tile-selected ps5-focus-halo" : ""}`}
                  style={{
                    border: isSelected
                      ? "none"
                      : "1px solid rgba(255, 255, 255, 0.18)",
                    boxShadow: isSelected
                      ? `0 6px 14px rgba(0,0,0,.44), 0 0 12px ${accentColor}26`
                      : "0 5px 12px rgba(0, 0, 0, 0.36)",
                  }}
                >
                  <GameCoverArt
                    game={g}
                    variant="portrait"
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                </button>

                {!isSelected && label}
                {isSelected && (
                  <div className="vg-game-caption" style={{ paddingRight: 10, maxWidth: 260 }}>
                    {label}
                    <div
                      style={{
                        fontFamily: "var(--font-display)",
                        fontSize: 22,
                        fontWeight: 700,
                        color: "#FFFFFF",
                        lineHeight: 1.15,
                        textShadow: "0 3px 16px rgba(0,0,0,0.65)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {g.title}
                    </div>
                    <div
                      style={{
                        marginTop: 5,
                        fontSize: 13.5,
                        color: "rgba(255,255,255,0.78)",
                        textShadow: "0 2px 10px rgba(0,0,0,0.6)",
                      }}
                    >
                      {g.platform} · {g.genre || "PC Title"}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <div className="vg-rail-cell" style={{flexShrink:0}}><button
            type="button"
            data-testid="ps5-library-tile"
            onClick={onOpenSearch}
            className="ps5-game-tile no-spring"
            style={{
              width: 124,
              height: 124,
              borderRadius: 20,
              border: "1px solid rgba(255,255,255,0.18)",
              backgroundColor: "rgba(12, 18, 30, 0.78)",
              boxShadow: "0 5px 12px rgba(0, 0, 0, 0.34)",
              color: "#FFFFFF",
              cursor: "pointer",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              flexShrink: 0,
            }}
          >
            <LibraryGridGlyph />
            <span style={{ fontSize: 12.5, fontWeight: 600, color: "rgba(255,255,255,0.9)" }}>
              Library
            </span>
          </button></div>
        </div>
      </div>

      <div style={{ minHeight: 120 }}>
          <HorizonNewsHub offline={offline}
            newsroom={newsroom}
            spotlightItem={spotlightItem}
            topCommunityItems={topCommunityItems}
            updateInfo={updateInfo}
            language={language}
            onOpenCommunity={onOpenCommunity}
            onOpenUpdateModal={onOpenUpdateModal}
            onRefreshNewsroom={onRefreshNewsroom}
          />
      </div>

      {/* Active game */}
      <div className="vg-hero-row"
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "flex-start",
          gap: 32,
          paddingRight: 520,
        }}
      >
        {/* Left Game Title / High-Res Wordmark + Clean Actions */}
        <div style={{ maxWidth: 660 }}>
          <div key={featuredGame?.id} className="vg-game-wordmark"><HeroGameTitleWordmark game={featuredGame} /></div>

          <div
            style={{
              marginTop: 6,
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            {currentlyPlayingTitle &&
              featuredGame &&
              featuredGame.title.toLowerCase() === currentlyPlayingTitle.toLowerCase() && (
                <span
                  data-testid="hero-currently-playing-badge"
                  style={{
                    padding: "3px 9px",
                    borderRadius: 6,
                    background: "rgba(15, 23, 42, 0.72)",
                    backdropFilter: "blur(10px)",
                    border: "1px solid rgba(255, 255, 255, 0.20)",
                    color: "#F8FAFC",
                    fontSize: 11.5,
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: "50%",
                      backgroundColor: "#38BDF8",
                    }}
                  />
                  Playing Now
                </span>
              )}
            <p
              style={{
                margin: 0,
                fontSize: 15,
                color: "rgba(255,255,255,0.84)",
                textShadow: "0 2px 12px rgba(0,0,0,0.7)",
              }}
            >
              {featuredGame
                ? `${featuredGame.platform} · ${featuredGame.genre || "PC Title"} · Setup: ${activeBankName}`
                : linux
                  ? "Scan Steam, Heroic, Lutris, desktop games, or add a game folder to begin."
                  : "Scan Steam, Epic, Riot, HoYoPlay, Roblox, or add a game folder to begin."}
            </p>
          </div>

          <div className="vg-launch">
            {featuredGame ? (
              <button
                type="button"
                data-testid="ps5-play-btn"
                onClick={onPlayGame}
                className="vg-launch-main"
                style={{ height: 48, padding: "0 34px", fontSize: 16 }}
              >
                &#9654;&nbsp; {tr(language, "play")}
              </button>
            ) : (
              <button
                type="button"
                onClick={onRescan}
                className="vg-launch-main"
                style={{ height: 48, padding: "0 28px", fontSize: 15.5 }}
              >
                {tr(language, "rescanGames")}
              </button>
            )}

            <button
              type="button"
              data-testid="ps5-configure-btn"
              onClick={() => onOpenStudio("buttons")}
              className="vg-launch-label"
              style={{ height: 48, padding: "0 24px", fontSize: 15 }}
            >
              {tr(language, "openStudio")}
            </button>
            <button type="button" data-testid="learn-home" className="vg-launch-label" style={{height:48,padding:"0 14px"}} onClick={()=>window.dispatchEvent(new Event("vg-learn"))}>Play &amp; Learn</button>

            <button
              type="button"
              onClick={onRescan}
              title="Rescan installed games"
              className="vg-launch-tool"
              style={{ width: 48, height: 48 }}
            >
              <RefreshGlyph />
            </button>

            <button
              type="button"
              onClick={onOpenSearch}
              title="Add a custom game or folder"
              className="vg-launch-tool"
              style={{ width: 48, height: 48, fontSize: 20, fontWeight: 700 }}
            >
              +
            </button>

            {featuredGame && (
              <button
                type="button"
                data-testid="horizon-wallpaper-btn"
                onClick={onOpenWallpaperPicker}
                title="Change game background wallpaper"
                className="vg-launch-label"
                style={{ height: 48, padding: "0 18px", fontSize: 13 }}
              >
                Wallpaper
              </button>
            )}
          </div>

          {toast && (
            <div style={{ marginTop: 10, fontSize: 13, color: "#9BD0FF", fontWeight: 500 }}>
              {toast}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

function ControlCenterGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
      <line x1="4" y1="7" x2="20" y2="7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="9" cy="7" r="2.2" fill="currentColor" />
      <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="15" cy="12" r="2.2" fill="currentColor" />
      <line x1="4" y1="17" x2="20" y2="17" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="11" cy="17" r="2.2" fill="currentColor" />
    </svg>
  );
}

function SearchGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
      <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="2" />
      <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function SettingsGearGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PadIconGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
      <path
        d="M6.5 9h11a4 4 0 0 1 3.9 4.8l-.8 3.6a2.3 2.3 0 0 1-3.8 1.2l-2.2-1.9h-5.2l-2.2 1.9a2.3 2.3 0 0 1-3.8-1.2l-.8-3.6A4 4 0 0 1 6.5 9Z"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path d="M8.5 11.5v3M7 13h3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="16.2" cy="12.2" r="0.9" fill="currentColor" />
      <circle cx="17.8" cy="13.8" r="0.9" fill="currentColor" />
    </svg>
  );
}

function LibraryGridGlyph() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <rect x="4" y="4" width="6.8" height="6.8" rx="1.8" stroke="currentColor" strokeWidth="1.8" />
      <rect x="13.2" y="4" width="6.8" height="6.8" rx="1.8" stroke="currentColor" strokeWidth="1.8" />
      <rect x="4" y="13.2" width="6.8" height="6.8" rx="1.8" stroke="currentColor" strokeWidth="1.8" />
      <rect x="13.2" y="13.2" width="6.8" height="6.8" rx="1.8" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function RefreshGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
      <path d="M19 12a7 7 0 1 1-2.1-5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M19 4.5v3.8h-3.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
