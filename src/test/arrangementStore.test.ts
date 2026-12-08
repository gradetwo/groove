import { describe, it, expect, beforeEach } from "vitest";
import "fake-indexeddb/auto";
import { IDBFactory as FakeIDBFactory } from "fake-indexeddb";
import {
  createBlankProject,
  getAllProjects,
  getArrangementProject,
  getArrangementProjectCount,
  getLastArrangementProject,
  getProject,
  isArrangementProjectId,
  openProjectsDb,
  saveArrangementProject,
  saveProject,
  validateArrangementV2,
  clearSavedArrangementProject,
  getSavedArrangementProject,
  GROOVE_ARRANGEMENT_STORE_NAME,
  GROOVE_STORE_NAME,
} from "../features/sequencer/projectDb";
import { createArrangementFromTemplate } from "../data/arrangementEdits";
import { GENRES_MAP } from "../data/genres";
import type { ArrangementV2 } from "../types/arrangementV2";
const sampleGenre = Object.values(GENRES_MAP)[0]!;
function sampleArrangement(): ArrangementV2 {
  const created = createArrangementFromTemplate("new", "drums-bass");
  const [drums, bass] = created.tracks;
  return {
    ...created,
    bpm: 132,
    bars: 16,
    timeSignature: "4/4",
    tracks: [{ ...drums!, muted: true, gainDb: -3.5, pan: 0.25 }, { ...bass!, instrument: "walking_upright", sample: { assetId: "meatbass:pizz-basic" } }],
    notesByTrack: {
      [drums!.id]: [{ pitch: 36, startBeats: 0, lengthBeats: 0.5, velocity: 110 }, { pitch: 38, startBeats: 1, lengthBeats: 0.5, velocity: 96 }],
      [bass!.id]: [{ pitch: 43, startBeats: 0.5, lengthBeats: 1.5, velocity: 88, syllable: "la" }],
    },
  };
}
describe("the v2 arrangement's own store", () => {
  beforeEach(() => {
    localStorage.clear();
    globalThis.indexedDB = new FakeIDBFactory() as unknown as IDBFactory;
  });
  it("⭐ round-trips tracks, notes and the fields that decide how a track sounds", async () => {
    const saved = await saveArrangementProject({ name: "My Song", arrangement: sampleArrangement() });
    expect(saved.editor).toBe("arrangement-v2");
    const read = await getArrangementProject(saved.id);
    expect(read).not.toBeNull();
    expect(read?.name).toBe("My Song");
    expect(read?.arrangement.tracks).toHaveLength(2);
    expect(read?.arrangement.tracks[1]?.instrument).toBe("walking_upright");
    expect(read?.arrangement.tracks[1]?.sample?.assetId).toBe("meatbass:pizz-basic");
    expect(read?.arrangement.tracks[0]?.muted).toBe(true);
    expect(read?.arrangement.tracks[0]?.gainDb).toBe(-3.5);
    expect(read?.arrangement.tracks[0]?.pan).toBe(0.25);
    expect(read?.arrangement.notesByTrack?.[read.arrangement.tracks[0]!.id]).toEqual([{ pitch: 36, startBeats: 0, lengthBeats: 0.5, velocity: 110 }, { pitch: 38, startBeats: 1, lengthBeats: 0.5, velocity: 96 }]);
    expect(read?.arrangement.notesByTrack?.[read.arrangement.tracks[1]!.id]?.[0]?.syllable).toBe("la");
    expect(read?.arrangement.bpm).toBe(132);
    expect(read?.arrangement.bars).toBe(16);
  });
  it("⭐ keeps the studio's project store to itself: the two never see each other's records", async () => {
    const baseline = await getArrangementProjectCount();
    const project = await saveProject(createBlankProject(sampleGenre, "A Studio Project"));
    const arrangement = await saveArrangementProject({ name: "An Arrangement", arrangement: sampleArrangement() });
    const projects = await getAllProjects();
    expect(projects.map((entry) => entry.id)).toContain(project.id);
    expect(projects.map((entry) => entry.id)).not.toContain(arrangement.id);
    expect(await getProject(arrangement.id)).toBeNull();
    expect(await getArrangementProject(project.id)).toBeNull();
    expect(await getArrangementProjectCount()).toBe(baseline + 1);
  });
  it("⭐ both stores live in the one database the app already opened, so nothing else has to find it", async () => {
    const db = await openProjectsDb();
    expect(Array.from(db.objectStoreNames)).toContain(GROOVE_STORE_NAME);
    expect(Array.from(db.objectStoreNames)).toContain(GROOVE_ARRANGEMENT_STORE_NAME);
    expect(db.version).toBeGreaterThanOrEqual(2);
    db.close();
  });
  it("⭐ names the project synchronously, so the top bar does not have to wait for a transaction", async () => {
    expect(getSavedArrangementProject()).toBeNull();
    const saved = await saveArrangementProject({ name: "Named At Once", arrangement: sampleArrangement() });
    expect(getSavedArrangementProject()).toEqual({ id: saved.id, name: "Named At Once" });
    clearSavedArrangementProject();
    expect(getSavedArrangementProject()).toBeNull();
  });
  it("⭐ reopens the project the pointer names, and answers 'is this id an arrangement?' for the studio guard", async () => {
    const baseline = await getArrangementProjectCount();
    const first = await saveArrangementProject({ name: "First", arrangement: sampleArrangement() });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await saveArrangementProject({ id: first.id, name: "Renamed", arrangement: sampleArrangement() });
    expect(second.id).toBe(first.id);
    expect(await getArrangementProjectCount()).toBe(baseline + 1);
    const reopened = await getLastArrangementProject();
    expect(reopened?.id).toBe(first.id);
    expect(reopened?.name).toBe("Renamed");
    expect(isArrangementProjectId(first.id)).toBe(true);
    expect(isArrangementProjectId("proj_never_seen")).toBe(false);
    expect(isArrangementProjectId(null)).toBe(false);
  });
  it("⭐ refuses to read an arrangement it cannot understand, and says which field", async () => {
    const legacy = sampleArrangement() as unknown as { tracks: Array<Record<string, unknown>> };
    legacy.tracks[0]!.kind = "instrument";
    expect(() => validateArrangementV2(legacy)).toThrow(/instrument/);
    const broken = sampleArrangement() as unknown as Record<string, unknown>;
    broken.notesByTrack = { "synth-1": [{ pitch: 60, startBeats: "zero", lengthBeats: 1, velocity: 100 }] };
    expect(() => validateArrangementV2(broken)).toThrow(/start/);
  });
  it("reads a studio project id as 'not an arrangement', so the studio's boot restore is untouched by this", () => {
    expect(isArrangementProjectId(null)).toBe(false);
    expect(isArrangementProjectId(createBlankProject(sampleGenre, "Anything").id)).toBe(false);
  });
  it("⭐ keeps the last write when two saves are in flight together", async () => {
    const created = await saveArrangementProject({ fresh: true, name: "Racing", arrangement: sampleArrangement() });
    const older = saveArrangementProject({ id: created.id, name: "Racing", arrangement: { ...sampleArrangement(), bars: 1 } });
    const newer = saveArrangementProject({ id: created.id, name: "Racing", arrangement: { ...sampleArrangement(), bars: 99 } });
    await Promise.all([older, newer]);
    const read = await getArrangementProject(created.id);
    expect(read?.arrangement.bars).toBe(99);
  });
  it("gives a brand-new project its own id rather than taking over the pointer's", async () => {
    const first = await saveArrangementProject({ fresh: true, name: "One", arrangement: sampleArrangement() });
    const second = await saveArrangementProject({ fresh: true, name: "Two", arrangement: sampleArrangement() });
    expect(second.id).not.toBe(first.id);
    expect(await getArrangementProject(first.id)).not.toBeNull();
    expect(getSavedArrangementProject()?.id).toBe(second.id);
  });
});
