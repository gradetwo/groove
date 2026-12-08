import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
const RENDER_CODES = ["skipped-lanes", "no-recordings", "length-out-of-range", "silent-clip", "duration-unmeasured", "ffmpeg-failed", "health-audit-failed"];
describe("the clip manifest's warnings", () => {
  const manifest = JSON.parse(readFileSync(resolve(__dirname, "../../public/genre-clips.json"), "utf8")) as { clips: Array<{ genreId: string; warnings?: Array<{ code: string; detail: string }> }>; };
  it("⭐ every code is one this project can look up, and every detail says something", () => {
    const known = (code: string): boolean => RENDER_CODES.includes(code) || code.startsWith("health:");
    const tally: Record<string, number> = {};
    for (const clip of manifest.clips) {
      for (const warning of clip.warnings ?? []) {
        tally[warning.code] = (tally[warning.code] ?? 0) + 1;
        expect(known(warning.code), `${clip.genreId} carries the unknown warning code "${warning.code}"`).toBe(true);
        expect(warning.detail.length, `${clip.genreId}/${warning.code} explains itself`).toBeGreaterThan(10);
      }
    }
    console.log("clip warning tally:", JSON.stringify(tally));
  });
  it("⭐ the musical audit is wired, and reads the same health module the test suite proves", () => {
    const step = resolve(__dirname, "../../scripts/audit_clip_health.mts");
    expect(existsSync(step), "the health step exists").toBe(true);
    const source = readFileSync(step, "utf8");
    expect(source, "it uses the proven checker").toContain("patternHealth");
    expect(source, "and asks for the genre's own content, as the clips were rendered").toContain("withGenreNotes: true");
  });
});
describe("the manifest's musical summary", () => {
  it("⭐ agrees with the clips, code by code", () => {
    const manifest = JSON.parse(readFileSync(resolve(__dirname, "../../public/genre-clips.json"), "utf8")) as { clips: Array<{ genreId: string; warnings?: Array<{ code: string }> }>; health?: { audited: number; withFindings: number; tally: Record<string, number> }; };
    const healthCodes = manifest.clips.flatMap((clip) =>
      (clip.warnings ?? []).filter((warning) => warning.code.startsWith("health:")).map((warning) => warning.code.slice("health:".length))
    );
    if (!manifest.health) {
      expect(healthCodes, "a manifest without a summary carries no health findings either").toEqual([]);
      return;
    }
    const derived: Record<string, number> = {};
    for (const code of healthCodes) derived[code] = (derived[code] ?? 0) + 1;
    expect(manifest.health.tally, "the tally matches the clips").toEqual(derived);
    const clipsWithFindings = new Set(
      manifest.clips.filter((clip) => (clip.warnings ?? []).some((warning) => warning.code.startsWith("health:"))).map((clip) => clip.genreId)
    );
    expect(manifest.health.withFindings, "and the count of clips with findings matches").toBe(clipsWithFindings.size);
  });
});
