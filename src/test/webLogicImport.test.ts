import { describe, expect, it } from "vitest";
import { arrangementFileKind, importArrangementFile, logicFileFor } from "../features/arrangement/arrangementFiles";
import { createArrangement, addTrack, addTrackNotes } from "../data/arrangementEdits";
import { zipSync, strToU8 } from "fflate";
const withOneNote = () => {
  const base = createArrangement("logic-round-trip", "synth");
  const withTrack = addTrack(base, "synth", "Lead");
  const trackId = withTrack.tracks[withTrack.tracks.length - 1]!.id;
  return addTrackNotes(withTrack, trackId, [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }]);
};
const fileOf = (bytes: Uint8Array, name: string) =>
  new File([bytes as unknown as BlobPart], name, { type: "application/zip" });
describe("the web import route knows Logic projects", () => {
  it("⭐ recognises the name our export writes, and a bare zip", () => {
    expect(arrangementFileKind("Arrangement.logicx.zip")).toBe("logic");
    expect(arrangementFileKind("something.zip")).toBe("logic");
    expect(arrangementFileKind("a.mid")).toBe("midi");
    expect(arrangementFileKind("a.groove")).toBe("groove");
    expect(arrangementFileKind("a.musicxml")).toBe("musicxml");
  });
  it("⭐ refuses a zip with no ProjectData, and says why", async () => {
    const notLogic = zipSync({ "readme.txt": strToU8("not a logic project") });
    const outcome = await importArrangementFile(createArrangement("s"), fileOf(notLogic, "bundle.zip"));
    expect({ ok: outcome.ok, mentionsProjectData: !outcome.ok && /ProjectData/.test(outcome.reason) }) .toEqual({ ok: false, mentionsProjectData: true });
  });
  it("⭐ round-trips what the export writes", async () => {
    const written = await logicFileFor(withOneNote());
    const file = new File([written.blob as unknown as BlobPart], written.filename, { type: "application/zip" });
    const outcome = await importArrangementFile(createArrangement("target"), file);
    expect({ ok: outcome.ok, tracks: outcome.ok && outcome.tracks > 0, notes: outcome.ok && outcome.notes > 0 }) .toEqual({ ok: true, tracks: true, notes: true });
  });
  it("⭐ still measures, so a renamed kind cannot pass quietly", () => {
    const kinds = ["a.mid", "a.groove", "a.musicxml", "a.logicx.zip", "a.txt"].map(arrangementFileKind);
    expect({ five: kinds.length === 5, hasUnsupported: kinds.includes("unsupported") }).toEqual({ five: true, hasUnsupported: true });
  });
});
