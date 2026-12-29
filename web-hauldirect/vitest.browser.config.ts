import path from "path";

import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    include: ["src/**/*.browser.{test,spec}.{ts,tsx}"],
    browser: {
      enabled: true,
      screenshotFailures: false,
      headless: true,
      provider: playwright(process.env.HD_BROWSER_EXECUTABLE ? {launchOptions:{executablePath:process.env.HD_BROWSER_EXECUTABLE,args:["--no-sandbox"]}} : {}),
      instances: [{ browser: "chromium" }],
    },
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
});
