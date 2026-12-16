import { resolve } from "node:path";
import { defineConfig } from "vite";
// @ts-expect-error Local build plugin is JavaScript.
import localize from "./tools/localize.mjs";
import react from "@vitejs/plugin-react";

const workshopProxy = {
  "/cf-workshop": {
    target: "https://api.voltgeist.app",
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/cf-workshop/, ""),
  },
};

export default defineConfig({
  plugins: [localize(),react()],
  clearScreen: false,
  build: {
    target: "es2022",
    cssCodeSplit: true,
    minify: "esbuild",
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        overlay: resolve(__dirname, "overlay.html"),
      },
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom"],
          "motion-vendor": ["framer-motion"],
          "three-vendor": ["three"],
        },
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    proxy: workshopProxy,
  },
  preview: {
    proxy: workshopProxy,
  },
});
