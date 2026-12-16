import {uiText} from "../../uiText";
import {LiveSurface} from "../../components/LiveController";
import {getGameSirModelSpec} from "../../lib/gamesirModels";
import {ChevronRight as Next, RotateCw as Flip, ArrowLeft as Back, ArrowUpRight as Open, Check as Tick} from "lucide-react";
import {Track, Pick, Turn, Strip, LinkRow, Scene, Still} from "./StudioControls";
import {hasDockViews} from "../../lib/eightbitdoModels";
import {linux} from "../../lib/platform";
import { InputLab } from "../../components/InputLab";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import {bindGame,gameBank} from "../../hooks/useGameProfiles";
import { backend, isGameSirModel, type GameEntry, type PlayerSlot } from "../../bridge";
import { playCue } from "../../audio";
import { AnalogStudioModal, evaluateSplineJS } from "../../components/AnalogStudioModal";
import { formatSlotTransport } from "../../components/HardwareRender";
import { EightBitDoStudio } from "./EightBitDoStudio";
import { HorizonMiniGuide } from "../../components/HorizonMiniGuide";
import { PhysicalControllerOverlay } from "../../components/PhysicalControllerOverlay";
import { useLiveGamepad } from "../../hooks/useLiveGamepad";
import { useFocusModeLock } from "../../lib/focusMode";
import {
  CURVE_PRESETS,
  switchEdgeBank,
  type CurveChannelId,
  type CurvePresetId,
  createDefaultStudioConfig,
  type MacroSlotId,
  type StudioConfigState,
  type TriggerStopStage,
} from "../studio/studioConfig";
import type { PS5StudioCategory } from "./PS5StudioWorkspace";

interface SharedProps {
  slot: PlayerSlot;
  config: StudioConfigState;
  onChange: (updater: (prev: StudioConfigState) => StudioConfigState) => void;
  onApplyConfig?: () => void;
}

const REMAP_TARGETS = [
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
  "D-pad Up",
  "D-pad Down",
  "D-pad Left",
  "D-pad Right",
  "Disabled",
];

const FRONT_BUTTON_LIST = [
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
  "D-pad Up",
  "D-pad Down",
  "D-pad Left",
  "D-pad Right",
];

const PADDLE_SET = new Set<string>([
  "M1",
  "M2",
  "M3",
  "M4",
  "M5",
  "M6",
  "L4",
  "R4",
  "L5",
  "R5",
  "C1",
  "C2",
  "C3",
  "C4",
  "T1",
  "T2",
  "T3",
]);

export function PS5QuickProfilesView({
  games=[],
  slot,
  featuredGame,
  config,
  onChange,
  onJumpCategory,
}: SharedProps & {
  games?: GameEntry[];
  featuredGame: GameEntry | null;
  onJumpCategory: (cat: PS5StudioCategory) => void;
}) {
  const isGs = isGameSirModel(slot.model_id);
  const [inspectSide, setInspectSide] = useState<"front" | "rear">("front");
  const eight = slot.model_id.startsWith("eightbitdo_");

  const activeSlotIdx = config.activeEdgeSlot;
  const activeName = config.edgeSlotNames[activeSlotIdx];
  const remapCount = Object.entries(config.remaps).filter(([k, v]) => v !== k).length;
  const turboCount = Object.values(config.turboHz).filter((hz) => hz > 0).length;
  const totalMacroSteps = Object.values(config.macros).reduce((a, m) => a + m.length, 0);

  const overviewTiles: { cat: PS5StudioCategory; title: string; val: string; show: boolean }[] = [
    { cat: "buttons", title: "Button Assignments", val: `${remapCount} remapped · ${turboCount} turbo`, show: true },
    { cat: "curves", title: "Stick Curves", val: `L ${config.curves.l_stick.innerDeadzone}% · R ${config.curves.r_stick.innerDeadzone}% · ${config.gate}`, show: true },
    { cat: "triggers", title: "Trigger Stops", val: `LT ${config.triggerStopLevel.lt} · RT ${config.triggerStopLevel.rt}`, show: true },
    { cat: "macros", title: slot.macro_slots.length > 0 ? "Paddles & Macros" : "Software Macros", val: slot.macro_slots.length > 0 ? `${slot.macro_slots.length} paddles · ${totalMacroSteps} steps` : `PC Mode · ${totalMacroSteps} steps`, show: !eight && slot.model_id!=="x01" },
    { cat: "haptics", title: "Vibration & Haptics", val: `${slot.motor_count} motors · ${config.vibration.masterIntensity}% · ${config.vibration.mode}`, show: true },
    { cat: "rgb", title: "RGB Lighting", val: `${config.rgb.mode} · ${config.rgb.brightness}% · ${config.rgb.colorHex}`, show: slot.has_rgb },
    { cat: "screen", title: "Front Screen", val: `160x80 LCD · ${config.screen.template.replace(/_/g, " ")}`, show: slot.has_screen },
    { cat: "pcmode", title: "Virtual PC Mode", val: config.pcMode.enabled ? `Live · ${config.pcMode.pollingHz} Hz` : linux ? "Standby · uinput" : "Standby · ViGEmBus", show: true },
  ];

const setField=<K extends keyof StudioConfigState,>(key:K,value:StudioConfigState[K])=>onChange(prev=>({...prev,[key]:value,dirtyCount:prev.dirtyCount+1}))

 const [full,expand]=useState(false);
 const openDeep=()=>expand(true);
 const defaults=useMemo(createDefaultStudioConfig,[]);
 const titles=useMemo(()=>Array.from(new Set([featuredGame?.title,...games.map(g=>g.title)].filter((t):t is string=>!!t))),[games,featuredGame]);
 const [picked,pick]=useState("");
 const game=titles.includes(picked)?picked:titles[0];
 const [,refresh]=useState(0);
 const linked=game&&!isGs?gameBank(slot.model_id,game):0;
 const curve=(c:StudioConfigState["curves"]["l_stick"])=>c.preset+" · "+c.innerDeadzone+"% deadzone";
 const light=(r:StudioConfigState["rgb"])=>(r.mode==="Off"?"Off":r.effect==="none"?r.mode:r.effect.replaceAll("_"," "))+" · "+r.brightness+"% · "+r.colorHex;
 const summary=overviewTiles.filter(t=>t.show).map(t=>{
   const c=config,d=defaults;
   const pair=(key:"l_stick"|"r_stick"|"lt"|"rt")=>{
     const old=curve(d.curves[key]),now=curve(c.curves[key]);
     return old===now?now:old+" → "+now;
   };
   const diff=(a:unknown,b:unknown)=>JSON.stringify(a)!==JSON.stringify(b);
   switch(t.cat){
    case "curves":return {...t,val:"Left  "+pair("l_stick")+" · Right  "+pair("r_stick")+" · "+c.gate,changed:diff([c.curves.l_stick,c.curves.r_stick,c.gate,c.shape,c.invertY,c.swapSticks],[d.curves.l_stick,d.curves.r_stick,d.gate,d.shape,d.invertY,d.swapSticks])};
    case "rgb":return {...t,val:light(c.rgb)+(light(c.rgb)!==light(d.rgb)?"  (default "+light(d.rgb)+")":""),changed:diff(c.rgb,d.rgb)};
    case "triggers":return {...t,val:t.val+" · "+pair("lt")+" / "+pair("rt"),changed:diff([c.triggerStopLevel,c.curves.lt,c.curves.rt,c.rapidTriggerMm],[d.triggerStopLevel,d.curves.lt,d.curves.rt,d.rapidTriggerMm])};
    case "buttons":return {...t,changed:!!(remapCount||turboCount)};
    case "haptics":return {...t,changed:diff(c.vibration,d.vibration)};
    case "screen":return {...t,changed:diff(c.screen,d.screen)};
    case "macros":return {...t,changed:!!totalMacroSteps};
    default:return {...t,changed:diff(c.pcMode,d.pcMode)};
   }
 }).sort((a,b)=>Number(b.changed)-Number(a.changed));
 if(full)return <div className="vDeep">
  <button className="vBack" onClick={()=>expand(false)}><Back/>Profiles</button>
  <section className="vgProfileEditor" data-testid="ps5-overview-workbench">
   <div>
    <small>{slot.display_name} · {formatSlotTransport(slot)}</small>
    <h2>Profile {activeSlotIdx}</h2>
    <label>Profile name<input id="hz-bank-rename-input" maxLength={32} value={activeName} onChange={e=>setField("edgeSlotNames",{...config.edgeSlotNames,[activeSlotIdx]:e.target.value})}/></label>
    {isGs?<button onClick={()=>onJumpCategory("game_profiles")}>Manage GameSir game profiles <Next/></button>:game?<><label>Game<select value={game} onChange={e=>pick(e.target.value)}>{titles.map(t=><option key={t}>{t}</option>)}</select></label>
    <p>{linked?"Uses "+config.edgeSlotNames[linked]+" while running. Restores your previous settings on exit.":"No automatic profile for this game."}</p>
    <button onClick={()=>{bindGame(slot.model_id,game,linked===activeSlotIdx?0:activeSlotIdx);refresh(n=>n+1)}}>{linked===activeSlotIdx?"Unlink game":"Use this profile for "+game}</button></>:<p>Add a game in Games to link it here.</p>}
    {!isGs&&<p>Linked games · {titles.filter(t=>gameBank(slot.model_id,t)===activeSlotIdx).join(", ")||"None"}</p>}
   </div>
   <div><h2>Compared with defaults</h2>
    {summary.map(t=><button key={t.cat} onClick={()=>onJumpCategory(t.cat)}><span>{t.title}<small>{t.val}</small></span><small>{t.changed?"Changed":"Default"}</small><Next size={16}/></button>)}
   </div>
  </section>
  {eight&&<EightBitDoStudio key={slot.model_id} model={slot.model_id} onOpen={()=>onJumpCategory("pcmode")}/>}
 </div>;
return <><Scene tools={<> <label className="vRow wide">Profile name<input key={activeSlotIdx} aria-label="Profile name" maxLength={32} value={activeName} onChange={e=>setField('edgeSlotNames',{...config.edgeSlotNames,[activeSlotIdx]:e.target.value})}/></label>
<div className="vRow">Left deadzone<span>{config.curves.l_stick.innerDeadzone}%</span></div><div className="vRow">Right deadzone<span>{config.curves.r_stick.innerDeadzone}%</span></div>
<div className="vRow">Trigger stops<span>{uiText(config.triggerStopLevel.lt)} / {uiText(config.triggerStopLevel.rt)}</span></div><div className="vRow">Vibration<span>{config.vibration.masterIntensity}%</span></div> </>} tid="ps5-overview-workbench" title="Profiles" info={slot.display_name} more={openDeep} extra="Profile management" stage={<Still slot={slot} rear={inspectSide==='rear'}/>} caption={<><button onClick={()=>setInspectSide(s=>s==='front'?'rear':'front')}><Flip/>{inspectSide==='rear'?'Front view':hasDockViews(slot.model_id)?'Top view':'Rear view'}</button><span>{remapCount} remaps　 /　 {totalMacroSteps} macro steps</span></>}>
{([1,2,3,4] as const).map(n=><button key={n} className="vRow vProfile" aria-pressed={activeSlotIdx===n} onClick={()=>onChange(c=>switchEdgeBank(c,n))}><span>0{n}　 {config.edgeSlotNames[n]}</span>{activeSlotIdx===n?<Tick/>:<Next/>}</button>)}
{eight&&<p className="vNote">{slot.native_supported?'Select Onboard to edit banks, stick and trigger tuning, and motor strength.':'Use PC Mode for software remapping on this model.'}</p>}
</Scene></>;
}

