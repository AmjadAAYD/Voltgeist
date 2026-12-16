import { useEffect, useRef, useState } from "react";
import {
  backend,
  buildPcModeConfigPayload,
  buildStudioApplyPayload,
  isGameSirModel,
  type PlayerSlot,
} from "../bridge";
import {
  loadGameSirWorkspace,
  matchGameSirProfileForRunningGame,
  buildGameSirFullApplyPayload,
  saveGameSirWorkspace,
  type GameSirWorkspaceState,
} from "../lib/gamesirStorage";
import {
  switchEdgeBank,
  type EdgeSlotIndex,
  type StudioConfigState,
} from "../views/studio/studioConfig";

const key = (model: string, game: string) =>
  "voltgeist.game." + model + "." + game.toLowerCase().trim();
export function gameBank(model: string, game: string) {
  const bank = Number(localStorage.getItem(key(model, game)));
  return ([1, 2, 3, 4].includes(bank) ? bank : 0) as EdgeSlotIndex | 0;
}
export function bindGame(model: string, game: string, bank: number) {
  if (bank) localStorage.setItem(key(model, game), String(bank));
  else localStorage.removeItem(key(model, game));
  window.dispatchEvent(new Event("voltgeist:bindings"));
}

type Session = {
  device: string;
  profile: string;
  original: StudioConfigState;
  workspace?: GameSirWorkspaceState;
};
export function useGameProfiles(
  slot: PlayerSlot | null,
  title: string | null,
  config: StudioConfigState,
) {
  const current = useRef<Session | null>(null);
  const queue = useRef(Promise.resolve());
  const [revision, refresh] = useState(0);
  const [notice, show] = useState("");
  const [tracked, setTracked] = useState("");
  useEffect(() => {
    const reload = () => refresh((i) => i + 1);
    window.addEventListener("voltgeist:bindings", reload);
    return () => window.removeEventListener("voltgeist:bindings", reload);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => show(""), 4200);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!tracked || !slot) return;
    const timer = setInterval(() => {
      const workspace = loadGameSirWorkspace(slot.model_id);
      const match = workspace.gameProfiles.find((p) => p.id === tracked);
      if (!match) return;
      match.playtimeSec += 15;
      saveGameSirWorkspace(slot.model_id, workspace);
      window.dispatchEvent(new Event("x20-gamesir-workspace-updated"));
    }, 15000);
    return () => clearInterval(timer);
  }, [tracked, slot?.model_id]);
  useEffect(() => {
    const device = slot?.slot_index + ":" + slot?.model_id;
    if (!slot?.connected || current.current?.device !== device) {
      current.current = null;
      setTracked("");
    }
    if (!slot?.connected) return;
    const model = slot.model_id;
    const gs = isGameSirModel(model);
    const ws = gs ? loadGameSirWorkspace(model) : undefined;
    const match = ws?.autoSwitchEnabled
      ? matchGameSirProfileForRunningGame(ws.gameProfiles, title)
      : null;
    const bank = title && !gs ? gameBank(model, title) : 0;
    const profile = match?.id || (bank ? "bank-" + bank : "");
    const previous = current.current;
    if (profile === (previous?.profile ?? "")) return;
    const original = previous?.original ?? config;
    const workspace = previous?.workspace ?? ws;
    // Apply a temporary configuration to the device only. Keep saved banks and the editor draft intact.
    const target = bank
      ? switchEdgeBank(original, bank)
      : (match?.studioSnapshot ?? original);
    const activeWs =
      match && ws
        ? {
            ...ws,
            activeGameProfileId: match.id,
            banks: { ...ws.banks, [ws.activeBank]: match.bank },
            lightProfile: match.light,
            homeRing: match.homeRing,
          }
        : workspace;
    const next = profile ? { device, profile, original, workspace } : null;
    current.current = next;
    setTracked(match?.id ?? "");
    const configure = async () => {
      if (current.current !== next) return;
      if (activeWs) {
        const rep = await backend.gamesirApplyFullConfig(
          buildGameSirFullApplyPayload(model, slot.eco_mode, target, activeWs),
        );
        if (rep && !rep.hardware_written && rep.summary.toLowerCase().includes("paused vendor hid")) {
          return;
        }
      } else if (slot.native_supported) {
        await backend.applyStudioConfig(
          slot.slot_index,
          buildStudioApplyPayload(target),
        );
      }
      if (
        target.pcMode.enabled ||
        original.pcMode.enabled ||
        !slot.native_supported
      ) {
        await backend.configurePcMode(buildPcModeConfigPayload(target));
      }
      if (current.current === next)
        show(
          profile
            ? title +
                " · " +
                (match?.gameName ?? target.edgeSlotNames[target.activeEdgeSlot])
            : "Previous controller profile restored",
        );
    };
    queue.current = queue.current.then(configure).catch((error) => {
      if (current.current === next) {
        show("Profile change failed · " + String(error));
        setTracked("");
        current.current = previous;
      }
    });
  }, [title, slot?.model_id, slot?.slot_index, slot?.connected, revision]);
  return notice;
}
