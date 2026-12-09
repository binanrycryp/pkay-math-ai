import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * One config, two targets:
 *  - browser: `vite` / `vite build` behind the dev proxy, exactly as before
 *  - Tauri (Android): relative asset URLs (`base: "./"`) served from
 *    `http://tauri.localhost`, compiled for the Android System WebView
 */
export default defineConfig(({ mode }) => {
  const isTauriBuild = process.env.TAURI_ENV_PLATFORM !== undefined || mode === "mobile";

  return {
    // Assets must be resolvable from the `tauri://localhost` root.
    base: isTauriBuild ? "./" : "/",
    plugins: [react(), tailwindcss()],
    build: {
      // Android 7+ System WebView (Chrome 100+) — no need to ship ES5 helpers.
      target: isTauriBuild ? "chrome100" : "es2020",
      cssCodeSplit: true,
      sourcemap: false,
      minify: isTauriBuild ? "esbuild" : "esbuild",
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        output: {
          // React stays in the first payload; KaTeX/markdown only arrive with the
          // lazily imported conversation view.
          manualChunks(id) {
            if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) {
              return "react";
            }
            if (id.includes("node_modules/lucide-react")) return "icons";
            return undefined;
          },
        },
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      watch: {
        // The Tauri/Android build copies multi-hundred-MB .so files into
        // src-tauri/gen; watching them locks the files and crashes the watcher.
        ignored: ["**/src-tauri/**", "**/.logs/**"],
      },
      // `tauri android dev --host` needs the dev server on the LAN
      host: process.env.TAURI_DEV_HOST ?? false,
      proxy: {
        "/api": {
          target: "http://127.0.0.1:8080",
          changeOrigin: true,
        },
      },
    },
    // Tauri prints the dev server URL it expects; keep the overlay quiet there.
    clearScreen: false,
  };
});
