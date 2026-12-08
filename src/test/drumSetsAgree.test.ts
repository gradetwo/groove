import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isDrumTrack } from "../utils/trackUtils";
const CANONICAL_DRUMS = ["kick", "snare", "hihat", "percussion"];
const source = (path: string) => readFileSync(path, "utf8");
describe("the drum sets", () => {
  it("does not call an audio lane a drum, through the shared classifier", () => {
    for (const track of [{ track_id: "audio", name: "Audio" }, { track_id: "audio", name: "Riser", laneId: "riser" }]) {
      expect(isDrumTrack(track, 0), JSON.stringify(track)).toBe(false);
    }
  });
  it("keeps the canonical four in every copy, so no copy can quietly lose one", () => {
    const files = ["src/utils/trackUtils.ts", "src/views/CompareView.tsx", "src/views/GenreDetailView.tsx"];
    for (const file of files) {
      const text = source(file);
      for (const id of CANONICAL_DRUMS) {
        expect(new RegExp(`"${id}"`).test(text), `${file} lost ${id}`).toBe(true);
      }
    }
  });
  it("names no audio lane in any of them — the decision, held where it is easiest to lose", () => {
    for (const file of ["src/utils/trackUtils.ts", "src/views/CompareView.tsx", "src/views/GenreDetailView.tsx"]) {
      const set = source(file).match(/DRUM_TRACK_IDS = new Set\(\[([\s\S]*?)\]\)/);
      expect(set, `${file} has no DRUM_TRACK_IDS set`).not.toBeNull();
      expect(set![1]!.includes("audio"), `${file} listed an audio lane as a drum`).toBe(false);
    }
  });
  it("records the divergence that is real, rather than pretending the copies match", () => {
    const shared = source("src/utils/trackUtils.ts").match(/DRUM_TRACK_IDS = new Set\(\[([\s\S]*?)\]\)/)![1]!;
    const view = source("src/views/CompareView.tsx").match(/DRUM_TRACK_IDS = new Set\(\[([^\]]*)\]\)/)![1]!;
    expect(shared).toContain('"perc"');
    expect(view).not.toContain('"perc"');
  });
});
