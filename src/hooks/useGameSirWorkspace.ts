import { useEffect, useState } from "react";
import { isGameSirModel, type PlayerSlot } from "../bridge";
import { loadGameSirWorkspace, saveGameSirWorkspace, type GameSirWorkspaceState } from "../lib/gamesirStorage";

export function useGameSirWorkspace(slot: PlayerSlot) {
  const isGs = isGameSirModel(slot.model_id);
  const [gsWs, setGsWs] = useState<GameSirWorkspaceState>(() =>
    loadGameSirWorkspace(slot.model_id)
  );

  useEffect(() => {
    if (!isGs) return;
    setGsWs(loadGameSirWorkspace(slot.model_id));
    const onExternalUpdate = () => setGsWs(loadGameSirWorkspace(slot.model_id));
    window.addEventListener("x20-gamesir-workspace-updated", onExternalUpdate);
    return () => window.removeEventListener("x20-gamesir-workspace-updated", onExternalUpdate);
  }, [isGs, slot.model_id]);

  function mutateGsWs(updater: (prev: GameSirWorkspaceState) => GameSirWorkspaceState) {
    setGsWs((prev) => {
      const next = updater(prev);
      saveGameSirWorkspace(slot.model_id, next);
      if(prev.autoSwitchEnabled!==next.autoSwitchEnabled || prev.gameProfiles!==next.gameProfiles){
        queueMicrotask(()=>window.dispatchEvent(new Event("voltgeist:bindings")));
      }
      return next;
    });
  }

  return {ws:gsWs, mutateWs:mutateGsWs};
}
