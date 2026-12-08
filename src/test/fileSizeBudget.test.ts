import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
type Sizes = {
  files: number;
  atLeast600: number;
  atLeast800: number;
  atLeast1000: number;
  atLeast1500: number;
  atLeast2000: number;
  largest: Array<{ path: string; lines: number }>;
};
const CAPS: Record<string, number> = { atLeast600: 54, atLeast800: 31, atLeast1000: 25, atLeast1500: 14, atLeast2000: 7 };
const FILE_CAPS: Record<string, number> = {
  "src/audio/AudioEngine.ts": 3416,
  "src/audio/WavExporter.ts": 2613,
  "src/views/GalaxyView.tsx": 2356,
  "src/audio/PolySynth.ts": 1949,
  "src/audio/DrumKitModels.ts": 1925,
  "src/views/CompareView.tsx": 1887,
  "src/components/help/HelpCenterModal.tsx": 1687,
  "mcp/render/worker.ts": 1672,
  "mcp/registryGs1.ts": 649,
  "src/views/ChordProgressionsView.tsx": 1559,
};
function measure(): Sizes {
  const out = execFileSync("node", ["scripts/check_file_sizes.mjs"], { encoding: "utf8" });
  return JSON.parse(out) as Sizes;
}
describe("production source sizes", () => {
  it("⭐ every bucket stays at or under its measured count", () => {
    const m = measure();
    const got: Record<string, boolean> = {};
    for (const [k, cap] of Object.entries(CAPS)) got[k] = (m as unknown as Record<string, number>)[k] <= cap;
    expect(got).toEqual(Object.fromEntries(Object.keys(CAPS).map((k) => [k, true])));
  }, 60000);
  it("⭐ and no pinned file has grown", () => {
    const m = measure();
    const grown = m.largest
      .filter((r) => FILE_CAPS[r.path] !== undefined && r.lines > FILE_CAPS[r.path])
      .map((r) => `${r.path}: ${r.lines} > ${FILE_CAPS[r.path]}`);
    expect({ grown }).toEqual({ grown: [] });
  }, 60000);
  it("⭐ still measures at all, so a silent failure cannot pass", () => {
    const m = measure();
    expect({ files: m.files > 300, largest: m.largest.length === 12 }).toEqual({ files: true, largest: true });
  }, 60000);
});
