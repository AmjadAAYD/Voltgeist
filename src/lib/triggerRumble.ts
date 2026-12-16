/**
 * WebView2 Gamepad API 4-Motor Trigger Rumble driver (mirroring Voltgeist BrowserTriggerRumble).
 * Drives independent Left Grip (strongMagnitude), Right Grip (weakMagnitude),
 * Left Trigger (leftTrigger), and Right Trigger (rightTrigger) motors via
 * `gamepad.vibrationActuator.playEffect("trigger-rumble", ...)` whenever the
 * connected controller and Edge WebView2 expose trigger-rumble (BT / Xbox Impulse Triggers).
 */

interface TriggerRumbleActuator {
  type?: string;
  effects?: string[];
  playEffect?: (
    type: string,
    params: {
      startDelay?: number;
      duration?: number;
      strongMagnitude?: number;
      weakMagnitude?: number;
      leftTrigger?: number;
      rightTrigger?: number;
    }
  ) => Promise<string>;
  reset?: () => Promise<string>;
}

type GamepadWithActuator = Omit<Gamepad, "vibrationActuator"> & {
  vibrationActuator?: TriggerRumbleActuator | null;
};

function getActuatorForSlot(slotIndex: number): TriggerRumbleActuator | null {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
    return null;
  }
  const pads = navigator.getGamepads();
  if (!pads) return null;
  const preferredIdx = Math.max(0, Math.min(3, (slotIndex || 1) - 1));
  const preferred = pads[preferredIdx] as GamepadWithActuator | null | undefined;
  if (preferred?.connected && preferred.vibrationActuator?.playEffect) {
    return preferred.vibrationActuator;
  }
  return null;
}

export function supportsTriggerRumble(slotIndex: number): boolean {
  const act = getActuatorForSlot(slotIndex);
  if (!act?.playEffect) return false;
  if (Array.isArray(act.effects)) {
    return act.effects.includes("trigger-rumble");
  }
  return true;
}

/**
 * Attempts to drive all 4 independent motors via WebView2 `"trigger-rumble"`.
 * Returns `true` if `"trigger-rumble"` succeeded, `false` if unavailable so caller
 * can fall back seamlessly to XInput / dual-rumble.
 */
export async function playTriggerRumbleFrame(
  slotIndex: number,
  leftGripPct: number,
  rightGripPct: number,
  leftTrigPct: number,
  rightTrigPct: number,
  durationMs: number
): Promise<boolean> {
  const act = getActuatorForSlot(slotIndex);
  if (!act?.playEffect) return false;
  if (Array.isArray(act.effects) && !act.effects.includes("trigger-rumble")) {
    return false;
  }
  const clamp01 = (pct: number) => Math.max(0, Math.min(1, pct / 100));
  try {
    const res = await act.playEffect("trigger-rumble", {
      startDelay: 0,
      duration: Math.max(20, Math.min(4000, Math.round(durationMs))),
      strongMagnitude: clamp01(leftGripPct),
      weakMagnitude: clamp01(rightGripPct),
      leftTrigger: clamp01(leftTrigPct),
      rightTrigger: clamp01(rightTrigPct),
    });
    return res === "complete" || res === "preempted";
  } catch {
    return false;
  }
}

/**
 * Fires a non-blocking overlapping `"trigger-rumble"` frame so a 50-65 ms streaming loop
 * can seamlessly preempt a 160 ms frame without motor spin-down gaps between ticks.
 */
export function fireTriggerRumbleFrame(
  slotIndex: number,
  leftGripPct: number,
  rightGripPct: number,
  leftTrigPct: number,
  rightTrigPct: number,
  durationMs: number,
  onError?: () => void
): boolean {
  const act = getActuatorForSlot(slotIndex);
  if (!act?.playEffect) return false;
  if (Array.isArray(act.effects) && !act.effects.includes("trigger-rumble")) {
    return false;
  }
  const clamp01 = (pct: number) => Math.max(0, Math.min(1, pct / 100));
  try {
    const p = act.playEffect("trigger-rumble", {
      startDelay: 0,
      duration: Math.max(40, Math.min(4000, Math.round(durationMs))),
      strongMagnitude: clamp01(leftGripPct),
      weakMagnitude: clamp01(rightGripPct),
      leftTrigger: clamp01(leftTrigPct),
      rightTrigger: clamp01(rightTrigPct),
    });
    void p.catch(() => {
      onError?.();
    });
    return true;
  } catch {
    onError?.();
    return false;
  }
}

export async function stopTriggerRumble(slotIndex: number): Promise<void> {
  const act = getActuatorForSlot(slotIndex);
  if (!act) return;
  try {
    if (act.reset) {
      await act.reset();
    } else if (act.playEffect) {
      await act.playEffect("trigger-rumble", {
        startDelay: 0,
        duration: 20,
        strongMagnitude: 0,
        weakMagnitude: 0,
        leftTrigger: 0,
        rightTrigger: 0,
      });
    }
  } catch {
    // ignore
  }
}
