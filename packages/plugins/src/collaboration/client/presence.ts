import type { CollabSelection } from "../types.js";
import type { CollabCore } from "./state.js";
import type { Outbound } from "./types.js";

export interface PresenceCtx extends CollabCore {
  send(message: Outbound): void;
}

// Caret/selection and activity presence: throttled broadcast, idle marking.
export function createPresence(ctx: PresenceCtx) {
  const { env, state, send } = ctx;
  const { editor, throttleMs, now } = env;

  function currentSelection(): CollabSelection | null {
    const sel = editor.getState().selection;
    return sel && sel.type === "text" ? { anchor: sel.anchor, focus: sel.focus } : null;
  }

  function sendPresence(force = false): void {
    if (state.status !== "connected") return;
    const msg = { t: "presence" as const, user: state.user, selection: currentSelection(), status: state.localStatus, synced: true };
    const json = JSON.stringify(msg);
    if (!force && json === state.lastPresenceJson) return;
    state.lastPresenceJson = json;
    send(msg);
  }

  function schedulePresence(): void {
    if (throttleMs <= 0) return sendPresence();
    if (state.presenceTimer) return;
    state.presenceTimer = setTimeout(() => {
      state.presenceTimer = null;
      sendPresence();
    }, throttleMs);
  }

  function markActive(): void {
    state.lastActive = now();
    if (state.localStatus === "idle") {
      state.localStatus = "active";
      sendPresence();
    }
  }

  return { sendPresence, schedulePresence, markActive };
}
