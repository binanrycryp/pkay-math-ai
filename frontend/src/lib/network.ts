/**
 * Connectivity + lifecycle signals.
 *
 * `navigator.onLine` is the only reliable signal inside an Android WebView, so it
 * is the base; `markRequestFailed`/`markRequestOk` let the API layer correct it
 * when the radio claims "online" but the request still fails (captive portals,
 * dead backend, sleeping laptop).
 */
import { useEffect, useState } from "react";

type Listener = (online: boolean) => void;

let online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
const listeners = new Set<Listener>();

function set(next: boolean) {
  if (next === online) return;
  online = next;
  for (const listener of listeners) listener(online);
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => set(true));
  window.addEventListener("offline", () => set(false));
}

export function isOnline(): boolean {
  return online;
}

export function markRequestOk(): void {
  set(true);
}

export function markRequestFailed(): void {
  if (typeof navigator !== "undefined" && navigator.onLine === false) set(false);
}

/** True when the failure looks like a transport problem rather than an HTTP error. */
export function isTransportError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "AbortError") return false;
  return (
    err.name === "TypeError" ||
    /network|fetch|failed|load failed|offline/i.test(err.message)
  );
}

export function useNetworkStatus(): boolean {
  const [state, setState] = useState(online);
  useEffect(() => {
    listeners.add(setState);
    setState(online);
    return () => {
      listeners.delete(setState);
    };
  }, []);
  return state;
}
