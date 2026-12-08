import { describe, expect, it } from "vitest";
import { toMusicXml } from "../data/musicxml";
import { fromMusicXml } from "../data/musicxmlImport";
const N = (pitch: number, startBeats: number, lengthBeats: number) => ({ pitch, startBeats, lengthBeats, velocity: 100 }) as never;
const r3 = (value: number) => Math.round(value * 1000) / 1000;
const roundTrip = (notes: unknown[]) =>
  (fromMusicXml(toMusicXml(notes as never, 100, { title: "t", partName: "P", beatsPerMeasure: 4, beatType: 4 })) as ReturnType<typeof fromMusicXml>)
    .parts.flatMap((part) => part.notes)
    .map((note) => [note.pitch, note.startBeats, r3(note.lengthBeats)]);
describe("a length that is not on the quarter grid survives", () => {
  it("keeps 2.167 and 1.833 beats exactly", () => {
    expect(roundTrip([N(41, 386.5, 2.167)])).toEqual([[41, 386.5, 2.167]]);
    expect(roundTrip([N(48, 386.5, 1.833)])).toEqual([[48, 386.5, 1.833]]);
  });
  it("still writes four divisions when four are enough", () => {
    expect(toMusicXml([N(60, 0, 1)] as never, 4, { title: "t" })).toContain("<divisions>4</divisions>");
  });
});
describe("the type label follows the divisions", () => {
  it("calls one beat at twenty four divisions a quarter note", () => {
    const xml = toMusicXml([N(60, 0, 1)] as never, 4, { title: "t", partName: "P", beatsPerMeasure: 4, beatType: 4 });
    expect(xml).toContain("<divisions>4</divisions>");
    expect(xml).toContain("<type>quarter</type>");
  });
  it("still labels a one beat note a quarter when a finer division is needed", () => {
    const xml = toMusicXml([N(41, 386.5, 2.167), N(60, 0, 1)] as never, 400, { title: "t", partName: "P", beatsPerMeasure: 4, beatType: 4 });
    expect(xml).not.toContain("<divisions>4</divisions>");
    expect((xml.match(/<type>quarter<\/type>/g) ?? []).length).toBeGreaterThanOrEqual(1);
  });
});
