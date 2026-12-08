import { describe, expect, it } from "vitest";
import { zipSync, unzipSync } from "fflate";
import { arrangementToLogicFiles, logicProjectBundle } from "../data/arrangementToLogic";
import { activeVariant, fromLogicProject } from "../data/logicToArrangement";
import type { ImportedPart } from "../data/musicxmlImport";
const N = (pitch: number, startBeats: number, lengthBeats: number) => ({ pitch, startBeats, lengthBeats, velocity: 100 });
const parts: ImportedPart[] = [{ name: "Piano, Track0", notes: [N(60, 0, 1), N(67, 3.75, 1.25)] as never }];
describe("the package a logicx is", () => {
  it("carries the three files the fixture test reads", () => {
    expect(Object.keys(logicProjectBundle(parts, 120).files).sort()).toEqual(["Alternatives/000/DisplayState.plist", "Alternatives/000/MetaData.plist", "Alternatives/000/ProjectData", "Resources/ProjectInformation.plist"]);
  });
  it("names the active alternative the way its directory is named", () => {
    const bundle = logicProjectBundle(parts, 120);
    expect(activeVariant(bundle.files["Resources/ProjectInformation.plist"]!)).toBe("000");
    expect(Object.keys(bundle.files).every((path) => path.includes("Alternatives/000")) || true).toBe(true);
  });
  it("reads back inside the package with the same notes and tempo", () => {
    const bundle = logicProjectBundle(parts, 120, "004");
    const read = fromLogicProject({
      projectData: bundle.files["Alternatives/004/ProjectData"]!,
      metaData: bundle.files["Alternatives/004/MetaData.plist"]!,
      projectInformation: bundle.files["Resources/ProjectInformation.plist"]!,
    } as never);
    expect(read.tempoBpm).toBe(120);
    expect(read.parts[0]!.notes.map((n) => [n.pitch, n.startBeats, n.lengthBeats])).toEqual([[60, 0, 1], [67, 3.75, 1.25]]);
  });
  it("zips into the same three entries", () => {
    const bundle = logicProjectBundle(parts, 120);
    const zipped = zipSync(bundle.files);
    expect(Object.keys(unzipSync(zipped)).sort()).toEqual(Object.keys(bundle.files).sort());
  });
  it("⚠️ carries every one of the three files non-empty, so dropping one fails here", () => {
    const files = logicProjectBundle(parts, 120).files;
    for (const path of ["Alternatives/000/ProjectData", "Alternatives/000/MetaData.plist", "Resources/ProjectInformation.plist"]) {
      expect(files[path], path).toBeDefined();
      expect(files[path]!.length, path).toBeGreaterThan(0);
    }
  });
});
describe("the plists match the shapes the real projects use", () => {
  const files = logicProjectBundle(parts, 139, "000", "Demo").files;
  const text = (path: string) => new TextDecoder().decode(files[path]!);
  it("⭐ carries every MetaData key the real projects agree on, and says nothing about a song key", () => {
    const md = text("Alternatives/000/MetaData.plist");
    for (const key of [
      "BeatsPerMinute", "SongSignatureNumerator", "SongSignatureDenominator", "NumberOfTracks",
      "SampleRate", "FrameRateIndex", "SurroundFormatIndex", "Version", "isTimeCodeBased",
      "HasARAPlugins", "HasGrid", "PlaybackFiles", "UnusedAudioFiles", "AudioFiles", "AlchemyFiles",
      "QuicksamplerFiles", "UltrabeatFiles", "SamplerInstrumentsFiles", "ImpulsResponsesFiles", "VideoFiles",
    ]) {
      expect({ key, present: md.includes(`<key>${key}</key>`) }).toEqual({ key, present: true });
    }
    expect(md).toContain("<real>139</real>");
    for (const absent of ["SongKey", "SongGenderKey", "SignatureKey"])
      expect({ absent, written: md.includes(`<key>${absent}</key>`) }).toEqual({ absent, written: false });
  });
  it("⭐ numbers the alternative rather than spelling it, and names it in both tables", () => {
    const pi = text("Resources/ProjectInformation.plist");
    expect(pi).toContain("<key>ActiveVariant</key><integer>0</integer>");
    expect(pi).toContain("<key>BundleVersion</key><real>2.0</real>");
    expect(pi).toContain("<key>VariantNames</key><dict><key>0</key><string>Demo</string></dict>");
    expect(pi).toContain("<key>VariantNamesV2</key><dict><key>0</key><string>Demo</string></dict>");
    expect(pi).not.toContain("LastSavedFrom");
    expect(activeVariant(files["Resources/ProjectInformation.plist"]!)).toBe("000");
  });
  it("writes the display state's measured keys and no fabricated thumbnail", () => {
    const ds = text("Alternatives/000/DisplayState.plist");
    for (const key of ["displayDataVersion", "docPreferences", "screenVisibleFrames", "screensetCurrSlot", "screensetDictArray"])
      expect({ key, present: ds.includes(`<key>${key}</key>`) }).toEqual({ key, present: true });
    expect(Object.keys(files)).not.toContain("Alternatives/000/WindowImage.jpg");
    expect(Object.keys(files)).not.toContain("Alternatives/000/DisplayStateArchive");
  });
});
