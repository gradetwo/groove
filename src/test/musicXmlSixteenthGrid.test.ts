import { describe, expect, it } from "vitest";
import { fromMusicXml } from "../data/musicxmlImport";
import { toMusicXml } from "../data/musicxml";
const note = (pitch: number, startBeats: number, lengthBeats = 0.25) => ({ pitch, startBeats, lengthBeats, velocity: 100 });
const SIXTEENTH = 0.25;
const sixteenthDocument = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Grid</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <note><rest/><duration>1</duration><type>16th</type></note>
    <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>16th</type></note>
  </measure></part>
</score-partwise>`;
describe("the sixteenth grid the reader quantises onto", () => {
  it("reads a sixteenth note at a sixteenth position without moving either", () => {
    const notes = fromMusicXml(sixteenthDocument).parts[0]!.notes;
    expect(notes).toEqual([{ pitch: 62, startBeats: 0.25, lengthBeats: 0.25, velocity: 100 }]);
  });
  it("keeps every sixteenth position and sixteenth length through a round trip, value by value", () => {
    const written = [note(60, 0), note(62, 0.25), note(65, 0.75), note(64, 0.5, 0.5), note(67, 1)];
    const read = fromMusicXml(toMusicXml(written, 2)).parts[0]!.notes;
    const byPitch = new Map(read.map((entry) => [entry.pitch, entry]));
    for (const original of written) {
      const back = byPitch.get(original.pitch);
      expect(back, `pitch ${original.pitch} came back`).toBeDefined();
      expect({ pitch: original.pitch, startBeats: back!.startBeats }).toEqual({ pitch: original.pitch, startBeats: original.startBeats });
      expect({ pitch: original.pitch, lengthBeats: back!.lengthBeats }).toEqual({ pitch: original.pitch, lengthBeats: original.lengthBeats });
    }
  });
  it("carries a run of four sixteenths as four notes, which is the shape a half-beat grid flattens", () => {
    const run = [note(60, 0), note(62, SIXTEENTH), note(64, 2 * SIXTEENTH), note(65, 3 * SIXTEENTH)];
    const read = fromMusicXml(toMusicXml(run, 1)).parts[0]!.notes;
    expect(read.map((entry) => entry.startBeats)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(read.map((entry) => entry.lengthBeats)).toEqual([0.25, 0.25, 0.25, 0.25]);
  });
  it("raises only a length below the grid, and leaves a sixteenth alone", () => {
    const read = fromMusicXml(toMusicXml([note(60, 0, 0.1), note(62, 0, 0.25)], 1)).parts[0]!.notes;
    expect(read.map((entry) => entry.lengthBeats).sort((a, b) => a - b)).toEqual([0.25, 0.25]);
  });
});
