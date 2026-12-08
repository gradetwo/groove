import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserUnavailableMessage, renderAudio, stopRenderer } from "../../mcp/render/worker";
import type { SequencerPattern } from "../types/genre";
const STEPS = 16;
const pattern: SequencerPattern = {
  genre_id: "chicago-house",
  bpm: 120,
  swing: 0,
  scale: "C minor",
  totalSteps: STEPS,
  tracks: [
    {
      track_id: "kick",
      name: "Kick",
      instrument: "drum",
      steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      velocity: new Array(STEPS).fill(110),
      pitch: new Array(STEPS).fill(0),
      gate: new Array(STEPS).fill(0.8),
      volume: 0.9,
      pan: 0,
      mute: false,
      solo: false,
    },
  ],
};
describe("the default (browser) render path with no browser installed", () => {
  const savedBrowsersPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const savedNoBrowser = process.env.GROOVE_MCP_NO_BROWSER;
  beforeEach(() => {
    process.env.PLAYWRIGHT_BROWSERS_PATH = "/nonexistent-playwright-for-the-mcp-criterion";
    delete process.env.GROOVE_MCP_NO_BROWSER;
  });
  afterEach(async () => {
    if (savedBrowsersPath === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    else process.env.PLAYWRIGHT_BROWSERS_PATH = savedBrowsersPath;
    if (savedNoBrowser !== undefined) process.env.GROOVE_MCP_NO_BROWSER = savedNoBrowser;
    await stopRenderer();
  });
  it("refuses in seconds, names the install command and the Node-host alternative, and substitutes neither engine", async () => {
    const startedAt = Date.now();
    let message = "";
    try {
      await renderAudio(pattern, { format: "wav", bars: 1 });
    } catch (error) {
      message = (error as Error).message;
    }
    const elapsedMs = Date.now() - startedAt;
    expect(message, "the default path must refuse rather than hang or return a silent render").not.toBe("");
    expect(elapsedMs, `the refusal took ${elapsedMs} ms; a missing browser must be reported, not waited on`).toBeLessThan(60_000);
    expect(message).toContain("npx playwright install --with-deps chromium");
    expect(message).toContain("npm ci");
    expect(message).toContain("headless: true");
    expect(message, "Playwright's own pnpm advice must not be the advice a caller receives").not.toMatch(/pnpm exec/);
    expect(message).toContain("No headless render was started instead");
  }, 120_000);
  it("has a sentence that names the browser, the install command and the flag, for a reason other than a missing executable", () => {
    const message = browserUnavailableMessage(new Error("Target closed"));
    expect(message).toContain("Vite + Chromium");
    expect(message).toContain("npx playwright install --with-deps chromium");
    expect(message).toContain("npm ci");
    expect(message).toContain("headless: true");
    expect(message).toContain("No headless render was started instead");
    expect(message).toContain("Target closed");
  });
});
