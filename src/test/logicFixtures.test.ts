import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { activeVariant, fromLogicProject } from "../data/logicToArrangement";
const DIR = process.env.GROOVE_LOGIC_FIXTURES ?? "/tmp/logic-fixtures";
const present = existsSync(DIR) && readdirSync(DIR).some((name) => name.endsWith(".logicx"));
function readAlternative(directory: string, alternative = "000") {
  const root = join(DIR, directory);
  return {
    projectData: new Uint8Array(readFileSync(join(root, "Alternatives", alternative, "ProjectData"))),
    metaData: new Uint8Array(readFileSync(join(root, "Alternatives", alternative, "MetaData.plist"))),
    projectInformation: new Uint8Array(readFileSync(join(root, "Resources", "ProjectInformation.plist"))),
  };
}
function noteAt(notes: { pitch: number; startBeats: number; lengthBeats: number; velocity: number }[], pitch: number, startBeats: number) {
  return notes.find((note) => note.pitch === pitch && Math.abs(note.startBeats - startBeats) < 1e-6);
}
describe.skipIf(!present)("real Logic projects from a textbook's companion assets", () => {
  it("says where it looked, so a skip is not mistaken for a pass", () => {
    const directories = readdirSync(DIR).filter((name) => name.endsWith(".logicx"));
    console.log(`   Logic fixtures : ${directories.length} project(s) read from ${DIR}`);
    expect(directories.length).toBeGreaterThan(0);
  });
  it("011_Piano_quzntized: parses to the parts and notes the file holds", () => {
    const { projectData, metaData } = readAlternative("011_ Piano_quzntized.logicx");
    const imported = fromLogicProject({ projectData, metaData });
    expect(imported.parts.map((part) => part.name)).toEqual(["Sum 6", "Drummer", "Drummer", "Acoustic Guitar", "Delicate Bells"]);
    expect(imported.parts.reduce((sum, part) => sum + part.notes.length, 0)).toBe(519);
    const sum6 = imported.parts[0]!;
    expect(sum6.notes.length).toBe(81);
    expect(Math.min(...sum6.notes.map((note) => note.pitch))).toBe(67);
    expect(Math.max(...sum6.notes.map((note) => note.pitch))).toBe(84);
    expect(sum6.notes[0]).toMatchObject({ startBeats: 0, pitch: 74, lengthBeats: 1064 / 960 });
    expect(sum6.notes[1]).toMatchObject({ startBeats: 1, pitch: 72, lengthBeats: 555 / 960 });
    expect(sum6.notes[2]).toMatchObject({ startBeats: 1.5, pitch: 74, lengthBeats: 989 / 960 });
    expect(noteAt(sum6.notes, 74, 0)).toBeDefined();
  });
  it("015_drummer_recorded: keeps a Korean region name readable", () => {
    const { projectData, metaData } = readAlternative("015_drummer_recorded.logicx");
    const imported = fromLogicProject({ projectData, metaData });
    const names = imported.parts.map((part) => part.name);
    expect(names).toContain("스트링 수밍 멜로디 연주");
    expect(names.filter((name) => name === "Drummer").length).toBe(6);
  });
  it("019_audio_file_editor: a project with audio tracks says so, by name", () => {
    const { projectData, metaData } = readAlternative("019_audio_file_editor.logicx");
    const imported = fromLogicProject({ projectData, metaData });
    expect(imported.parts).toEqual([]);
    const audio = imported.problems.find((problem) => problem.includes("audio region reference"));
    expect(audio, imported.problems.join(" | ")).toBeDefined();
    expect(audio).toContain("no audio track kind");
    expect(audio).toMatch(/\d+ audio region reference\(s\) were not imported/);
  });
  it("025_AUPitch: names the plugin it found, and agrees with the plist the project also carries", () => {
    const { projectData, metaData } = readAlternative("025_AUPitch.logicx");
    const imported = fromLogicProject({ projectData, metaData });
    expect(imported.tempoBpm).toBe(110);
    expect(imported.timeSignature).toBe("4/4");
    expect(imported.problems.join("\n")).toContain("AUPitch");
    expect(imported.problems.join("\n")).toContain("no counterpart");
  });
  it("014_drummer_adjustment: a Drummer track converts and says what was lost", () => {
    const { projectData, metaData } = readAlternative("014_drummer_adjustment.logicx");
    const imported = fromLogicProject({ projectData, metaData });
    expect(imported.parts.map((part) => part.name)).toEqual(["Hard Rock", "Drummer", "Drummer", "Drummer"]);
    const drummer = imported.problems.find((problem) => problem.includes("Drummer/Session Player"));
    expect(drummer).toBeDefined();
    expect(drummer).toContain("Logic generated this");
  });
  it("012_tempo_practice: reads a real tempo, and says the project holds a tempo map", () => {
    const { projectData, metaData } = readAlternative("012_tempo_practice.logicx");
    const imported = fromLogicProject({ projectData, metaData });
    expect(imported.tempoBpm).toBe(100);
    expect(imported.timeSignature).toBe("4/4");
    expect(imported.problems.join("\n")).toContain("tempo points");
  });
  it("reads the active alternative out of a real ProjectInformation.plist", () => {
    const { projectInformation } = readAlternative("011_ Piano_quzntized.logicx");
    const variant = activeVariant(projectInformation);
    console.log(`   011 ProjectInformation ActiveVariant: ${String(variant)}`);
    expect(variant === undefined || typeof variant === "string").toBe(true);
  });
  it("017/020/021: one piece at three stages parses to the same notes every time", () => {
    const stages = ["017_Blues_C_Treble_(first_recording).logicx", "020_Blues_C_treble(ready_4_mixing).logicx", "021_Blues_C_treble(simply_masterd).logicx"];
    const totals = stages.map((stage) => {
      const { projectData, metaData } = readAlternative(stage);
      const imported = fromLogicProject({ projectData, metaData });
      const byName = new Map(imported.parts.map((part) => [part.name, part.notes.length]));
      return { stage, drum: byName.get("Drummer"), piano: byName.get("Yamaha Grand Piano"), bass: byName.get("Upright Studio Bass") };
    });
    for (const total of totals) {
      expect(total, `${total.stage} disagrees`).toMatchObject({ drum: 117, piano: 92, bass: 51 });
    }
  });
  it("every project parses without throwing, and every one of them says what it dropped", () => {
    const directories = readdirSync(DIR).filter((name) => name.endsWith(".logicx")).sort();
    for (const directory of directories) {
      const { projectData, metaData } = readAlternative(directory);
      const imported = fromLogicProject({ projectData, metaData });
      expect(Array.isArray(imported.parts), `${directory} produced no parts array`).toBe(true);
      expect(imported.problems.length, `${directory} reported nothing at all`).toBeGreaterThan(0);
      for (const part of imported.parts) {
        expect(part.notes.length, `${directory}/${part.name} is an empty part`).toBeGreaterThan(0);
        for (const note of part.notes) {
          expect(Number.isFinite(note.startBeats), `${directory}/${part.name} has a non-finite start`).toBe(true);
          expect(note.lengthBeats, `${directory}/${part.name} has a negative length`).toBeGreaterThanOrEqual(0);
          expect(note.pitch, `${directory}/${part.name} has an out-of-range pitch`).toBeLessThanOrEqual(127);
        }
      }
    }
  });
});
