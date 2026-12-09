/**
 * Persisted preferences.
 *
 * Inside the app these live in the Tauri store (a JSON file in the app's private
 * data directory); in a browser they fall back to localStorage. Nothing secret is
 * ever written here — tokens go through `platform.readToken` / Keystore.
 */
import { useCallback, useEffect, useState } from "react";
import { defaultApiBase, getApiBase, isTauri, setApiBase } from "./platform";

export interface Settings {
  model: string;
  apiBase: string;
  biometricLock: boolean;
  notifyOnFinish: boolean;
}

const STORE_FILE = "settings.json";

function defaults(): Settings {
  return {
    model: "",
    apiBase: getApiBase() || defaultApiBase(),
    biometricLock: false,
    notifyOnFinish: true,
  };
}

let cache: Settings = defaults();
let loaded = false;
const listeners = new Set<(s: Settings) => void>();

async function readRaw(): Promise<Record<string, unknown> | null> {
  if (isTauri()) {
    try {
      const { load } = await import("@tauri-apps/plugin-store");
      const store = await load(STORE_FILE, { autoSave: false });
      const entries = await store.entries();
      return Object.fromEntries(entries) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  try {
    const raw = localStorage.getItem("pkay-settings");
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function writeRaw(value: Settings): Promise<void> {
  if (isTauri()) {
    try {
      const { load } = await import("@tauri-apps/plugin-store");
      const store = await load(STORE_FILE, { autoSave: false });
      for (const [key, entry] of Object.entries(value)) await store.set(key, entry);
      await store.save();
      return;
    } catch {
      /* fall through to localStorage so the UI keeps working */
    }
  }
  try {
    localStorage.setItem("pkay-settings", JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

export async function loadSettings(): Promise<Settings> {
  if (loaded) return cache;
  const raw = await readRaw();
  cache = { ...defaults(), ...(raw as Partial<Settings> | null) };
  loaded = true;
  if (cache.apiBase) setApiBase(cache.apiBase);
  return cache;
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  cache = { ...cache, ...patch };
  if (patch.apiBase !== undefined) setApiBase(patch.apiBase);
  for (const listener of listeners) listener(cache);
  await writeRaw(cache);
  return cache;
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => Promise<Settings>] {
  const [state, setState] = useState<Settings>(cache);

  useEffect(() => {
    listeners.add(setState);
    let alive = true;
    void loadSettings().then((s) => {
      if (alive) setState(s);
    });
    return () => {
      alive = false;
      listeners.delete(setState);
    };
  }, []);

  const update = useCallback(async (patch: Partial<Settings>) => saveSettings(patch), []);
  return [state, update];
}
