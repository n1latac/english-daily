/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base: the build works from any sub-folder (GitHub Pages /repo-name/).
export default defineConfig({
  base: "./",
  plugins: [react()],
  // the content library lives in /content at the repo root, next to app/
  server: { fs: { allow: [".."] } },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
