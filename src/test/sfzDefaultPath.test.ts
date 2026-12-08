import { describe, expect, it } from "vitest";
import { defaultPathFrom, resolveSamplePath } from "../audio/sfz/defaultPath";
describe("SFZ default_path", () => {
  it("joins a relative sample to the declared default path", () => {
    expect(resolveSamplePath("piano/C5.flac", "Samples/")).toBe("Samples/piano/C5.flac");
  });
  it("normalises the separators rather than assuming them", () => {
    expect(resolveSamplePath("kick.flac", "Samples")).toBe("Samples/kick.flac");
    expect(resolveSamplePath("/kick.flac", "Samples/")).toBe("/kick.flac");
  });
  it("leaves an absolute path or a URL alone, because joining it would corrupt an address that already works", () => {
    expect(resolveSamplePath("/absolute/kick.flac", "Samples/")).toBe("/absolute/kick.flac");
    expect(resolveSamplePath("https://cdn.example/kick.flac", "Samples/")).toBe("https://cdn.example/kick.flac");
  });
  it("returns the sample unchanged when no default path was declared", () => {
    expect(resolveSamplePath("kit.flac", undefined)).toBe("kit.flac");
    expect(resolveSamplePath("kit.flac", "")).toBe("kit.flac");
  });
  it("reads a backslash separator as a separator, because VSCO 2 CE writes all 75 of its programs that way", () => {
    expect(resolveSamplePath("Vln_susVib_A2_v1.wav", "Strings\\Violin Section\\susVib\\")).toBe("Strings/Violin Section/susVib/Vln_susVib_A2_v1.wav");
    expect(resolveSamplePath("Strings\\Harp\\Harp_C4.wav", undefined)).toBe("Strings/Harp/Harp_C4.wav");
    expect(resolveSamplePath("Hit\\Timpani1_Hit_v1.wav", "Percussion/Timpani\\")).toBe("Percussion/Timpani/Hit/Timpani1_Hit_v1.wav");
    expect(resolveSamplePath("kick.flac", "\\")).toBe("kick.flac");
    expect(resolveSamplePath("kick.flac", "/")).toBe("kick.flac");
  });
  it("reads the declaration from whichever block carried it", () => {
    expect(defaultPathFrom({ default_path: "Samples/" })).toBe("Samples/");
    expect(defaultPathFrom({ default_path: "   " })).toBeUndefined();
    expect(defaultPathFrom({})).toBeUndefined();
  });
});
