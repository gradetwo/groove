import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const budget = JSON.parse(readFileSync("mcp/render/budget.json", "utf8")) as {
  measured: {
    fullRateRatio: number;
    oneBarAudioSec: number;
    oneBarWallSec: [number, number];
    eightBarAudioSec: number;
    eightBarWallSec: [number, number];
    previewAudioSec: number;
    previewWallSec: number;
  };
  provenance: string;
};
const profile = readFileSync("docs/RENDER_PROFILE.md", "utf8");
describe("render cost provenance", () => {
  it("quotes numbers the profile document actually contains", () => {
    const m = budget.measured;
    const want = [
      String(m.oneBarAudioSec),
      String(m.oneBarWallSec[0]),
      String(m.oneBarWallSec[1]),
      String(m.eightBarAudioSec),
      String(m.eightBarWallSec[0]),
      String(m.eightBarWallSec[1]),
    ];
    const missing = want.filter((n) => !profile.includes(n));
    expect(missing, `budget.json quotes costs the profile no longer states: ${missing.join(", ")}`).toEqual([]);
  });
  it("keeps the command that reproduces them", () => {
    expect(profile).toContain("profile_offline_render.mjs");
    expect(budget.provenance.length).toBeGreaterThan(40);
  });
});
