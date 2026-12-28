import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  build: {
    license: { fileName: "third-party-licenses.md" },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "test-support", test: /[\\/]node_modules[\\/]@testing-library[\\/]/ },
            { name: "react", test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    // Isolated jsdom workers and real per-key input compete for CPU time
    // on shared runners. Keep the fast feedback loop on developer machines.
    ...(loadEnv("test", ".", "CI").CI === "true" ? { maxWorkers: 2, testTimeout: 20_000 } : {}),
  },
});
