import { defineConfig } from "vite";
export default defineConfig({
  root: "apps/web",
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    port: 5193,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:3193" },
  },
});
