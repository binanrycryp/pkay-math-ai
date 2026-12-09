# Android migration — handoff (2026-12)

## What exists now
- `frontend/src-tauri/` Tauri v2 shell for the existing React app (web build untouched).
- `frontend/src/components/mobile/` bottom tab bar, bottom sheet, app bar, offline banner,
  biometric gate, mobile settings.
- `frontend/src/lib/{platform,network,settings,backButton}.ts` — the bridge layer
  (Keystore token storage, share, notifications, deep links, connectivity, persisted prefs).
- Native: `gen/android/.../SecureVault.kt` (AES-GCM via Android Keystore),
  `ShareBridge.kt` (ACTION_SEND), `MainActivity.kt` (splash → app theme, IME inset fix).
- Backend: CORS now accepts a comma-separated `ALLOWED_ORIGIN` plus the Tauri
  webview origins (`http://tauri.localhost`, `tauri://localhost`). Tests: 18 passing.

## Build / run
    cd frontend
    npm run android:dev            # hot reload on device/emulator
    npm run android:build          # signed release APK + AAB
    npm run android:build:debug    # debug APK
    ./scripts/android-check.sh     # install + launch + logcat smoke test

Env: ANDROID_HOME, NDK_HOME=…/ndk/27.2.12479018, JAVA_HOME=JDK 17.
Signing: `src-tauri/gen/android/keystore.properties` (gitignored).

## Verified (emulator, Android 15 / API 35)
Keystore round-trip, SSE chat (3 task cards, 4 KaTeX, 4 citations), layout/safe areas,
keyboard inset, back button (sheet close + root exit), share sheet, notification post,
deep link, release signature, install + launch of both debug and release APKs.

## Pending (needs a real phone)
Biometric prompt, backgrounded-answer notification, share into another app,
gesture-nav/hardware-keyboard behaviour.

## Next steps
1. Real login endpoint; then `ALLOW_DEV_TOKEN=false` + `VITE_ALLOW_DEV_AUTH=false`.
2. Point `.env.mobile` `VITE_API_BASE` at the deployed HTTPS backend.
3. Replace the test keystore with a Play App Signing upload key.
4. Add `--split-per-abi` for the store build.
