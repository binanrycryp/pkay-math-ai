/**
 * Android hardware back button.
 *
 * Tauri only routes a back press to JavaScript while a listener is registered;
 * with none, the platform default runs (leave the app). So handlers are pushed
 * onto a stack *only* while something can consume the press — an open sheet, a
 * dialog, an open conversation — and the listener is removed again at the root,
 * which keeps "back exits the app" working exactly like a native app.
 */
import { useEffect } from "react";
import { isTauri } from "./platform";

type Handler = () => void;

const stack: Handler[] = [];
let unlisten: (() => void) | null = null;
let registering = false;

async function sync(): Promise<void> {
  if (!isTauri()) return;

  if (stack.length > 0 && !unlisten && !registering) {
    registering = true;
    try {
      const { onBackButtonPress } = await import("@tauri-apps/api/app");
      const listener = await onBackButtonPress(() => {
        const top = stack[stack.length - 1];
        if (top) top();
      });
      const off = () => {
        void listener.unregister().catch(() => {});
      };
      if (stack.length > 0) unlisten = off;
      else off();
    } catch (err) {
      if (import.meta.env.DEV) console.warn("[back] listener unavailable", err);
    } finally {
      registering = false;
    }
  } else if (stack.length === 0 && unlisten) {
    const off = unlisten;
    unlisten = null;
    off();
  }
}

/** Claims the back button while `active` is true. */
export function useBackHandler(active: boolean, handler: () => void): void {
  useEffect(() => {
    if (!active) return;
    const entry: Handler = () => handler();
    stack.push(entry);
    void sync();
    return () => {
      const index = stack.lastIndexOf(entry);
      if (index >= 0) stack.splice(index, 1);
      void sync();
    };
  }, [active, handler]);
}