/**
 * Spatial 2-Zone Button Assignments (100% V0.027 parity, zero 3-column Voltgeist copy-paste):
 * - Left: Large interactive PhysicalControllerOverlay + Quick Swaps + Rear Paddles + Compact 16-button selector
 * - Right: YOU PRESS -> GAME GETS patch banner + Output Binding Grid + Hairline Turbo & Stick Switch rows
 */
export function PS5ButtonsView({
  slot,
  config,
  onChange,
  onOpenMacroSlot,
}: SharedProps & {
  onOpenMacroSlot: (macroSlot: MacroSlotId) => void;
}) {
  const [selectedKey, setSelectedKey] = useState<string>("A");
  const [side, setSide] = useState<"front" | "rear">("front");
  const [tryMode, setTryMode] = useState(false);
  const [listenMode, setListenMode] = useState(false);
  const input = useLiveGamepad(slot.slot_index, listenMode || tryMode, 24);
  const livePressed = useMemo(() => Array.from(new Set([
    ...input.pressedButtons,
    ...(input.lt > 0.5 ? ["LT"] : []),
    ...(input.rt > 0.5 ? ["RT"] : []),
  ])), [input]);


  useFocusModeLock(
    listenMode || tryMode,
    listenMode ? "Listening for Button Remap" : "Testing Controller Buttons"
  );

  const backButtons = useMemo(() => {
    const paddles = slot.macro_slots.length > 0 ? slot.macro_slots : [];
    return [...paddles, "LT", "RT"];
  }, [slot.macro_slots]);

  useEffect(() => {
    if (listenMode && livePressed.length) {
      assignRemap(selectedKey, livePressed[0]);
      setListenMode(false);
    }
  }, [listenMode, selectedKey, livePressed]);

  const currentTarget = config.remaps[selectedKey] ?? selectedKey;
  const isRemapped = currentTarget !== selectedKey;
  const currentTurbo = config.turboHz[selectedKey] ?? 0;

  const remappedList = useMemo(
    () => Object.entries(config.remaps).filter(([k, v]) => !PADDLE_SET.has(k) && v !== k),
    [config.remaps]
  );

  const modifiedSet = useMemo(() => {
    const set = new Set<string>();
    for (const [k] of remappedList) set.add(k);
    for (const p of livePressed) set.add(p);
    return set;
  }, [remappedList, livePressed]);

  function assignRemap(source: string, target: string) {
    playCue("button");
    onChange((prev) => ({
      ...prev,
      remaps: { ...prev.remaps, [source]: target },
      dirtyCount: prev.dirtyCount + 1,
    }));
  }

  function setTurbo(hz: number) {
    playCue("button");
    onChange((prev) => {
      const next = { ...prev.turboHz };
      if (hz <= 0) delete next[selectedKey];
      else next[selectedKey] = hz;
      return { ...prev, turboHz: next, dirtyCount: prev.dirtyCount + 1 };
    });
  }

  function applyQuickPreset(kind: "nintendo" | "tactical" | "bumper_jumper" | "reset") {
    playCue("enter");
    onChange((prev) => {
      if (kind === "reset") {
        const defaults: Record<string, string> = {};
        for (const k of FRONT_BUTTON_LIST) defaults[k] = k;
        return { ...prev, remaps: defaults, turboHz: {}, dirtyCount: prev.dirtyCount + 1 };
      }
      if (kind === "nintendo") {
        return {
          ...prev,
          remaps: { ...prev.remaps, A: "B", B: "A", X: "Y", Y: "X" },
          dirtyCount: prev.dirtyCount + 1,
        };
      }
      if (kind === "tactical") {
        return {
          ...prev,
          remaps: { ...prev.remaps, B: "R3", R3: "B" },
          dirtyCount: prev.dirtyCount + 1,
        };
      }
      return {
        ...prev,
        remaps: { ...prev.remaps, A: "LB", LB: "A" },
        dirtyCount: prev.dirtyCount + 1,
      };
    });
  }

const rear=side==='rear'
const setField=<K extends keyof StudioConfigState,>(key:K,value:StudioConfigState[K])=>onChange(prev=>({...prev,[key]:value,dirtyCount:prev.dirtyCount+1}))
const selectInput=(k:string)=>{setListenMode(false);setTryMode(false);if(slot.macro_slots.includes(k)){onOpenMacroSlot(k as MacroSlotId);return}setSelectedKey(k)}
return <div className="mapping" data-testid="buttons-workbench">
<section>
<div className="seqLine"><h1>Buttons</h1><button onClick={()=>applyQuickPreset('reset')}>Reset all</button></div>
<div className="seqLine"><strong>1　Select input</strong><button onClick={()=>{setTryMode(false);setListenMode(!listenMode)}}>{listenMode?'Listening…':'Listen for input'}</button></div>
<div className="keys">{FRONT_BUTTON_LIST.map(k=><button key={k} aria-pressed={k===selectedKey} onClick={()=>selectInput(k)}>{uiText(k)}</button>)}</div>
<div className="seqLine"><strong>2　Assign output</strong><span>{selectedKey}　→　<b data-testid="buttons-current-target">{currentTarget}</b></span></div>
<div className="keys">{REMAP_TARGETS.map(k=><button key={k} aria-pressed={k===currentTarget} onClick={()=>assignRemap(selectedKey,k)}>{uiText(k)}</button>)}</div>
<Track name={uiText("Turbo for")+" "+uiText(selectedKey)} value={currentTurbo} max={25} step={5} suffix={currentTurbo?currentTurbo+' Hz':uiText('Off')} set={setTurbo}/>
{isRemapped&&<LinkRow title="Restore default" value={selectedKey} run={()=>assignRemap(selectedKey,selectedKey)}/>}
</section><section>
<div className="seqLine"><span>{tryMode?livePressed.join(' + ')||'Waiting for input':remappedList.length?remappedList.length+' remapped':'Default mapping'}</span><button onClick={()=>setSide(rear?'front':'rear')}><Flip/>{rear?'Front view':hasDockViews(slot.model_id)?'Top view':'Rear view'}</button></div>
<div className={'vOverlay '+(slot.model_id==='x01'?'vSquare':'')} key={side}><LiveSurface model={slot.model_id} finish={slot.finish_id} rear={rear} highlight={livePressed[0]||selectedKey} select={k=>selectInput(({L4:"M1",R4:"M2",L5:"M3",R5:"M4"} as Record<string,string>)[k]||k)}><PhysicalControllerOverlay modelId={slot.model_id} imageSrc={rear?slot.rear_image_path:slot.image_path} view={side} mode={rear&&slot.macro_slots.length?'macros':'buttons'} allowedKeys={rear?backButtons:undefined} selectedKey={selectedKey} modifiedKeys={modifiedSet} onSelectKey={selectInput} maxHeight={880}/></LiveSurface></div>
{rear&&slot.macro_slots.length>0&&<Strip items={slot.macro_slots} choose={selectInput}/>}
<div className="seqLine"><strong>Presets</strong><button data-testid="buttons-try-toggle" aria-pressed={tryMode} onClick={()=>{setListenMode(false);setTryMode(!tryMode)}}>{tryMode?'Stop testing':'Test input'}</button></div>
<div className="presets">{([['nintendo','Swap A / B and X / Y'],['tactical','Tactical','B ⇄ R3'],['bumper_jumper','Bumper jumper','A ⇄ LB']] as const).map(([k,title,v])=><button key={k} onClick={()=>applyQuickPreset(k)}>{uiText(title)}{v&&<small>{v}</small>}</button>)}</div>
<Turn title="Swap left and right sticks" on={config.swapSticks} toggle={()=>setField('swapSticks',!config.swapSticks)}/>
<Turn title="Invert right stick Y" on={config.invertY} toggle={()=>setField('invertY',!config.invertY)}/>
<details className="vHelp"><summary>Button guide</summary><HorizonMiniGuide topic="buttons" compact/></details></section></div>
;
}

