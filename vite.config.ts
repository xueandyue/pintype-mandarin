import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Scale text without changing the dimensions or coordinates of game elements.
  css: { postcss: { plugins: [{
    postcssPlugin: "pintype-font-size",
    Declaration: {
      "font-size"(decl) {
        if (!decl.value.includes("--font-scale") && !decl.value.includes("--han-scale"))
          decl.value = decl.value.replace(/(\d+(?:\.\d+)?)px/g, "calc($1px * var(--font-scale, 1))");
      }
    }
  }] } },
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: "127.0.0.1", watch: { ignored: ["**/src-tauri/**"] } },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: { target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13", minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false, sourcemap: !!process.env.TAURI_ENV_DEBUG }
});
