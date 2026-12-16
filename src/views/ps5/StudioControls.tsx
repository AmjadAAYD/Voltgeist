import {LiveSurface} from "../../components/LiveController";
import type { ReactNode, CSSProperties } from "react";
import type { PlayerSlot } from "../../bridge";
import { ChevronRight as Next, ArrowUpRight as Open } from "lucide-react";
export function Track({
  id,
  name,
  value,
  set,
  min = 0,
  max = 100,
  step = 1,
  unit = "%",
  suffix,
}: {
  id?: string;
  name: string;
  value: number;
  set: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  suffix?: string;
}) {
  return (
    <label className="vTrack">
      <span>
        {name}
        <b>{suffix ?? value + unit}</b>
      </span>
      <input
        id={id}
        aria-label={name}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--pct": ((value - min) * 100) / (max - min) + "%" } as CSSProperties}
        onChange={(e) => set(Number(e.target.value))}
      />
    </label>
  );
}
type Option<T extends string | number> = T | { id: T; label: string };
function option<T extends string | number>(it: Option<T>) {
  return typeof it === "object" ? it : { id: it, label: it };
}
type Choices<T extends string | number> = { items: readonly Option<T>[]; choose: (value: T) => void; value?: T };
export function Pick<T extends string | number>({ title, value, choose, items }: Choices<T> & { title: string }) {
  return (
    <label className="vRow">
      {title}
      <select
        aria-label={title}
        value={value}
        onChange={(e) => {
          const item = items.map(option).find((it) => String(it.id) === e.target.value);
          if (item) choose(item.id);
        }}
      >
        {items.map(option).map((it) => (
          <option key={it.id} value={it.id}>
            {it.label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Strip<T extends string | number>({ items, value, choose }: Choices<T>) {
  return (
    <div className="vStrip">
      {items.map(option).map((it) => (
        <button key={it.id} aria-pressed={value === it.id} onClick={() => choose(it.id)}>
          {it.label}
        </button>
      ))}
    </div>
  );
}
export function Turn({
  title,
  on,
  toggle,
  test,
}: {
  title: string;
  on?: boolean;
  toggle: () => void;
  test?: string;
}) {
  return (
    <button data-testid={test} className="vRow" role="switch" aria-checked={!!on} onClick={toggle}>
      {title}
      <span className="vToggle" />
    </button>
  );
}
export function LinkRow({ title, value, run }: { title: string; value?: ReactNode; run: () => void }) {
  return (
    <button className="vRow" onClick={run}>
      {title}
      <span>
        {value}
        <Next />
      </span>
    </button>
  );
}
export function Scene({
  tools,
  title,
  info,
  children,
  stage,
  caption,
  extra,
  more,
  tid,
}: {
  tools?: ReactNode;
  title: string;
  info: string;
  children: ReactNode;
  stage: ReactNode;
  caption: ReactNode;
  extra?: string;
  more?: () => void;
  tid: string;
}) {
  return (
    <div className="vScene" data-testid={tid}>
      <div className="vLeft">
        <div className="vOver">{info}</div>
        <h1>{title}</h1>
        {children}
        {more && (
          <div className="vEnd">
            <button className="vMore" onClick={more}>
              {extra || "Advanced settings"}
              <Open />
            </button>
          </div>
        )}
      </div>
      <div className="vStage">
        <div className="vMedia">{stage}</div>
        <div className="vCaption">{caption}</div>
        {tools && <div className="vExtra">{tools}</div>}
      </div>
    </div>
  );
}
export function Still({ slot, rear = false }: { slot: PlayerSlot; rear?: boolean }) {
  return <LiveSurface model={slot.model_id} finish={slot.finish_id} rear={rear}><img className="vPad" src={rear ? slot.rear_image_path : slot.image_path} alt={slot.display_name} /></LiveSurface>;
}