const CURVE_QUICK_PROFILES: {
  id: string;
  name: string;
  desc: string;
  preset: CurvePresetId;
  dz: number;
  outer: number;
  antiDz: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
}[] = [
  {
    id: "fps",
    name: "Competitive FPS",
    desc: "Fast micro-aim snap · 3% DZ",
    preset: "quick",
    dz: 3,
    outer: 98,
    antiDz: 4,
    p1x: 24,
    p1y: 44,
    p2x: 62,
    p2y: 84,
  },
  {
    id: "rl",
    name: "Rocket League",
    desc: "Crisp aerial precision · 5% DZ",
    preset: "smooth",
    dz: 5,
    outer: 96,
    antiDz: 2,
    p1x: 28,
    p1y: 22,
    p2x: 72,
    p2y: 84,
  },
  {
    id: "racing",
    name: "Sim Racing",
    desc: "Fine center steering · 2% DZ",
    preset: "slow",
    dz: 2,
    outer: 100,
    antiDz: 0,
    p1x: 42,
    p1y: 20,
    p2x: 78,
    p2y: 66,
  },
  {
    id: "raw",
    name: "Raw 1:1 Linear",
    desc: "Zero curve distortion · 0% DZ",
    preset: "default",
    dz: 0,
    outer: 100,
    antiDz: 0,
    p1x: 33,
    p1y: 33,
    p2x: 67,
    p2y: 67,
  },
];

/**
 * Spatial Stick Sensitivity & Deadzone Editor:
 * Open header with channel switcher, crisp coordinate graph + 5 shapes + 4 game curves + dual vector scope,
 * paired with borderless hairline parameter rows and authentic pill switches. Zero empty voids.
 */
import type {GameSirModuleProps} from "./GameSirModules";
export function PS5CurvesView({
  gs,
  slot,
  featuredGame,
  config,
  onChange,
  onApplyConfig,
}: SharedProps & { featuredGame: GameEntry | null;gs?:GameSirModuleProps }) {
  const [channel, setChannel] = useState<CurveChannelId>(() => {
    const lDefault =
      config.curves.l_stick.preset === "default" && config.curves.l_stick.innerDeadzone === 0;
    const rCustomized =
      config.curves.r_stick.preset !== "default" || config.curves.r_stick.innerDeadzone > 0;
    return lDefault && rCustomized ? "r_stick" : "l_stick";
  });
  const [dragging, setDragging] = useState<1 | 2 | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const liveGamepad = useLiveGamepad(slot.slot_index, true, 40);
  const liveStick = {
    lx: liveGamepad.lx,
    ly: -liveGamepad.ly,
    rx: liveGamepad.rx,
    ry: -liveGamepad.ry,
    lt: liveGamepad.lt,
    rt: liveGamepad.rt,
  };
  const svgRef = useRef<SVGSVGElement | null>(null);

  const cur = config.curves[channel];
  const isStick = channel === "l_stick" || channel === "r_stick";

  function patchChannel(patch: Partial<StudioConfigState["curves"][CurveChannelId]>) {
    onChange((prev) => {
      const nextCurves = { ...prev.curves, [channel]: { ...prev.curves[channel], ...patch } };
      if (prev.linkSticks && isStick) {
        const other: CurveChannelId = channel === "l_stick" ? "r_stick" : "l_stick";
        nextCurves[other] = { ...nextCurves[other], ...patch };
      }
      return { ...prev, curves: nextCurves, dirtyCount: prev.dirtyCount + 1 };
    });
  }

  function onSvgPointerMove(e: PointerEvent<SVGSVGElement>) {
    if (!dragging || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 340;
    const py = ((e.clientY - rect.top) / rect.height) * 200;
    const xPct = Math.round(Math.max(8, Math.min(92, ((px - 26) / 288) * 100)));
    const yPct = Math.round(Math.max(4, Math.min(98, ((178 - py) / 158) * 100)));
    if (dragging === 1) patchChannel({ p1x: Math.min(xPct, cur.p2x - 8), p1y: yPct, splineNodes: [] });
    else patchChannel({ p2x: Math.max(xPct, cur.p1x + 8), p2y: yPct, splineNodes: [] });
  }

  const activeCurveNodes01 =
    cur.splineNodes && cur.splineNodes.length > 4
      ? cur.splineNodes.map((pt) => ({
          x: pt.x > 1 ? pt.x / 100 : pt.x,
          y: pt.y > 1 ? pt.y / 100 : pt.y,
        }))
      : [
          { x: 0, y: 0 },
          { x: cur.p1x / 100, y: cur.p1y / 100 },
          { x: cur.p2x / 100, y: cur.p2y / 100 },
          { x: 1, y: 1 },
        ];

  const curvePts = Array.from({ length: 48 }, (_, i) => {
    const u = i / 47;
    const y01 = evaluateSplineJS(activeCurveNodes01, u);
    return `${(26 + u * 288).toFixed(1)},${(178 - y01 * 158).toFixed(1)}`;
  }).join(" ");

  const liveInputMag =
    channel === "l_stick"
      ? Math.min(100, Math.round(Math.hypot(liveStick.lx, liveStick.ly) * 100))
      : channel === "r_stick"
        ? Math.min(100, Math.round(Math.hypot(liveStick.rx, liveStick.ry) * 100))
        : channel === "lt"
          ? Math.round(liveStick.lt * 100)
          : Math.round(liveStick.rt * 100);

  const liveOutputMag = evaluateSplineJS(activeCurveNodes01, liveInputMag / 100) * 100;

  function handleShareCurveCode() {
    playCue("enter");
    const payload = {
      ch: channel,
      p: cur.preset,
      dz: cur.innerDeadzone,
      out: cur.outerFull,
      adz: cur.antiDeadzone,
      p1: [cur.p1x, cur.p1y],
      p2: [cur.p2x, cur.p2y],
    };
    const code = `VGC1.${btoa(JSON.stringify(payload)).replace(/=+$/, "")}`;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code).catch(() => {});
    }
    setShareNote(`Copied ${code.slice(0, 26)}...`);
  }

  const undoCurveKey = `vg.curve.undo.${slot.model_id}.${slot.slot_index}`;
  const [undoCurveTick, setUndoCurveTick] = useState(0);
  const savedCommunityUndo =
    typeof window !== "undefined" ? sessionStorage.getItem(undoCurveKey) : null;

  function handleRevertCommunityCurves() {
    if (!savedCommunityUndo) return;
    try {
      const prior = JSON.parse(savedCommunityUndo);
      onChange((prev) => ({
        ...prev,
        curves: prior.curves ?? prev.curves,
        gate: prior.gate ?? prev.gate,
        dirtyCount: prev.dirtyCount + 1,
      }));
      if (gs && prior.bank && prior.index != null) {
        gs.mutateWs((p) => ({
          ...p,
          banks: { ...p.banks, [prior.index]: prior.bank },
        }));
      }
      sessionStorage.removeItem(undoCurveKey);
      setUndoCurveTick((v) => v + 1);
      setShareNote("Reverted previous curve");
    } catch {
      sessionStorage.removeItem(undoCurveKey);
      setUndoCurveTick((v) => v + 1);
    }
  }
  void undoCurveTick;

