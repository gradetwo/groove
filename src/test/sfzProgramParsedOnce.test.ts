import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SampleAsset } from "../data/sampleCatalogue";
const { parseCalls } = vi.hoisted(() => ({ parseCalls: { count: 0 } }));
vi.mock("../audio/sfz/parse", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../audio/sfz/parse")>();
  return {
    ...actual,
    parseSfz: (...args: Parameters<typeof actual.parseSfz>) => {
      parseCalls.count += 1;
      return actual.parseSfz(...args);
    },
  };
});
import { createSampleLoader } from "../audio/sampleLoader";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
const fakeBuffer = (id: string) => ({ id } as unknown as AudioBuffer);
const url = (name: string) => `https://example.invalid/samples/${name}.sfz`;
const SIXTY_KEYS = Array.from({ length: 60 }, (_, index) => `<region> sample=k${40 + index}.wav lokey=${40 + index} hikey=${40 + index} pitch_keycenter=${40 + index}`).join("\n");
const KEYS: SampleAsset[] = [{ assetId: "sixty", name: "Sixty", kind: "one-shot", seconds: 1, sfz: { url: url("sixty") } }];
const otherProgram = (assetId: string) =>
  ({ assetId, name: assetId, kind: "one-shot", seconds: 1, sfz: { url: url(assetId) } }) as SampleAsset;
const TEXT_A = "<region> sample=a.wav lokey=0 hikey=127 pitch_keycenter=60";
const TEXT_B = "<region> sample=b.wav lokey=0 hikey=127 pitch_keycenter=60";
beforeEach(() => {
  parseCalls.count = 0;
});
describe("one program is parsed once, and never across assets", () => {
  it("⭐⭐ sixty notes through one program parse its text at most twice — not once per note", async () => {
    const loader = createSampleLoader(async (asset) => fakeBuffer(asset.assetId), KEYS, async () => SIXTY_KEYS);
    const resolved = [];
    for (let note = 40; note < 100; note += 1) resolved.push((await loader.loadNote("sixty", note)).samplePath);
    expect(resolved).toHaveLength(60);
    expect(new Set(resolved).size, "each note reached its own region, so this is a real sixty-note read").toBe(60);
    expect(parseCalls.count, `parseSfz ran ${parseCalls.count} time(s) for one program and sixty notes`).toBeLessThanOrEqual(2);
    expect(parseCalls.count).toBeGreaterThan(0);
  });
  it("keeps two programs apart: each asset answers from its own text, interleaved", () => {
    const first = otherProgram("first");
    const second = otherProgram("second");
    expect(resolveInstrumentNote(first, TEXT_A, 60).note?.samplePath).toBe("a.wav");
    expect(resolveInstrumentNote(second, TEXT_B, 60).note?.samplePath).toBe("b.wav");
    expect(resolveInstrumentNote(first, TEXT_A, 62).note?.samplePath).toBe("a.wav");
    expect(resolveInstrumentNote(second, TEXT_B, 62).note?.samplePath).toBe("b.wav");
  });
  it("does not serve stale facts when one asset object is handed a different program", () => {
    const shared = otherProgram("shared");
    expect(resolveInstrumentNote(shared, TEXT_A, 60).note?.samplePath).toBe("a.wav");
    expect(resolveInstrumentNote(shared, TEXT_B, 60).note?.samplePath).toBe("b.wav");
    expect(resolveInstrumentNote(shared, TEXT_A, 60).note?.samplePath).toBe("a.wav");
  });
  it("⭐ §26: the same twenty notes resolve to the same sample, ratio and root key as before the cache", () => {
    const program = readFileSync(join("src", "test", "fixtures", "sfz", "vsco2ce", "ViolinEnsSusVib.sfz"), "utf8");
    const asset = { assetId: "vsco2ce:ViolinEnsSusVib", sfz: { url: "https://example.invalid/ViolinEnsSusVib.sfz" } };
    const expected: [note: number, sample: string, ratio: number, rootKey: number, regions: number][] = [
      [55, "VlnEns_susVib_G2_v2.wav", 1, 55, 22],
      [57, "VlnEns_susVib_A2_v2.wav", 1, 57, 22],
      [58, "VlnEns_susVib_B2_v2.wav", 0.9438743126816935, 59, 22],
      [60, "VlnEns_susVib_B2_v2.wav", 1.0594630943592953, 59, 22],
      [61, "VlnEns_susVib_D3_v2.wav", 0.9438743126816935, 62, 22],
      [62, "VlnEns_susVib_D3_v2.wav", 1, 62, 22],
      [64, "VlnEns_susVib_F#3_v2.wav", 0.8908987181403393, 66, 22],
      [65, "VlnEns_susVib_F#3_v2.wav", 0.9438743126816935, 66, 22],
      [66, "VlnEns_susVib_F#3_v2.wav", 1, 66, 22],
      [67, "VlnEns_susVib_F#3_v2.wav", 1.0594630943592953, 66, 22],
      [69, "VlnEns_susVib_A3_v2.wav", 1, 69, 22],
      [70, "VlnEns_susVib_A3_v2.wav", 1.0594630943592953, 69, 22],
      [71, "VlnEns_susVib_C4_v2.wav", 0.9438743126816935, 72, 22],
      [72, "VlnEns_susVib_C4_v2.wav", 1, 72, 22],
      [73, "VlnEns_susVib_C4_v2.wav", 1.0594630943592953, 72, 22],
      [74, "VlnEns_susVib_E4_v2.wav", 0.8908987181403393, 76, 22],
      [76, "VlnEns_susVib_E4_v2.wav", 1, 76, 22],
      [77, "VlnEns_susVib_E4_v2.wav", 1.0594630943592953, 76, 22],
      [79, "VlnEns_susVib_G4_v2.wav", 1, 79, 22],
      [81, "VlnEns_susVib_B4_v2.wav", 0.8908987181403393, 83, 22],
    ];
    const actual = expected.map(([note]) => {
      const resolved = resolveInstrumentNote(asset, program, note);
      return [note, resolved.note?.samplePath ?? null, resolved.note?.ratio ?? null, resolved.note?.rootKey ?? null, resolved.regions.length];
    });
    expect(actual).toEqual(expected);
  });
});
