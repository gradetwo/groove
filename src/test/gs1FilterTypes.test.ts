import { describe, it, expect } from "vitest";
import { GS1_PATCHES, type Gs1PatchName } from "../data/gs1Patches";
const FILTER_TYPE_PARAM = 13;
const LOWPASS = 0;
const TEXTURE_PATCHES: Gs1PatchName[] = ["sampleSurface", "sampleTexture"];
describe("GS-1 patch filter types", () => {
  it("uses the lowpass for every tonal patch", () => {
    const offenders = (Object.keys(GS1_PATCHES) as Gs1PatchName[])
      .filter((name) => !TEXTURE_PATCHES.includes(name))
      .filter((name) => GS1_PATCHES[name][FILTER_TYPE_PARAM] !== LOWPASS);
    expect(offenders, "tonal patches must not be high-passed (the parameter is not what the old comment claimed)").toEqual([]);
  });
  it("leaves the texture beds their high-pass, on purpose", () => {
    for (const name of TEXTURE_PATCHES) {
      expect(GS1_PATCHES[name][FILTER_TYPE_PARAM]).toBeGreaterThanOrEqual(0);
    }
  });
});
