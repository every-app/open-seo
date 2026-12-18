import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import original from "./playwright.config";

const baseURL = "http://127.0.0.1:3101";

function performanceStateDir() {
  // Keep local migrations reusable. In CI, keep D1 and trace journal
  // flushes off the runner's disk while timing the browser.
  if (!process.env.CI || !existsSync("/dev/shm"))
    return ".wrangler/performance";
  const dir = mkdtempSync("/dev/shm/openseo-perf-");
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export default defineConfig({
  ...original,
  testMatch: [
    "keyword-performance.spec.ts",
    "paid-search.perf.ts",
    "domain-overview-filters.perf.spec.ts",
    "feature-loading.perf.ts",
  ],
  // Video and tracing add work to each frame we measure.
  use: {
    ...original.use,
    baseURL,
    channel: undefined,
    video: "off",
    trace: "off",
  },
  webServer: {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240_000,
    // Only the generated preview Worker gets these local bindings. Keep
    // provider credentials and the developer's own D1 state out of the run.
    command: [
      'pnpm db:migrate:local --persist-to "$OPENSEO_PERF_STATE"',
      "pnpm exec vite build",
      // The setup dialog only checks presence. All search calls use fixtures.
      "printf 'AUTH_MODE=local_noauth\\nDATAFORSEO_API_KEY=fixture-only\\n' > dist/server/.dev.vars",
      "echo > dist/open_seo_audit/.dev.vars",
      "pnpm exec vite preview --host 127.0.0.1 --port 3101 --strictPort",
    ].join(" && "),
    env: {
      AUTH_MODE: "local_noauth",
      VITE_E2E_DOMAIN_FIXTURES: "1",
      VITE_E2E_KEYWORD_FIXTURES: "1",
      VITE_SHOW_DEVTOOLS: "false",
      AUDIT_BROWSER_RENDERING: "false",
      OPENSEO_PERF_STATE: performanceStateDir(),
    },
  },
});
