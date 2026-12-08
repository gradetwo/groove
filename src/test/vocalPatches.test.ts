import { describe, it, expect } from "vitest";
import { FACTORY_VOCAL_PATCHES, vocalPatchById } from "../data/vocalPatches";
import { GS1_PATCH_PREFIX, decodeGs1PatchCode } from "../audio/gs1/gs1PatchCode";
describe("the factory vocal patches", () => {
  it("⭐ decodes with this repository's own share-code reader, so a drifted copy cannot pass", () => {
    expect(FACTORY_VOCAL_PATCHES.length, "the five formant choir presets").toBe(5);
    for (const patch of FACTORY_VOCAL_PATCHES) {
      expect(patch.shareCode.startsWith(GS1_PATCH_PREFIX), `${patch.id} carries the plain prefix`).toBe(true);
      const decoded = decodeGs1PatchCode(patch.shareCode);
      expect(decoded.ok, `${patch.id} decodes: ${decoded.ok ? "" : decoded.problem}`).toBe(true);
    }
  });
  it("⭐ is keyed by the synth's own preset id, so a caller names the voice the synth names", () => {
    for (const id of ["vocalah", "vocaloh", "vocalee", "vocaloo", "vocalhum"]) {
      expect(vocalPatchById(id), `${id} is a preset a caller may ask for`).toBeDefined();
    }
    expect(vocalPatchById("vocalsaxophone")).toBeUndefined();
  });
  it("⭐ gives every patch a distinct code and a vowel, because two identical voices would be a silent mistake", () => {
    const codes = new Set(FACTORY_VOCAL_PATCHES.map((patch) => patch.shareCode));
    expect(codes.size, "no two patches share a code").toBe(FACTORY_VOCAL_PATCHES.length);
    const vowels = FACTORY_VOCAL_PATCHES.map((patch) => patch.vowel);
    expect(vowels.every((v) => v.length > 0)).toBe(true);
    expect(new Set(vowels).size).toBe(vowels.length);
  });
});
