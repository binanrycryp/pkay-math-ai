/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Absolute HTTPS origin of the Rust backend (empty in the browser: Vite proxies /api). */
  readonly VITE_API_BASE?: string;
  /** Set to "false" to compile the dev-token bootstrap out of a release build. */
  readonly VITE_ALLOW_DEV_AUTH?: string;
  readonly DEV: boolean;
  readonly PROD: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
