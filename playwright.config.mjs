/** Runs the page in a real browser, against the real server with an empty database of its own. */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const PORT = 8124;

export default defineConfig({
  testDir: "frontend-tests",
  testMatch: "*.spec.mjs",
  outputDir: join(tmpdir(), "cosmomate-browser"),
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // The Chrome that is there anyway, as it is on GitHub's machines too.
    channel: "chrome",
    locale: "zh-TW",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run build && cd backend && uv run python -m app",
    port: PORT,
    env: {
      PORT: String(PORT),
      DATABASE_PATH: join(mkdtempSync(join(tmpdir(), "cosmomate-")), "test.db"),
      DEMO_DATA: "1",
    },
  },
});
