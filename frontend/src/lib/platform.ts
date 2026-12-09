/**
 * Platform bridge.
 *
 * One module decides whether the app is running in a browser or inside the Tauri
 * Android shell, and exposes the few capabilities that differ (secure token
 * storage, share sheet, clipboard, notifications, files, biometrics, deep links).
 *
 * Everything Tauri-specific is imported lazily, so the web bundle never pays for
 * the native plugins and a browser build keeps working untouched.
 */

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const isAndroid = (): boolean =>
  isTauri() && /Android/i.test(navigator.userAgent);

type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

let invokePromise: Promise<InvokeFn> | null = null;

/** Lazily resolved `invoke`; throws in a plain browser. */
async function getInvoke(): Promise<InvokeFn> {
  if (!isTauri()) throw new Error("native bridge unavailable");
  if (!invokePromise) {
    invokePromise = import("@tauri-apps/api/core").then((m) => m.invoke as InvokeFn);
  }
  return invokePromise;
}

async function safeInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  try {
    const invoke = await getInvoke();
    return await invoke<T>(cmd, args);
  } catch (err) {
    if (import.meta.env.DEV) console.warn(`[native] ${cmd} failed`, err);
    return null;
  }
}

/* ----------------------------------------------------------------- API origin */

const API_BASE_KEY = "pkay-api-base";
const defaultBase = (import.meta.env.VITE_API_BASE ?? "").replace(/\/+$/, "");
let apiBase = defaultBase;

if (typeof localStorage !== "undefined") {
  const stored = localStorage.getItem(API_BASE_KEY);
  if (stored !== null) apiBase = stored.replace(/\/+$/, "");
}

/** Absolute URL for a backend path; relative in the browser so the Vite proxy works. */
export function apiUrl(path: string): string {
  return `${apiBase}${path}`;
}

export function getApiBase(): string {
  return apiBase;
}

export function setApiBase(value: string): void {
  const clean = value.trim().replace(/\/+$/, "");
  apiBase = clean;
  if (typeof localStorage !== "undefined") {
    if (clean) localStorage.setItem(API_BASE_KEY, clean);
    else localStorage.removeItem(API_BASE_KEY);
  }
}

export function defaultApiBase(): string {
  return defaultBase;
}

/* ------------------------------------------------------------- secure token */

const TOKEN_KEY = "session-token";

