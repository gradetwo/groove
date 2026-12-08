import { describe, expect, it } from "vitest";
import { parseSfz } from "../audio/sfz/parse";
import { resolveSamplePath, samplePathsFor } from "../audio/sfz/mirrorPlan";
describe("resolveSamplePath", () => {
  it("resolves a relative sample against the directory of the file that named it", () => {
    expect(resolveSamplePath("Programs/mappings/kickmic_basic.sfz", "../Samples/kick/a.wav")).toBe("Programs/Samples/kick/a.wav");
    expect(resolveSamplePath("Programs/mappings/kickmic_basic.sfz", "Samples/b.wav")).toBe("Programs/mappings/Samples/b.wav");
    expect(resolveSamplePath("Programs/01-basic-kit.sfz", "../Samples/kick.wav")).toBe("Samples/kick.wav");
    expect(resolveSamplePath("Programs/x.sfz", "/opt/samples/c.wav")).toBe("/opt/samples/c.wav");
  });
  it("reads a backslash separator the way the loader does, so the plan and the fetch agree", () => {
    expect(resolveSamplePath("Programs/05-darkblack_pluck.sfz", "..\\Samples\\darkblack\\reg\\darkblack_e2_f_rr1.wav")).toBe("Samples/darkblack/reg/darkblack_e2_f_rr1.wav");
    expect(resolveSamplePath("Brass - Notation/All Brass Sustain.sfz", "..\\Samples\\Horns\\horns-stc-rr1-e3.wav")).toBe("Samples/Horns/horns-stc-rr1-e3.wav");
    expect(resolveSamplePath("Programs/x.sfz", "..\\Samples/a/b.wav")).toBe("Samples/a/b.wav");
  });
});
describe("samplePathsFor", () => {
  it("lists each file once with how many regions use it, and skips what cannot be trusted", () => {
    const regions = parseSfz(`
<region> sample=../Samples/kick.wav
<region> sample=../Samples/kick.wav
<region> sample=../Samples/snare.wav
<region> sample=../Samples/var.wav key=$UNDEFINED
<region> sample=
`);
    const plan = samplePathsFor(regions, "Programs/mappings/kit.sfz");
    expect(plan).toEqual([{ path: "Programs/Samples/kick.wav", regions: 2 }, { path: "Programs/Samples/snare.wav", regions: 1 }]);
    expect(plan.some((file) => file.path.includes("var"))).toBe(false);
    expect(plan.every((file) => file.path !== "")).toBe(true);
  });
  it("is empty for regions that name nothing, rather than inventing a file", () => {
    expect(samplePathsFor([], "Programs/a.sfz")).toEqual([]);
    expect(samplePathsFor(parseSfz("<region> pitch_keycenter=60"), "Programs/a.sfz")).toEqual([]);
  });
});
