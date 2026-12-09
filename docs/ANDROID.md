# Android app — React + Tauri v2 + Rust

The web app is now shippable as a native Android app. Nothing was rebuilt from
scratch: the same React screens, the same `lib/api.ts`, the same Rust backend.

```
frontend/                 React 19 + Vite + Tailwind v4 (web AND app UI)
frontend/src-tauri/       Tauri v2 shell
  src/lib.rs              plugin registration, commands, lifecycle
  src/secure.rs           Keystore-backed secure storage (JNI -> Kotlin)
  src/share.rs            native share sheet (JNI -> Kotlin)
  gen/android/            Gradle project (manifest, themes, Kotlin bridges)
backend/                  unchanged Axum API (one CORS change, see below)
```

## How the pieces fit

| Layer | What it does |
|---|---|
| React UI | All screens, state, SSE parsing, KaTeX, tools. Shared 1:1 with the web build. |
| Tauri v2 runtime | Serves the built assets from `http://tauri.localhost` into the Android System WebView, exposes IPC. |
| Rust native layer | Commands: `secure_store_{set,get,delete,clear}`, `share_text`, `app_info`. Plugin-backed: store, clipboard, notifications, deep links, fs, dialog, opener, biometric. |
| Rust backend | Untouched API surface: JWT auth, rate limits, RAG, tools, SSE. The app talks to it over HTTPS/WSS only — the server is **not** embedded in the APK. |

The backend stays a separate deployment. The APK contains no database
credentials, no model key and no admin token — only the public API origin.

## Prerequisites

| Tool | Version used |
|---|---|
| JDK | 17 (Android Gradle Plugin requires 17+) |
| Android SDK Platform | 35/36 (`sdkmanager "platforms;android-36"`) |
| Build-Tools | 35.0.0 / 36.0.0 |
| NDK | 27.2.12479018 |
| Rust | 1.92+ with `aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android` |
| Node | 22+ |

```bash
# one-time
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
export ANDROID_HOME="$HOME/AppData/Local/Android/Sdk"     # Git Bash on Windows
export NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"
export JAVA_HOME="/c/Program Files/Microsoft/jdk-17.0.20.101-hotspot"
cd frontend && npm install
npx tauri android init        # already committed; only needed on a fresh clone
```

## Development

```bash
# 1. backend (real device reaches it over the LAN)
cd backend
APP_BIND=0.0.0.0:8080 ALLOWED_ORIGIN="http://localhost:5173" cargo run

# 2. app on a USB device / emulator with USB debugging on
cd frontend
npm run android:dev            # tauri android dev  (defaults to the local emulator)
npm run android:dev:device     # tauri android dev --host --device (LAN IP, physical phone)
```

`tauri android dev` starts Vite, compiles the Rust lib for the device ABI,
installs the debug APK and attaches hot-reload to the WebView. `--host` binds Vite
to the LAN so a phone can load the dev bundle; `/api` is then proxied by Vite to
`127.0.0.1:8080` on your machine, so no extra configuration is needed.

Debug builds allow cleartext HTTP (emulator `10.0.2.2`, LAN IPs). Release builds
do not — see *Security*.

## Builds

```bash
cd frontend
npm run android:build:debug    # debug APK            -> gen/android/app/build/outputs/apk/
npm run android:build          # release APK + AAB    -> gen/android/app/build/outputs/{apk,bundle}/

# single ABI, faster iteration
npx tauri android build --debug --target aarch64 --apk
npx tauri android build --target aarch64 --apk
npx tauri android build --aab --target aarch64

# install what you just built
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk
```

Release signing reads `frontend/src-tauri/gen/android/keystore.properties`
(gitignored):

```properties
storeFile=keystore/pkay-release.jks
storePassword=…
keyAlias=pkay
keyPassword=…
```

A project-local keystore is generated at `gen/android/keystore/pkay-release.jks`
for testing. For the Play Store, generate your own keystore, keep it outside the
repository and never lose it (Play App Signing upload key).

## Mobile UI

Desktop keeps the rail + contextual panel. Phones get a different shell:

- **App bar** inside the status-bar safe area: brand mark, thread title, new chat.
- **Bottom navigation** (4 destinations, 56 px, gesture-bar inset): chat, library,
  history, settings.
- **Bottom sheet** for library/history/settings instead of the desktop drawer.
- **Composer** docked above the tab bar, 16 px dock + safe area, textarea grows to
  220 px, Enter sends.
- **Keyboard**: Android 15+ keeps apps edge-to-edge and no longer resizes the
  window for the IME, so `adjustResize` alone leaves the composer under the
  keyboard. `MainActivity.onWebViewCreate` pads the content frame by the IME
  inset instead (padding a WebView is ignored, padding its container is not), so
  the web layout loses exactly the height the keyboard covers.
- **Android back**: closes the canvas → search → sheet → returns to the home
  screen; at the root the listener is removed so the platform behaviour (leave the
  app) is preserved instead of trapping the user.
- **States**: offline banner + retry, inline transport errors in Khmer, skeletons
  while the markdown/KaTeX chunk loads, empty state with suggestions.
- **Theme**: same six-tone palette (`#202123 / #343541 / #40414F / #ECECEC /
  #B4B4B4 / #3B82F6`), dark navigation/status bars, brand splash screen.

## Native features

