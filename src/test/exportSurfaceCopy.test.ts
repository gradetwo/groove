import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const FORMATS: Array<{ id: string; source: string; prose: string }> = [
  { id: "arrangement-export-midi", source: "src/components/arrangement/ArrangementFileEntriesV2.tsx", prose: "MIDI" },
  { id: "arrangement-export-als", source: "src/components/arrangement/ArrangementFileEntriesV2.tsx", prose: "Ableton" },
  { id: "arrangement-export-musicxml", source: "src/components/arrangement/ArrangementFileEntriesV2.tsx", prose: "MusicXML" },
  { id: "arrangement-export-logic", source: "src/components/arrangement/ArrangementFileEntriesV2.tsx", prose: "Logic" },
  { id: "arrangement-export-groove", source: "src/components/arrangement/ArrangementFileEntriesV2.tsx", prose: ".groove" },
  { id: "arrangement-export-wav", source: "src/components/arrangement/ArrangementFileEntriesV2.tsx", prose: "WAV" },
  { id: "arrangement-export-mp3", source: "src/components/arrangement/ArrangementFileEntriesV2.tsx", prose: "MP3" },
  { id: "arrangement-export-stems", source: "src/components/arrangement/ArrangementFileEntriesV2.tsx", prose: "stems" },
  { id: "score-export-musicxml", source: "src/components/arrangement/ScoreV2.tsx", prose: "MusicXML" },
];
const MENU_CONTAINER_IDS = ["arrangement-export-menu", "arrangement-export-items", "arrangement-export-progress", "arrangement-export-cancel"];
const descriptionOf = (): string => JSON.parse(read("package.json")).description as string;
const metaDescriptionOf = (): string => {
  const html = read("index.html");
  const match = html.match(/<meta\s+name="description"\s+content="([^"]*)"/);
  expect(match, "index.html should still carry a meta description").not.toBeNull();
  return match![1];
};
describe("the documented export surface matches the shipped one", () => {
  it("derives the format list from the components, so a new format cannot slip past the prose", () => {
    const arrangement = read("src/components/arrangement/ArrangementFileEntriesV2.tsx");
    const ids = [...arrangement.matchAll(/data-testid="(arrangement-export-[a-z0-9]+)"/g)].map((match) => match[1]);
    const items = ids.filter((id) => !MENU_CONTAINER_IDS.includes(id)).sort();
    expect(items, "the arrangement menu's items changed: update FORMATS (and the two documents) rather than this expectation alone").toEqual(FORMATS.filter((format) => format.id.startsWith("arrangement-")).map((format) => format.id).sort());
    for (const format of FORMATS) {
      expect(read(format.source), `${format.id} is listed here but not rendered in ${format.source}`).toContain(
        `data-testid="${format.id}"`
      );
    }
  });
  it("names every measured format in package.json's description", () => {
    const description = descriptionOf();
    for (const format of FORMATS) {
      expect(description, `package.json no longer names ${format.prose}`).toContain(format.prose);
    }
  });
  it("names every measured format in index.html's meta description", () => {
    const meta = metaDescriptionOf();
    for (const format of FORMATS) {
      expect(meta, `index.html's meta description no longer names ${format.prose}`).toContain(format.prose);
    }
  });
  it("has dropped the three-format phrasing that was the defect", () => {
    for (const [where, text] of [["package.json", descriptionOf()], ["index.html", metaDescriptionOf()]] as const) {
      expect(text, `${where} still advertises the old three-format surface`).not.toContain("WAV/MIDI/Ableton");
    }
  });
});