const setField=<K extends keyof StudioConfigState,>(key:K,value:StudioConfigState[K])=>onChange(prev=>({...prev,[key]:value,dirtyCount:prev.dirtyCount+1}))

 const [full,expand]=useState(false); const openDeep=()=>expand(true);if(full)return <div className="vDeep"><button className="vBack" onClick={()=>expand(false)}><Back/>Back to controls</button>
    <div
      data-testid="curves-workbench"
      style={{ display: "flex", flexDirection: "column", gap: 18 }}
    >
      {/* Top Spatial Header + Channel Selector */}
      <header
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 14,
          paddingBottom: 12,
          borderBottom: "1px solid rgba(255, 255, 255, 0.10)",
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", color: "#93C5FD", textTransform: "uppercase" }}>
            ANALOG RESPONSE CURVES · {channel.replace("_", " ").toUpperCase()}
          </div>
          <h2
            style={{
              marginTop: 4,
              fontFamily: "var(--font-display)",
              fontSize: 28,
              fontWeight: 300,
              color: "#FFFFFF",
              letterSpacing: "-0.02em",
            }}
          >
            Stick Sensitivity &amp; Deadzone
          </h2>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {(
            [
              { id: "l_stick", label: "Left Stick" },
              { id: "r_stick", label: "Right Stick" },
              { id: "lt", label: "LT" },
              { id: "rt", label: "RT" },
            ] as { id: CurveChannelId; label: string }[]
          ).map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => {
                playCue("nav");
                setChannel(ch.id);
              }}
              className={channel === ch.id ? "ps5-frosted-pill-primary" : "ps5-chip"}
              style={{ height: 32, padding: "0 13px", fontSize: 12 }}
            >
              {ch.label}
            </button>
          ))}
          {savedCommunityUndo && (
            <button
              type="button"
              onClick={handleRevertCommunityCurves}
              className="ps5-chip"
              style={{ height: 32, padding: "0 12px", fontSize: 11.5 }}
            >
              Revert Community Curve
            </button>
          )}
          <button
            type="button"
            onClick={handleShareCurveCode}
            className="ps5-chip"
            style={{ height: 32, padding: "0 12px", fontSize: 11.5 }}
          >
            Share VGC1
          </button>
          <button
            type="button"
            data-testid="curves-advanced-btn"
            onClick={() => {
              playCue("enter");
              setAdvancedOpen(true);
            }}
            className="ps5-frosted-pill-primary"
            style={{ height: 32, padding: "0 14px", fontSize: 12 }}
          >
            Advanced Studio -&gt;
          </button>
        </div>
      </header>

      {/* Clean 2-Zone Split (alignItems: start, ZERO stretched empty gaps) */}
      <div style={{ display: "grid", gridTemplateColumns: "1.08fr 0.92fr", gap: 22, alignItems: "start" }}>
        {/* Left Coordinate Graph + Presets + Quick Game Curves + Dual Stick Scope */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div
            className="hz-surface"
            style={{
              borderRadius: 18,
              padding: "10px 14px",
              background: "rgba(6, 11, 24, 0.72)",
            }}
          >
            <svg
              ref={svgRef}
              viewBox="0 0 340 200"
              onPointerMove={onSvgPointerMove}
              onPointerUp={() => setDragging(null)}
              onPointerLeave={() => setDragging(null)}
              style={{ width: "100%", height: 274, touchAction: "none", display: "block" }}
            >
              <rect
                x={26}
                y={20}
                width={(cur.innerDeadzone / 100) * 288}
                height={158}
                fill="rgba(248, 113, 113, 0.14)"
              />
              <rect
                x={26 + (cur.outerFull / 100) * 288}
                y={20}
                width={Math.max(0, 288 - (cur.outerFull / 100) * 288)}
                height={158}
                fill="rgba(56, 189, 248, 0.14)"
              />
              {[0, 25, 50, 75, 100].map((v) => {
                const x = 26 + (v / 100) * 288;
                const y = 178 - (v / 100) * 158;
                return (
                  <g key={v}>
                    <line x1={x} y1={20} x2={x} y2={178} stroke="rgba(255,255,255,0.08)" />
                    <line x1={26} y1={y} x2={314} y2={y} stroke="rgba(255,255,255,0.08)" />
                  </g>
                );
              })}
              <line x1={26} y1={178} x2={314} y2={20} stroke="rgba(255,255,255,0.22)" strokeDasharray="4 4" />
              {cur.antiDeadzone > 0 && (
                <line
                  x1={26}
                  y1={178 - (cur.antiDeadzone / 100) * 158}
                  x2={314}
                  y2={178 - (cur.antiDeadzone / 100) * 158}
                  stroke="rgba(251, 191, 36, 0.55)"
                  strokeDasharray="3 3"
                />
              )}
              <polyline fill="none" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" points={curvePts} />
              <circle
                cx={26 + (liveInputMag / 100) * 288}
                cy={178 - (liveOutputMag / 100) * 158}
                r="5.5"
                fill="#34D399"
                stroke="#04121B"
                strokeWidth="1.5"
              />
              <circle
                cx={26 + (cur.p1x / 100) * 288}
                cy={178 - (cur.p1y / 100) * 158}
                r="7.5"
                fill="#FFFFFF"
                stroke="#3B82F6"
                strokeWidth="2.8"
                style={{ cursor: "grab" }}
                onPointerDown={() => setDragging(1)}
              />
              <circle
                cx={26 + (cur.p2x / 100) * 288}
                cy={178 - (cur.p2y / 100) * 158}
                r="7.5"
                fill="#FFFFFF"
                stroke="#3B82F6"
                strokeWidth="2.8"
                style={{ cursor: "grab" }}
                onPointerDown={() => setDragging(2)}
              />
              <text x={28} y={14} fill="#93C5FD" fontSize="9.5" fontWeight="700">
                IN {liveInputMag}% -&gt; OUT {Math.round(liveOutputMag)}% · DZ {cur.innerDeadzone}% · CAP {cur.outerFull}%
              </text>
            </svg>
          </div>

          {/* 5 Curve Shape Presets */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(["default", "quick", "slow", "smooth", "fine"] as CurvePresetId[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    playCue("button");
                    const pre = CURVE_PRESETS[p];
                    patchChannel({ preset: p, p1x: pre.p1x, p1y: pre.p1y, p2x: pre.p2x, p2y: pre.p2y, splineNodes: [] });
                  }}
                  className={cur.preset === p ? "ps5-frosted-pill-primary" : "ps5-chip"}
                  style={{ height: 30, padding: "0 13px", fontSize: 11.5 }}
                >
                  {CURVE_PRESETS[p].label}
                </button>
              ))}
            </div>
            {shareNote && <span style={{ fontSize: 11, color: "#6EE7B7" }}>{shareNote}</span>}
          </div>

          {/* Precision Response Curve Builder (Power Gamma + Dual-Zone Knee + S-Curve Stabilization) */}
          <div
            data-testid="precision-response-builder"
            className="ps5-gloss-panel"
            style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF" }}>
                  Precision Response Builder
                </div>
                <div style={{ fontSize: 11, color: "rgba(198, 216, 242, 0.68)" }}>
                  Generate smooth monotonic hardware &amp; PC Mode curves from aiming feel math
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[
                  { label: "Micro-Aim", g: 1.55, kx: 0.55, ky: 0.34, sb: 0.22 },
                  { label: "Dynamic S", g: 1.25, kx: 0.45, ky: 0.42, sb: 0.68 },
                  { label: "Dual-Zone Flick", g: 1.4, kx: 0.72, ky: 0.46, sb: 0.1 },
                  { label: "True 1:1 Linear", g: 1.0, kx: 0.5, ky: 0.5, sb: 0.0 },
                ].map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    onClick={() => {
                      playCue("button");
                      const xs = [0, 0.15, 0.32, 0.5, 0.68, 0.85, 1];
                      let prevY = 0;
                      const nodes = xs.map((x) => {
                        if (x === 0) return { x: 0, y: 0 };
                        if (x === 1) return { x: 1, y: 1 };
                        const zoneY =
                          x <= f.kx
                            ? f.ky * Math.pow(x / f.kx, f.g)
                            : f.ky + (1 - f.ky) * Math.pow((x - f.kx) / (1 - f.kx), 1 / Math.sqrt(f.g));
                        const sc = 3 * x * x - 2 * x * x * x;
                        const y = Math.min(1, Math.max(prevY, (1 - f.sb) * zoneY + f.sb * sc));
                        prevY = y;
                        return { x, y: Math.round(y * 1000) / 1000 };
                      });
                      const p1 = nodes[2];
                      const p2 = nodes[4];
                      patchChannel({
                        preset: f.label === "True 1:1 Linear" ? "default" : "smooth",
                        p1x: Math.round(p1.x * 100),
                        p1y: Math.round(p1.y * 100),
                        p2x: Math.round(p2.x * 100),
                        p2y: Math.round(p2.y * 100),
                        splineNodes: nodes,
                      });
                      setShareNote(`Synthesized ${f.label} curve (${nodes.length} monotonic points).`);
                    }}
                    className="ps5-frosted-pill"
                    style={{ height: 32, padding: "0 13px", fontSize: 11.5 }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 4 Curated Game Curve Profiles */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {CURVE_QUICK_PROFILES.map((prof) => (
              <button
                key={prof.id}
                type="button"
                onClick={() => {
                  playCue("enter");
                  patchChannel({
                    preset: prof.preset,
                    innerDeadzone: prof.dz,
                    outerFull: prof.outer,
                    antiDeadzone: prof.antiDz,
                    p1x: prof.p1x,
                    p1y: prof.p1y,
                    p2x: prof.p2x,
                    p2y: prof.p2y,
                    splineNodes: [],
                  });
                  setShareNote(`Applied ${prof.name} curve to ${channel.toUpperCase()}.`);
                }}
                className="hz-card-tile"
                style={{
                  padding: "10px 13px",
                  borderRadius: 14,
                  textAlign: "left",
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 600, color: "#FFFFFF" }}>{prof.name}</span>
                <span style={{ fontSize: 11, color: "rgba(202, 218, 242, 0.72)" }}>{prof.desc}</span>
              </button>
            ))}
          </div>

          {/* Live Dual-Stick Vector Mini-Scope */}
          <div
            className="hz-surface"
            style={{
              padding: "10px 14px",
              borderRadius: 16,
              display: "grid",
              gridTemplateColumns: "auto auto 1fr",
              alignItems: "center",
              gap: 14,
            }}
          >
            {[
              { label: "LS", x: liveStick.lx, y: liveStick.ly, dz: config.curves.l_stick.innerDeadzone },
              { label: "RS", x: liveStick.rx, y: liveStick.ry, dz: config.curves.r_stick.innerDeadzone },
            ].map((st) => (
              <div key={st.label} style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <svg width="46" height="46" viewBox="0 0 60 60">
                  <circle cx="30" cy="30" r="26" fill="rgba(4,9,20,0.9)" stroke="rgba(138,175,235,0.28)" strokeWidth="1.2" />
                  <circle cx="30" cy="30" r={(st.dz / 100) * 26} fill="rgba(248,113,113,0.18)" stroke="rgba(248,113,113,0.5)" strokeWidth="1" />
                  <line x1="4" y1="30" x2="56" y2="30" stroke="rgba(255,255,255,0.1)" />
                  <line x1="30" y1="4" x2="30" y2="56" stroke="rgba(255,255,255,0.1)" />
                  <circle cx={30 + st.x * 24} cy={30 + st.y * 24} r="4.5" fill="#38BDF8" />
                </svg>
                <div style={{ fontSize: 10.5, fontFamily: "monospace", color: "rgba(218,232,252,0.8)" }}>
                  <div style={{ fontWeight: 700, color: "#FFFFFF" }}>{st.label}</div>
                  <div>{Math.round(st.x * 100)},{Math.round(st.y * 100)}</div>
                </div>
              </div>
            ))}
            <div style={{ fontSize: 11.5, color: "rgba(205,220,245,0.68)", lineHeight: 1.35 }}>
              {featuredGame ? `Active profile for ${featuredGame.title}` : "Live physical stick telemetry · move sticks to test deadzones"}
            </div>
          </div>

          <InputLab key={slot.slot_index+slot.model_id} slot={slot.slot_index} apply={(left,right)=>onChange(prev=>({
            ...prev,dirtyCount:prev.dirtyCount+1,curves:{
              ...prev.curves,
              l_stick:{...prev.curves.l_stick,innerDeadzone:prev.linkSticks?Math.max(left,right):left},
              r_stick:{...prev.curves.r_stick,innerDeadzone:prev.linkSticks?Math.max(left,right):right}
            }
          }))}/>
          <HorizonMiniGuide topic="curves" compact />
        </div>

        {/* Right Borderless Hairline Parameter Rows */}
        <div className="hz-hairline-list">
          {[
            { label: "Inner Deadzone", val: cur.innerDeadzone, unit: "%", min: 0, max: 35, set: (v: number) => patchChannel({ innerDeadzone: v }) },
            { label: "Outer Full Threshold", val: cur.outerFull, unit: "%", min: 55, max: 100, set: (v: number) => patchChannel({ outerFull: v }) },
            { label: "Anti-Deadzone Boost", val: cur.antiDeadzone, unit: "%", min: 0, max: 25, set: (v: number) => patchChannel({ antiDeadzone: v }) },
            { label: "Vertical Look Speed", val: config.verticalLookSpeed, unit: "%", min: 40, max: 180, set: (v: number) => onChange((p) => ({ ...p, verticalLookSpeed: v, dirtyCount: p.dirtyCount + 1 })) },
            { label: "Velocity Smoothing", val: cur.smoothing, unit: "%", min: 0, max: 60, set: (v: number) => patchChannel({ smoothing: v }) },
          ].map((row) => (
            <label
              key={row.label}
              className="hz-row"
              style={{ flexDirection: "column", alignItems: "stretch", gap: 5, padding: "11px 6px", cursor: "pointer" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span style={{ color: "rgba(232, 240, 255, 0.88)" }}>{row.label}</span>
                <strong style={{ color: "#FFFFFF" }}>{row.val}{row.unit}</strong>
              </div>
              <input
                type="range"
                min={row.min}
                max={row.max}
                value={row.val}
                onChange={(e) => row.set(Number(e.target.value))}
                className="ps5-slider"
              />
            </label>
          ))}

          {/* Gate Shape Row */}
          <div className="hz-row" style={{ padding: "12px 6px" }}>
            <span style={{ fontSize: 13, color: "rgba(232, 240, 255, 0.88)" }}>Gate Shape</span>
            <div style={{ display: "flex", gap: 6 }}>
              {(["Circular", "Square"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onChange((prev) => ({ ...prev, gate: g, dirtyCount: prev.dirtyCount + 1 }))}
                  className={config.gate === g ? "ps5-frosted-pill-primary" : "ps5-chip"}
                  style={{ height: 28, padding: "0 13px", fontSize: 11.5 }}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          {/* Deadzone Geometry Row */}
          <div className="hz-row" style={{ padding: "12px 6px" }}>
            <span style={{ fontSize: 13, color: "rgba(232, 240, 255, 0.88)" }}>Deadzone Mode</span>
            <div style={{ display: "flex", gap: 5 }}>
              {(["Radial", "Axial", "Hybrid"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onChange((prev) => ({ ...prev, shape: s, dirtyCount: prev.dirtyCount + 1 }))}
                  className={config.shape === s ? "ps5-frosted-pill-primary" : "ps5-chip"}
                  style={{ height: 28, padding: "0 11px", fontSize: 11 }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Authentic Pill Switch Rows */}
          {[
            { label: "Link Left & Right Sticks", active: config.linkSticks, toggle: () => onChange((p) => ({ ...p, linkSticks: !p.linkSticks })) },
            { label: "Auto-Fix Stick Drift", active: config.autoFixDrift, toggle: () => onChange((p) => ({ ...p, autoFixDrift: !p.autoFixDrift })) },
            { label: "Raw Input Bypass", active: config.rawBypass, toggle: () => onChange((p) => ({ ...p, rawBypass: !p.rawBypass })) },
            { label: "Invert Y Axis", active: config.invertY, toggle: () => onChange((p) => ({ ...p, invertY: !p.invertY })) },
          ].map((t) => (
            <div key={t.label} className="hz-row" style={{ padding: "11px 6px" }}>
              <span style={{ fontSize: 13, color: "rgba(232, 240, 255, 0.88)" }}>{t.label}</span>
              <button
                type="button"
                role="switch"
                aria-checked={t.active}
                onClick={() => {
                  playCue("button");
                  t.toggle();
                }}
                className="ps5-switch"
              >
                <span className="ps5-switch-thumb" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {advancedOpen && (
        <AnalogStudioModal
          slot={slot}
          config={config}
          variant="ps5"
          onChange={onChange}
          onApplyConfig={onApplyConfig}
          onClose={() => setAdvancedOpen(false)}
        />
      )}
    </div></div>;
return <><Scene tools={<> <Track name="Smoothing" value={cur.smoothing} max={60} set={smoothing=>patchChannel({smoothing})}/>
<Track name="Vertical speed" min={40} max={180} value={config.verticalLookSpeed} set={n=>setField('verticalLookSpeed',n)}/>
<Pick title={gs?"Stick movement":"Gate"} value={config.gate} items={[{id:"Circular",label:"Circular"},{id:"Square",label:gs?"Raw · square":"Square"}]} choose={g=>{
 onChange(p=>({...p,gate:g,rawBypass:gs?g==="Square":p.rawBypass,dirtyCount:p.dirtyCount+1}));
 gs?.mutateWs(p=>{const b=p.banks[p.activeBank],square=g==="Square"?1:0;return {...p,banks:{...p.banks,[p.activeBank]:{...b,left_stick:{...b.left_stick,square},right_stick:{...b.right_stick,square}}}}})
}}/>
<Pick title="Deadzone shape" value={config.shape} items={['Radial','Axial','Hybrid']} choose={s=>setField('shape',s)}/>
{([['autoFixDrift','Correct drift'],['rawBypass','Raw input'],['invertY','Invert Y'],['swapSticks','Swap sticks']] as const).map(([k,n])=><Turn key={k} title={uiText(n)} on={config[k]} toggle={()=>setField(k,!config[k])}/> )} </>} tid="curves-workbench" title="Response" info={slot.display_name} more={openDeep} extra="Spline editor & curve codes"
stage={<svg ref={svgRef} viewBox="0 0 340 200" className="vCurve" onPointerMove={onSvgPointerMove} onPointerUp={()=>setDragging(null)} onPointerCancel={()=>setDragging(null)}>
<defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#bde5ff" stopOpacity=".25"/><stop offset="1" stopColor="#bde5ff" stopOpacity="0"/></linearGradient></defs>
{[0,25,50,75,100].map(n=><g key={n}><path d={'M'+(26+n*2.88)+' 20v158 M26 '+(178-n*1.58)+'h288'} stroke="white" strokeOpacity=".14" strokeWidth=".45"/><text x={26+n*2.88} y="191" textAnchor="middle">{n}</text><text x="18" y={180-n*1.58} textAnchor="end">{n}</text></g>)}
<path d="M26 178L314 20" stroke="white" strokeOpacity=".42" strokeDasharray="3 3" strokeWidth=".7"/>
<rect x="26" width={cur.innerDeadzone*2.88} y="20" height="158" fill="#b3c4da30"/><rect x={26+cur.outerFull*2.88} width={(100-cur.outerFull)*2.88} y="20" height="158" fill="#c5dbef24"/>
<polygon fill="url(#shade)" points={curvePts+' 314,178'}/><polyline points={curvePts} stroke="#eaf6ff" fill="none" strokeWidth="1.8"/>
{activeCurveNodes01.length===4&&([1,2] as const).map(i=><g key={i} transform={'translate('+(26+activeCurveNodes01[i].x*288)+','+(178-activeCurveNodes01[i].y*158)+')'} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setDragging(i)}} style={{cursor:'grab'}}><circle r="10" fill="#bbe0ff35"/><circle r="4.5" fill="#fff" stroke="#355164"/></g>)}</svg>}
caption={<><span>Input　{liveInputMag}%</span><span>Output　{Math.round(liveOutputMag)}%</span>{savedCommunityUndo&&<button type="button" onClick={handleRevertCommunityCurves}>Revert community curve</button>}<button onClick={handleShareCurveCode}>{shareNote||'Share curve'}<Open/></button></>}>
<Strip items={[{id:'l_stick',label:'Left stick'},{id:'r_stick',label:'Right stick'},{id:'lt',label:'LT'},{id:'rt',label:'RT'}]} value={channel} choose={setChannel}/>
<Pick title="Response curve" items={[...Object.entries(CURVE_PRESETS).map(([id,v])=>({id,label:v.label})),{id:'custom',label:'Custom'}]} value={activeCurveNodes01.length>4||!(['p1x','p1y','p2x','p2y'] as const).every(k=>cur[k]===CURVE_PRESETS[cur.preset]?.[k])?'custom':cur.preset} choose={id=>{if(!(id in CURVE_PRESETS)){openDeep();return}const {p1x,p1y,p2x,p2y}=CURVE_PRESETS[id as keyof typeof CURVE_PRESETS];patchChannel({preset:id as keyof typeof CURVE_PRESETS,p1x,p1y,p2x,p2y,splineNodes:[]})}}/>
<Track name={isGameSirModel(slot.model_id)?"Curve deadzone":"Inner deadzone"} max={35} value={cur.innerDeadzone} set={innerDeadzone=>patchChannel({innerDeadzone})}/>
<Track name="Outer threshold" min={55} value={cur.outerFull} set={outerFull=>patchChannel({outerFull})}/>
<Track name="Anti-deadzone" max={25} value={cur.antiDeadzone} set={antiDeadzone=>patchChannel({antiDeadzone})}/>
{gs&&isStick&&slot.model_id.endsWith("8k")&&<Track name="Controller deadzone" min={0} max={20} step={.1} value={gs.ws.dzPrecise[channel==="l_stick"?"lsStart":"rsStart"]} set={v=>gs.mutateWs(p=>({...p,dzPrecise:{...p.dzPrecise,...(config.linkSticks?{lsStart:v,rsStart:v}:{[channel==="l_stick"?"lsStart":"rsStart"]:v})}}))}/>}
{isStick&&<Turn title="Link both sticks" on={config.linkSticks} toggle={()=>setField('linkSticks',!config.linkSticks)}/>}
</Scene></>;
}

/**
 * Spatial Trigger Stops & Rapid-Trigger Workbench (ZERO stretched height or voids):
 * Clean dual-column LT & RT stacks with top visual travel/curve monitor + hairline slider/selector rows.
 */
export function PS5TriggerStopsView({ slot, config, onChange, onApplyConfig, gs }: SharedProps & {gs?:GameSirModuleProps}) {
  const liveGamepad = useLiveGamepad(slot.slot_index, true, 40);
  const liveTriggers = {
    lt: Math.round(liveGamepad.lt * 100),
    rt: Math.round(liveGamepad.rt * 100),
  };
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [dualAction, setDualAction] = useState<{ lt: string; rt: string }>({
    lt: "Focus / Hold Breath",
    rt: "Full Fire Burst",
  });
  const [testNote, setTestNote] = useState<string | null>(null);

  function setStop(side: "lt" | "rt", stage: TriggerStopStage) {
    playCue("button");
    const act = stage === "Hair" ? 0.3 : stage === "Medium" ? 0.65 : 1.0;
    const rel = stage === "Hair" ? 0.15 : stage === "Medium" ? 0.25 : 0.4;
    onChange((prev) => ({
      ...prev,
      triggerStopLevel: { ...prev.triggerStopLevel, [side]: stage },
      rapidTriggerMm:
        side === "lt"
          ? { ...prev.rapidTriggerMm, ltActuation: act, ltRelease: rel }
          : { ...prev.rapidTriggerMm, rtActuation: act, rtRelease: rel },
      dirtyCount: prev.dirtyCount + 1,
    }));
  }

  function pulseTriggerMotor(side: "lt" | "rt") {
    playCue("enter");
    const intensityPct = side === "lt" ? config.vibration.leftTrigger : config.vibration.rightTrigger;
    if (!slot.eco_mode) {
      void backend
        .sendRumblePulse(
          slot.slot_index,
          side === "lt" ? Math.max(35, intensityPct) : 8,
          side === "rt" ? Math.max(35, intensityPct) : 8,
          170
        )
        .catch(() => {});
    }
    setTestNote(
      slot.eco_mode
        ? "Eco Saver is active (turn off Eco to test trigger motors)."
        : `Sent ${side.toUpperCase()} trigger impulse pulse (${Math.round(intensityPct)}%).`
    );
  }

  const sides: { id: "lt" | "rt"; title: string; live: number }[] = [
    { id: "lt", title: "Left Trigger (LT)", live: liveTriggers.lt },
    { id: "rt", title: "Right Trigger (RT)", live: liveTriggers.rt },
  ];

const setField=<K extends keyof StudioConfigState,>(key:K,value:StudioConfigState[K])=>onChange(prev=>({...prev,[key]:value,dirtyCount:prev.dirtyCount+1}))
const channelTools=(t:"lt"|"rt")=>{
const a=`${t}Actuation` as const,r=`${t}Release` as const,ch=config.curves[t]
const patch=(values:Partial<typeof ch>)=>{
 setField('curves',{...config.curves,[t]:{...ch,...values}});
 gs?.mutateWs(p=>({...p,dzPrecise:{...p.dzPrecise,[t+"Start"]:values.innerDeadzone??p.dzPrecise[t==="lt"?"ltStart":"rtStart"],[t+"End"]:values.outerFull??p.dzPrecise[t==="lt"?"ltEnd":"rtEnd"]}}))
}
return <section key={t}><div className="seqLine"><strong>{t==='lt'?'Left trigger':'Right trigger'}</strong><span>{liveTriggers[t]}%</span></div>
<div className="vBars"><i><u style={{width:liveTriggers[t]+'%'}}/><em style={{left:config.rapidTriggerMm[a]*50+'%'}}/></i></div>
<Pick title="Stop" items={['Full','Medium','Hair']} value={config.triggerStopLevel[t]} choose={s=>setStop(t,s)}/>
{([[a,'Actuation'],[r,'Release']] as const).map(([key,label])=><Track key={key} name={label} value={config.rapidTriggerMm[key]} min={.1} max={key===a?2:1.5} step={.05} suffix={config.rapidTriggerMm[key].toFixed(2)+' mm'} set={v=>setField('rapidTriggerMm',{...config.rapidTriggerMm,[key]:v})}/>)}
<Track name="Inner deadzone" value={ch.innerDeadzone} max={35} set={v=>patch({innerDeadzone:v})}/>
<Track name="Dual-stage full pull" value={ch.outerFull} min={55} set={v=>patch({outerFull:v})}/>
<Track name="Anti-deadzone" value={ch.antiDeadzone} max={25} set={v=>patch({antiDeadzone:v})}/>
</section>}

 const [full,expand]=useState(false); const openDeep=()=>expand(true);if(full)return <div className="vDeep"><button className="vBack" onClick={()=>expand(false)}><Back/>Back to controls</button>
    <div data-testid="ps5-triggers-workbench" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Top Spatial Header */}
      <header
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 14,
          paddingBottom: 12,
          borderBottom: "1px solid rgba(255, 255, 255, 0.10)",
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", color: "#93C5FD", textTransform: "uppercase" }}>
            HALL-EFFECT DUAL-STAGE TRIGGERS
          </div>
          <h2
            style={{
              marginTop: 4,
              fontFamily: "var(--font-display)",
              fontSize: 28,
              fontWeight: 300,
              color: "#FFFFFF",
              letterSpacing: "-0.02em",
            }}
          >
            Trigger Stops &amp; Deadzone
          </h2>
        </div>

        <button
          type="button"
          onClick={() => {
            playCue("enter");
            setAdvancedOpen(true);
          }}
          className="ps5-frosted-pill-primary"
          style={{ height: 34, padding: "0 16px", fontSize: 12 }}
        >
          Open Full Analog Studio -&gt;
        </button>
      </header>

      {/* Dual-Column Tight LT & RT Stacks (ZERO height:100%, ZERO space-between voids) */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22, alignItems: "start" }}>
        {sides.map((s) => {
          const stage = config.triggerStopLevel[s.id];
          const act = s.id === "lt" ? config.rapidTriggerMm.ltActuation : config.rapidTriggerMm.rtActuation;
          const rel = s.id === "lt" ? config.rapidTriggerMm.ltRelease : config.rapidTriggerMm.rtRelease;
          const ch = config.curves[s.id];
          const motorVal = s.id === "lt" ? config.vibration.leftTrigger : config.vibration.rightTrigger;

          const miniPts = Array.from({ length: 24 }, (_, i) => {
            const u = i / 23;
            const y01 = evaluateSplineJS(
              [
                { x: 0, y: 0 },
                { x: ch.p1x / 100, y: ch.p1y / 100 },
                { x: ch.p2x / 100, y: ch.p2y / 100 },
                { x: 1, y: 1 },
              ],
              u
            );
            return `${(10 + u * 180).toFixed(1)},${(74 - y01 * 64).toFixed(1)}`;
          }).join(" ");

          return (
            <section key={s.id} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {/* Compact Visual Monitor Card */}
              <div className="hz-surface" style={{ padding: "16px 18px", borderRadius: 18, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: "0.1em", color: "#93C5FD", textTransform: "uppercase" }}>
                      {s.title}
                    </div>
                    <div style={{ fontFamily: "var(--font-display)", fontSize: 20, fontWeight: 500, color: "#FFFFFF", marginTop: 2 }}>
                      {stage === "Hair" ? "Hair Trigger" : stage === "Medium" ? "Mid Stop" : "Full Travel"} · {act.toFixed(2)} mm
                    </div>
                  </div>
                  <span className="ps5-chip" style={{ height: 26, fontSize: 11, color: s.live > 5 ? "#6EE7B7" : "#93C5FD" }}>
                    {s.live > 5 ? `ACTIVE ${s.live}%` : "RESTING"}
                  </span>
                </div>

                {/* Stop Selector */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                  {(
                    [
                      { id: "Full", label: "Full Sweep" },
                      { id: "Medium", label: "Mid Stop" },
                      { id: "Hair", label: "Hair Trigger" },
                    ] as { id: TriggerStopStage; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStop(s.id, opt.id)}
                      className={stage === opt.id ? "ps5-frosted-pill-primary" : "ps5-chip"}
                      style={{ height: 32, fontSize: 12 }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Live Travel Bar + Mini Curve side-by-side */}
                <div style={{ display: "grid", gridTemplateColumns: "1.15fr 0.85fr", gap: 10, alignItems: "center" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                      <span style={{ color: "rgba(210,224,245,0.78)" }}>Live Travel Depth</span>
                      <strong style={{ color: "#FFFFFF" }}>{s.live}%</strong>
                    </div>
                    <div style={{ position: "relative", height: 12, borderRadius: 999, background: "rgba(255,255,255,0.10)", overflow: "hidden" }}>
                      <div
                        style={{
                          width: `${s.live}%`,
                          height: "100%",
                          borderRadius: 999,
                          background: "linear-gradient(90deg, #38BDF8, #60A5FA)",
                          transition: "width 45ms linear",
                        }}
                      />
                      <div style={{ position: "absolute", left: `${ch.innerDeadzone}%`, top: 0, bottom: 0, width: 2, background: "#F87171" }} />
                      <div style={{ position: "absolute", left: `${ch.outerFull}%`, top: 0, bottom: 0, width: 2, background: "#FBBF24" }} />
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "rgba(195,212,238,0.58)" }}>
                      <span>DZ {ch.innerDeadzone}%</span>
                      <span>Dual-Stage {ch.outerFull}%</span>
                    </div>
                  </div>

                  <div style={{ padding: "6px 8px", borderRadius: 12, background: "rgba(4,9,20,0.68)", border: "1px solid rgba(255,255,255,0.08)" }}>
                    <div style={{ fontSize: 9.5, fontWeight: 700, color: "#93C5FD", marginBottom: 2 }}>
                      CURVE ({ch.preset.toUpperCase()})
                    </div>
                    <svg viewBox="0 0 200 84" style={{ width: "100%", height: 56, display: "block" }}>
                      <line x1="10" y1="74" x2="190" y2="10" stroke="rgba(255,255,255,0.16)" strokeDasharray="3 3" />
                      <polyline fill="none" stroke="#60A5FA" strokeWidth="2.5" points={miniPts} />
                    </svg>
                  </div>
                </div>
              </div>

              {/* Hairline Trigger Tuning Rows */}
              <div className="hz-hairline-list">
                <label className="hz-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 4, padding: "10px 6px", cursor: "pointer" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                    <span style={{ color: "rgba(232,240,255,0.88)" }}>Actuation Point</span>
                    <strong>{act.toFixed(2)} mm</strong>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={2.0}
                    step={0.05}
                    value={act}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onChange((prev) => ({
                        ...prev,
                        rapidTriggerMm:
                          s.id === "lt"
                            ? { ...prev.rapidTriggerMm, ltActuation: val }
                            : { ...prev.rapidTriggerMm, rtActuation: val },
                        dirtyCount: prev.dirtyCount + 1,
                      }));
                    }}
                    className="ps5-slider"
                  />
                </label>

                <label className="hz-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 4, padding: "10px 6px", cursor: "pointer" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                    <span style={{ color: "rgba(232,240,255,0.88)" }}>Reset Distance</span>
                    <strong>{rel.toFixed(2)} mm</strong>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1.5}
                    step={0.05}
                    value={rel}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onChange((prev) => ({
                        ...prev,
                        rapidTriggerMm:
                          s.id === "lt"
                            ? { ...prev.rapidTriggerMm, ltRelease: val }
                            : { ...prev.rapidTriggerMm, rtRelease: val },
                        dirtyCount: prev.dirtyCount + 1,
                      }));
                    }}
                    className="ps5-slider"
                  />
                </label>

                <label className="hz-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 4, padding: "10px 6px", cursor: "pointer" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                    <span style={{ color: "rgba(232,240,255,0.88)" }}>Inner Deadzone</span>
                    <strong>{ch.innerDeadzone}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    value={ch.innerDeadzone}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      onChange((prev) => ({
                        ...prev,
                        curves: { ...prev.curves, [s.id]: { ...prev.curves[s.id], innerDeadzone: v } },
                        dirtyCount: prev.dirtyCount + 1,
                      }));
                    }}
                    className="ps5-slider"
                  />
                </label>

                <label className="hz-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 4, padding: "10px 6px", cursor: "pointer" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                    <span style={{ color: "rgba(232,240,255,0.88)" }}>Outer Full Cap</span>
                    <strong>{ch.outerFull}%</strong>
                  </div>
                  <input
                    type="range"
                    min={45}
                    max={100}
                    value={ch.outerFull}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      onChange((prev) => ({
                        ...prev,
                        curves: { ...prev.curves, [s.id]: { ...prev.curves[s.id], outerFull: v } },
                        dirtyCount: prev.dirtyCount + 1,
                      }));
                    }}
                    className="ps5-slider"
                  />
                </label>

                <div className="hz-row" style={{ padding: "10px 6px" }}>
                  <span style={{ fontSize: 12.5, color: "rgba(232,240,255,0.88)" }}>Dual-Stage Full Pull</span>
                  <select
                    value={dualAction[s.id]}
                    onChange={(e) => setDualAction((prev) => ({ ...prev, [s.id]: e.target.value }))}
                    className="hz-select"
                  >
                    <option value="None (Analog Only)">None (Analog Only)</option>
                    <option value="Focus / Hold Breath">Focus / Hold Breath</option>
                    <option value="Full Fire Burst">Full Fire Burst</option>
                    <option value="ADS Zoom Toggle">ADS Zoom Toggle</option>
                    <option value="Boost / Nitro">Boost / Nitro</option>
                  </select>
                </div>

                {slot.has_trigger_haptics && (
                  <div className="hz-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 6, padding: "10px 6px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5 }}>
                      <span style={{ color: "rgba(232,240,255,0.88)" }}>Trigger Motor Intensity · {motorVal}%</span>
                      <button
                        type="button"
                        onClick={() => pulseTriggerMotor(s.id)}
                        className="ps5-chip-active"
                        style={{ height: 24, padding: "0 11px", fontSize: 10.5 }}
                      >
                        Test Pulse
                      </button>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={motorVal}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        onChange((prev) => ({
                          ...prev,
                          vibration:
                            s.id === "lt"
                              ? { ...prev.vibration, leftTrigger: v }
                              : { ...prev.vibration, rightTrigger: v },
                          dirtyCount: prev.dirtyCount + 1,
                        }));
                      }}
                      className="ps5-slider"
                    />
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {testNote && (
        <div style={{ fontSize: 12, color: "#6EE7B7" }}>
          {testNote}
        </div>
      )}

      <HorizonMiniGuide topic="triggers" />

      {advancedOpen && (
        <AnalogStudioModal
          slot={slot}
          config={config}
          variant="ps5"
          onChange={onChange}
          onApplyConfig={onApplyConfig}
          onClose={() => setAdvancedOpen(false)}
        />
      )}
    </div></div>;
return <><Scene tid="ps5-triggers-workbench" title="Triggers" info={slot.display_name} more={openDeep} extra="Trigger tests & presets" stage={<div className="pullGraph">{(["lt","rt"] as const).map(t=>{
 const curve=config.curves[t],pts=curve.splineNodes?.length>4?curve.splineNodes.map(p=>({x:p.x>1?p.x/100:p.x,y:p.y>1?p.y/100:p.y})):[{x:0,y:0},{x:curve.p1x/100,y:curve.p1y/100},{x:curve.p2x/100,y:curve.p2y/100},{x:1,y:1}];
 const y=(x:number)=>{const u=Math.min(1,Math.max(0,(x-curve.innerDeadzone)/Math.max(1,curve.outerFull-curve.innerDeadzone)));return 108-(u>0?curve.antiDeadzone+(100-curve.antiDeadzone)*evaluateSplineJS(pts,u):0)};
 return <section key={t}><strong>{t.toUpperCase()}　{liveTriggers[t]}%</strong><svg viewBox="0 0 216 118">{[0,1,2,3,4].map(i=><path key={i} d={`M8 ${8+25*i}h200M${8+50*i} 8v100`} stroke="#ffffff27" fill="none"/>)}
 <polyline points={Array.from({length:101},(_,x)=>[8+2*x,y(x)].join(",")).join(" ")} fill="none" stroke="#b8deff" strokeWidth={2}/><circle cx={8+liveTriggers[t]*2} cy={y(liveTriggers[t])} r={4} fill="white"/></svg></section>
 })}</div>} caption={<span>{liveGamepad.connected?"Live trigger travel":"Input preview · connect to test"}　 /　 Output curve</span>}
 tools={gs?<div className="twin" data-testid="gamesir-triggers-extension">{(["lt","rt"] as const).map(t=>{
 const hair=gs.ws.banks[gs.ws.activeBank][t].hair_trigger;
 const update=(change:Partial<typeof hair>)=>gs.mutateWs(p=>{const b=p.banks[p.activeBank];return {...p,banks:{...p.banks,[p.activeBank]:{...b,[t]:{...b[t],hair_trigger:{...b[t].hair_trigger,...change}}}}}});
 return <section key={t}><Pick title={t.toUpperCase()+" hardware"} items={["Analog","Adaptive","Fixed"]} value={hair.enabled?hair.mode===2?"Fixed":"Adaptive":"Analog"} choose={v=>{update({enabled:v!=="Analog",mode:v==="Fixed"?2:1});if(v==="Analog"&&config.triggerStopLevel[t]==="Hair")setStop(t,"Full")}}/>
 {hair.enabled&&getGameSirModelSpec(slot.model_id)?.hasHairTriggerThresholds&&<><Track name="Activation" value={hair.start} set={start=>update({start})}/><Track name="Reset" value={hair.end} set={end=>update({end})}/></>}</section>
 })}</div>:undefined}>
<div className="twin">{(['lt','rt'] as const).map(channelTools)}</div></Scene></>;
}