| Feature | Implementation |
|---|---|
| Secure token storage | AES-256-GCM key in Android Keystore, ciphertext in SharedPreferences (`SecureVault.kt`), exposed as Rust commands |
| Share | `ACTION_SEND` chooser (`ShareBridge.kt`) via `share_text` |
| Notifications | `tauri-plugin-notification`; permission requested on first use; fires when an answer lands while the app is backgrounded |
| Connectivity | `navigator.onLine` + transport failures fed into `lib/network.ts`, drives the offline banner |
| Deep links | `pkaymath://chat/<id>`, `pkaymath://new` (`tauri-plugin-deep-link` + manifest intent-filter) |
| Clipboard | `tauri-plugin-clipboard-manager` (copy answer) |
| Files | `tauri-plugin-fs` + `dialog`: export a conversation to app cache + share sheet, import small text files |
| Biometrics | `tauri-plugin-biometric` app-lock in Settings |
| Lifecycle | refresh health/history on resume (`visibilitychange`/`focus`) |
| Splash + icon | `res/drawable/launch_screen.xml` + `tauri icon` mipmaps |

## Security notes

- **No secrets in the APK.** The only build-time value is the public API origin
  (`.env.mobile → VITE_API_BASE`).
- **Token at rest**: encrypted with an Android Keystore key (`setUserAuthenticationRequired(false)`,
  not exportable). Copied app data is unreadable; clearing app data destroys the key.
- **Backups disabled** (`allowBackup=false`, `data_extraction_rules.xml` excludes
  every domain) so ciphertext never leaves the device.
- **HTTPS only** in release (`usesCleartextTraffic=false`); debug builds allow
  cleartext for local development.
- **CSP** (`src-tauri/tauri.conf.json`): `default-src 'self'`, no `eval`, no
  remote scripts, `connect-src 'self' ipc: https: wss:`, `object-src 'none'`,
  `frame-ancestors 'none'`, `freezePrototype: true`.
- **Capabilities**: one desktop set, one mobile set; only the plugins the UI uses,
  fs scoped to `$APPCACHE`/`$APPDATA`, opener limited to URLs.
- **Command input validation**: `secure_store_*` rejects keys outside
  `[A-Za-z0-9._-]{1,64}`, values over 8 KiB, and share payloads over 16 KiB.
- **Logging**: `tauri-plugin-log` is compiled in debug only; release builds write
  nothing to logcat.
- **Rust panics** use `panic = "abort"` in release; 1:1 with the existing
  backend auth (JWT + per-user rate limits + ownership checks).

### Known limitation

Session bootstrap still uses `POST /api/auth/dev-token` because the backend has no
login flow yet. Set `ALLOW_DEV_TOKEN=false` server-side and add a real login
endpoint before shipping to the Play Store; the app surfaces auth failures in the
UI and never retries in a loop.

## Performance

- Initial JS: `react` (~345 kB raw / 106 kB gzip) + app shell (~54 kB raw / 15 kB
  gzip). KaTeX + react-markdown are split into the lazily imported `Conversation`
  chunk; the canvas and search dialog are lazy too.
- Icons shipped as one small `icons` chunk, no icon font.
- Only three ABIs (`arm64-v8a`, `armeabi-v7a`, `x86_64`) and `--split-per-abi` is
  available for the Play Store.
- Conversation list cached for 15 s; SSE stream aborted on unmount; no polling
  timers, no background services.
- Images (logo, avatar) resized to what the UI renders — the avatar was 1 MB, now
  17 kB.

## Verification performed

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run build` (web) | pass |
| `cargo check` (desktop shell) | pass |
| `cargo test` (backend) | 18 passed (incl. 2 new CORS tests) |
| Headless UI e2e (`node scripts/e2e.mjs`) | 41/41 checks pass, incl. tab bar + sheet |
| `tauri android build --debug --target aarch64 --apk` | APK produced |
| `tauri android build --apk --aab` | signed APK 27.4 MB (4 ABIs) + AAB 15 MB |
| APK installs and launches on an Android 15 (API 35) x86_64 emulator | verified, debug + release |
| Release APK renders the home screen (palette audit, no FATAL in logcat) | verified |

### Android runtime checks (emulator, Android 15 / API 35)

Driven through `adb` plus the WebView devtools socket, so these are measurements
rather than assumptions:

| Check | Result |
|---|---|
| Cold start, WebView loads `http://tauri.localhost` | pass |
| Mobile shell renders: 4 tabs, 57 px tab bar, top bar, 49 px status-bar inset | pass |
| Composer sits above the tab bar; no horizontal overflow (`scrollWidth == innerWidth`) | pass |
| Keyboard opens → viewport 915 → 578 px, composer stays above it | pass |
| SSE chat round-trip: 3 task cards, 4 KaTeX formulas, 4 citations, no overflow | pass |
| Keystore round-trip `secure_store_set/get/delete` (JNI → `SecureVault.kt`) | pass |
| Command input validation rejects `../etc/passwd` as a key | pass |
| `app_info` reports `platform=android`, `secure_storage=android-keystore` | pass |
| Native share sheet opens (`ChooserActivityLauncher` focused) | pass |
| Notification posted (channel `default`, `pkg=fun.pkay.mathai.debug`) | pass |
| Deep link `pkaymath://new` brings the app task to the front | pass |
| Back closes the bottom sheet and keeps the app alive | pass |
| Back at the root leaves the app (no trapping) | pass |
| Debug APK `aapt2`: package `fun.pkay.mathai.debug`, minSdk 24, targetSdk 36 | pass |
| Release APK signature verifies (`apksigner verify`) | pass |

Screenshots: `docs/screenshots/android-chat.png`, `docs/screenshots/android-keyboard.png`,
`docs/screenshots/android-release.png`.

Not exercised (needs real hardware or an account): biometric prompt, the
"answer finished while backgrounded" notification, share into another app, and
behaviour on a phone with a physical keyboard/gesture navigation. Those paths are
implemented and compile but should be checked once on a device.
