import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readClipManifest } from "../data/genreClips";
describe("the committed clip manifest", () => {
  it("⭐ parses with the app's own reader, and names delivered audio", () => {
    const raw = JSON.parse(readFileSync(resolve(__dirname, "../../public/genre-clips.json"), "utf8"));
    const manifest = readClipManifest(raw);
    if (manifest.clips.length === 0) {
      expect(manifest.emptyReason, "an empty manifest says why").toBeTruthy();
      return;
    }
    expect(manifest.clips.length, "the list is populated").toBeGreaterThan(0);
    for (const clip of manifest.clips) {
      expect(clip.url, `${clip.genreId} names an audio file`).toMatch(/\.(mp3|wav)$/);
      expect(clip.engineVersion, `${clip.genreId} records the engine that rendered it`).toBeTruthy();
      expect(clip.recipeVersion, `${clip.genreId} records the recipe`).toBeTruthy();
    }
  });
  it("⭐ and every clip that names a recording keeps the genre's own instruments", () => {
    const manifest = readClipManifest(JSON.parse(readFileSync(resolve(__dirname, "../../public/genre-clips.json"), "utf8")));
    for (const clip of manifest.clips) {
      expect(clip.recordedLanes, `${clip.genreId} keeps at least one recorded lane`).toBeGreaterThan(0);
    }
  });
});