function webTokenRead(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function webTokenWrite(value: string | null): void {
  try {
    if (value === null) sessionStorage.removeItem(TOKEN_KEY);
    else sessionStorage.setItem(TOKEN_KEY, value);
  } catch {
    /* private mode */
  }
}

/** Reads the session token: Android Keystore in the app, sessionStorage on the web. */
export async function readToken(): Promise<string | null> {
  if (isTauri()) {
    const value = await safeInvoke<string | null>("secure_store_get", { key: TOKEN_KEY });
    return value ?? null;
  }
  return webTokenRead();
}

export async function writeToken(token: string): Promise<void> {
  if (isTauri()) {
    await safeInvoke("secure_store_set", { key: TOKEN_KEY, value: token });
    return;
  }
  webTokenWrite(token);
}

export async function clearStoredToken(): Promise<void> {
  if (isTauri()) {
    await safeInvoke("secure_store_delete", { key: TOKEN_KEY });
    return;
  }
  webTokenWrite(null);
}

/* ----------------------------------------------------------------- clipboard */

export async function copyText(text: string): Promise<boolean> {
  if (isTauri()) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeText(text);
    return true;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/* --------------------------------------------------------------------- share */

export async function shareText(text: string, title = "Pkay Math AI"): Promise<boolean> {
  if (isTauri()) {
    const ok = await safeInvoke("share_text", { text, title });
    return ok !== null;
  }
  if (typeof navigator !== "undefined" && "share" in navigator) {
    try {
      await navigator.share({ text, title });
      return true;
    } catch {
      return false;
    }
  }
  return copyText(text);
}

/* ------------------------------------------------------------- notifications */

export async function canNotify(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const { isPermissionGranted, requestPermission } = await import(
      "@tauri-apps/plugin-notification"
    );
    if (await isPermissionGranted()) return true;
    return (await requestPermission()) === "granted";
  } catch {
    return false;
  }
}

export async function notify(title: string, body: string): Promise<void> {
  if (!isTauri()) return;
  try {
    const { isPermissionGranted, requestPermission, sendNotification } = await import(
      "@tauri-apps/plugin-notification"
    );
    let granted = await isPermissionGranted();
    if (!granted) granted = (await requestPermission()) === "granted";
    if (!granted) return;
    sendNotification({ title, body });
  } catch {
    /* notifications are best-effort */
  }
}

/* --------------------------------------------------------------- biometrics */

export interface BiometricStatus {
  available: boolean;
  enrolled: boolean;
}

export async function biometricStatus(): Promise<BiometricStatus> {
  if (!isTauri()) return { available: false, enrolled: false };
  try {
    const { checkStatus } = await import("@tauri-apps/plugin-biometric");
    const status = await checkStatus();
    return { available: Boolean(status.isAvailable), enrolled: Boolean(status.isAvailable) };
  } catch {
    return { available: false, enrolled: false };
  }
}

export async function authenticate(reason: string): Promise<boolean> {
  if (!isTauri()) return true;
  try {
    const { authenticate: authenticateNative } = await import("@tauri-apps/plugin-biometric");
    await authenticateNative(reason, {
      title: "Pkay Math AI",
      cancelTitle: "បោះបង់",
      allowDeviceCredential: true,
    });
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------- files */

/**
 * Hands text to the OS. On Android there is no reliable download directory for a
 * WebView, so the file goes to the app cache and the system share sheet opens,
 * which is how Android users expect to save or send a document.
 */
export async function exportTextFile(
  filename: string,
  contents: string,
  mime = "text/markdown",
): Promise<boolean> {
  if (!isTauri()) {
    const blob = new Blob([contents], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    return true;
  }
  try {
    const { writeTextFile, BaseDirectory } = await import("@tauri-apps/plugin-fs");
    await writeTextFile(filename, contents, { baseDir: BaseDirectory.AppCache });
    await shareText(`ឯកសារ ${filename} ត្រូវបានរក្សាទុកក្នុងកម្មវិធី។`, filename);
    return true;
  } catch {
    return false;
  }
}

export interface PickedFile {
  name: string;
  text: string;
}

/** Opens the native document picker and reads a small text file. */
export async function pickTextFile(maxBytes = 256 * 1024): Promise<PickedFile | null> {
  if (!isTauri()) return null;
  try {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    const selected = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Text", extensions: ["txt", "md", "json", "csv"] }],
    });
    if (!selected || Array.isArray(selected)) return null;
    const text = await readTextFile(selected);
    if (text.length > maxBytes) return null;
    return { name: selected.split(/[\\/]/).pop() ?? "file.txt", text };
  } catch {
    return null;
  }
}

/* --------------------------------------------------------------- deep links */

export interface DeepLinkHandlers {
  onConversation: (id: string) => void;
  onNewChat: () => void;
}

/**
 * `pkaymath://chat/<id>` opens a conversation, `pkaymath://new` clears the screen.
 * Unknown links are ignored rather than navigated to.
 */
export async function listenDeepLinks(handlers: DeepLinkHandlers): Promise<() => void> {
  if (!isTauri()) return () => {};
  try {
    const { onOpenUrl } = await import("@tauri-apps/plugin-deep-link");
    const unlisten = await onOpenUrl((urls) => {
      for (const raw of urls) {
        let parsed: URL;
        try {
          parsed = new URL(raw);
        } catch {
          continue;
        }
        if (parsed.protocol !== "pkaymath:") continue;
        const host = parsed.hostname || parsed.pathname.replace(/^\/+/, "").split("/")[0];
        const segments = parsed.pathname.split("/").filter(Boolean);
        const id = host === "chat" ? segments[0] : segments[1];
        if ((host === "chat" || segments[0] === "chat") && id) handlers.onConversation(id);
        else if (host === "new" || segments[0] === "new") handlers.onNewChat();
      }
    });
    return unlisten;
  } catch {
    return () => {};
  }
}

/* --------------------------------------------------------------- app info */

export interface NativeAppInfo {
  version: string;
  identifier: string;
  platform: string;
  secure_storage: string;
}

export async function appInfo(): Promise<NativeAppInfo | null> {
  return safeInvoke<NativeAppInfo>("app_info");
}
