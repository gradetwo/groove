import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import React from "react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { midiFileFor, musicXmlFileFor } from "../features/arrangement/arrangementFiles";
import { sampledAssetForLane } from "../data/sampledInstruments";
import { buildMxlZip } from "./fixtures/mxlZip";
import type { ArrangementV2 } from "../types/arrangementV2";
vi.mock("vexflow/core", () => ({
  Renderer: class {
    static Backends = { SVG: 1 };
    resize() {}
    getContext() {
      return {};
    }
  },
  Stave: class {
    addClef() {
      return this;
    }
    addTimeSignature() {
      return this;
    }
    setEndBarType() {
      return this;
    }
    setContext() {
      return this;
    }
    draw() {
      return this;
    }
  },
  StaveNote: class {
    getDuration() {
      return "q";
    }
  },
  Voice: class {
    addTickables() {
      return this;
    }
    setStrict() {
      return this;
    }
    draw() {
      return this;
    }
  },
  Formatter: class {
    joinVoices() {
      return this;
    }
    format() {
      return this;
    }
  },
  Beam: { generateBeams: () => [] },
  Dot: { buildAndAttach: () => [] },
  Barline: { type: { END: 1 } },
  Font: { HOST_URL: "", load: () => Promise.resolve() },
}));
const noCapture = () => new Promise<never>(() => undefined);
let reported: ArrangementV2 | undefined;
const reportArrangement = (next: ArrangementV2) => {
  reported = next;
};
const renderView = () => {
  reported = undefined;
  localStorage.setItem("groove_language", "en");
  return render(
    <LanguageProvider>
      <ArrangementViewV2 songId="s" capture={noCapture} onArrangementChange={reportArrangement} />
    </LanguageProvider>
  );
};
const createProject = () => fireEvent.click(screen.getByRole("button", { name: "Create" }));
const twoTrackMidi = () => {
  const arrangement: ArrangementV2 = {
    songId: "s",
    sourceSlots: [],
    bars: 2,
    bpm: 128,
    tracks: [{ id: "a", kind: "synth", name: "Imported Lead" }, { id: "b", kind: "drumkit", name: "Imported Drums" }],
    notesByTrack: { a: [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }], b: [{ pitch: 36, startBeats: 1, lengthBeats: 0.5, velocity: 100 }] },
  };
  return new File([midiFileFor(arrangement).blob], "sketch.mid", { type: "audio/midi" });
};
const midiNamed = (names: readonly string[], filename = "parts.mid") => {
  const arrangement: ArrangementV2 = {
    songId: "s",
    sourceSlots: [],
    bars: 2,
    bpm: 120,
    tracks: names.map((name, index) => ({ id: `t${index}`, kind: "synth" as const, name })),
    notesByTrack: Object.fromEntries(
      names.map((_, index) => [`t${index}`, [{ pitch: 60 + index, startBeats: 0, lengthBeats: 1, velocity: 100 }]])
    ),
  };
  return new File([midiFileFor(arrangement).blob], filename, { type: "audio/midi" });
};
const pickInto = (input: HTMLElement, file: File) => fireEvent.change(input, { target: { files: [file] } });
const twoPartMusicXml = (): string => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Two voices</work-title></work>
  <part-list>
    <score-part id="P1"><part-name>钢琴</part-name></score-part>
    <score-part id="P2"><part-name>贝斯</part-name></score-part>
  </part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>
  </measure></part>
  <part id="P2"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration></note>
  </measure></part>
</score-partwise>`;
const twoPartMusicXmlFile = (name: string, options: { zipped?: boolean } = {}): File => {
  const xml = twoPartMusicXml();
  if (options.zipped) return bytesFile(buildMxlZip([["score.musicxml", xml]]), name, "application/vnd.recordare.musicxml");
  return new File([xml], name, { type: "application/vnd.recordare.musicxml+xml" });
};
const bytesFile = (bytes: Uint8Array, name: string, type: string): File =>
  new File([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], name, { type });
const mappingRows = () =>
  Array.from(document.querySelectorAll("[data-testid^='import-mapping-row-']")).map((row) => {
    const index = row.getAttribute("data-testid")!.replace("import-mapping-row-", "");
    return {
      index,
      name: row.querySelector(`[data-testid='import-mapping-part-${index}']`)?.textContent ?? "",
      notes: row.querySelector(`[data-testid='import-mapping-part-${index}']`)?.nextElementSibling?.textContent ?? "",
      value: (row.querySelector(`[data-testid='import-mapping-select-${index}']`) as HTMLSelectElement | null)?.value ?? null,
    };
  });
describe("the arrangement's file entries, in the toolbar", () => {
  beforeEach(() => {
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:test", revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  });
  it("shows an Export menu and an Import entry on the toolbar the owner found empty", () => {
    renderView();
    createProject();
    const toolbar = within(screen.getByTestId("arrangement-toolbar"));
    expect(toolbar.getByTestId("arrangement-export-menu")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-import")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-export-menu").textContent).toContain("Export");
    expect(toolbar.getByTestId("arrangement-import").textContent).toContain("Import");
  });
  it("opens the Export menu with the workbench's six items", () => {
    renderView();
    createProject();
    fireEvent.click(screen.getByTestId("arrangement-export-menu"));
    const items = within(screen.getByTestId("arrangement-export-items"));
    expect(items.getByTestId("arrangement-export-midi").textContent).toContain("Export MIDI");
    expect(items.getByTestId("arrangement-export-als").textContent).toContain("Export Ableton Set");
    expect(items.getByTestId("arrangement-export-groove").textContent).toContain("Export .groove Set");
    expect(items.getByTestId("arrangement-export-wav").textContent).toContain("Export Master WAV");
    expect(items.getByTestId("arrangement-export-mp3").textContent).toContain("Export MP3");
    expect(items.getByTestId("arrangement-export-stems").textContent).toContain("Export Stems Pack");
  });
  it("exports the arrangement as MIDI and reports the file it wrote", async () => {
    renderView();
    createProject();
    fireEvent.click(screen.getByTestId("arrangement-export-menu"));
    fireEvent.click(screen.getByTestId("arrangement-export-midi"));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Exported");
    });
    expect(screen.getByTestId("arrangement-file-report").textContent).toContain(".mid");
    expect(screen.queryByTestId("arrangement-export-items")).toBeNull();
  });
  it("asks which instrument each part is, then imports the file's tracks when the question is skipped", async () => {
    renderView();
    createProject();
    const before = screen.getByTestId("arrangement-track-picker").querySelectorAll("button").length;
    pickInto(screen.getByTestId("arrangement-import-input"), twoTrackMidi());
    await waitFor(() => {
      expect(screen.getByTestId("import-instrument-mapping")).toBeDefined();
    });
    const rows = mappingRows();
    expect(rows.map((row) => row.name)).toEqual(["Imported Lead", "Imported Drums"]);
    expect(rows.map((row) => row.notes)).toEqual(["1 note(s)", "1 note(s)"]);
    expect(rows.map((row) => row.value)).toEqual(["", ""]);
    expect((screen.getByTestId("import-mapping-confirm") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("import-mapping-skip"));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported sketch.mid");
    });
    const picker = screen.getByTestId("arrangement-track-picker");
    expect(picker.textContent).toContain("Imported Lead");
    expect(picker.textContent).toContain("Imported Drums");
    expect(picker.querySelectorAll("button").length).toBe(before + 2);
    expect(screen.getByTestId("arrangement-file-report").textContent).toContain("2 note(s)");
    const report = screen.getByTestId("arrangement-file-report").textContent ?? "";
    expect(report).toContain("2 imported track(s) still play built-in synthesizers");
    expect(report).toContain("Imported Lead, Imported Drums");
  });
  it("leaves every imported track an anonymous synthesizer when the dialog is cancelled", async () => {
    renderView();
    createProject();
    pickInto(screen.getByTestId("arrangement-import-input"), twoTrackMidi());
    await waitFor(() => {
      expect(screen.getByTestId("import-instrument-mapping")).toBeDefined();
    });
    fireEvent.keyDown(screen.getByTestId("import-instrument-mapping"), { key: "Escape" });
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported sketch.mid");
    });
    const imported = (reported?.tracks ?? []).filter((track) => track.name.startsWith("Imported "));
    expect(imported).toHaveLength(2);
    expect(imported.every((track) => track.instrument === undefined)).toBe(true);
    expect(screen.queryByTestId("import-instrument-mapping")).toBeNull();
  });
  it("writes the chosen instrument onto exactly the part it was chosen for", async () => {
    renderView();
    createProject();
    pickInto(screen.getByTestId("arrangement-import-input"), twoTrackMidi());
    await waitFor(() => {
      expect(screen.getByTestId("import-instrument-mapping")).toBeDefined();
    });
    fireEvent.change(screen.getByTestId("import-mapping-select-0"), { target: { value: "piano_lead" } });
    expect(screen.getByTestId("import-mapping-target-0").textContent).toContain("salamander-grand");
    fireEvent.click(screen.getByTestId("import-mapping-confirm"));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported sketch.mid");
    });
    const tracks = reported?.tracks ?? [];
    const lead = tracks.find((track) => track.name === "Imported Lead")!;
    const drums = tracks.find((track) => track.name === "Imported Drums")!;
    expect(lead.instrument).toBe("piano_lead");
    expect(drums.instrument).toBeUndefined();
    expect(sampledAssetForLane({ track_id: "lead", instrument: lead.instrument })).toBe("salamander-grand");
    const report = screen.getByTestId("arrangement-file-report").textContent ?? "";
    expect(report).toContain("1 imported track(s) still play built-in synthesizers");
    expect(report).toContain("Imported Drums");
  });
  it("never guesses an instrument from a part's own name", async () => {
    renderView();
    createProject();
    pickInto(screen.getByTestId("arrangement-import-input"), midiNamed(["钢琴", "贝斯"]));
    await waitFor(() => {
      expect(screen.getByTestId("import-instrument-mapping")).toBeDefined();
    });
    const rows = mappingRows();
    expect(rows.map((row) => row.name)).toEqual(["钢琴", "贝斯"]);
    expect(rows.map((row) => row.value)).toEqual(["", ""]);
    expect((screen.getByTestId("import-mapping-confirm") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("import-mapping-select-0").getAttribute("aria-label")).toContain("钢琴");
    fireEvent.click(screen.getByTestId("import-mapping-skip"));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported parts.mid");
    });
    const piano = (reported?.tracks ?? []).find((track) => track.name === "钢琴")!;
    expect(piano.instrument).toBeUndefined();
  });
  it("imports a single-part file straight away, because one part is not a table", async () => {
    renderView();
    createProject();
    pickInto(screen.getByTestId("arrangement-import-input"), midiNamed(["Only Part"], "solo.mid"));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported solo.mid");
    });
    expect(screen.queryByTestId("import-instrument-mapping")).toBeNull();
    expect(screen.getByTestId("arrangement-track-picker").textContent).toContain("Only Part");
    expect(screen.getByTestId("arrangement-file-report").textContent).toContain("1 imported track(s) still play built-in synthesizers");
  });
  it("says why a file it cannot read was refused, rather than doing nothing", async () => {
    renderView();
    createProject();
    pickInto(screen.getByTestId("arrangement-import-input"), new File(["nope"], "notes.txt", { type: "text/plain" }));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Import failed");
    });
    expect(screen.getByTestId("arrangement-file-report").textContent).toContain("notes.txt");
  });
});
describe("the Score tab's MusicXML entries", () => {
  beforeEach(() => {
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:test", revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  });
  const openScore = () => {
    renderView();
    createProject();
    const firstTrack = screen.getByTestId("arrangement-track-picker").querySelector("button")!;
    fireEvent.click(firstTrack);
    fireEvent.click(screen.getByTestId("arrangement-editor-score"));
    return firstTrack.textContent;
  };
  it("offers MusicXML export and import in the score's own header", () => {
    openScore();
    expect(screen.getByTestId("score-export-musicxml").textContent).toContain("Export MusicXML");
    expect(screen.getByTestId("score-import-musicxml").textContent).toContain("Import MusicXML");
    expect(screen.getByTestId("score-import-musicxml-input").getAttribute("accept")).toBe(".musicxml,.xml,.mxl");
  });
  it("writes the track's notes as MusicXML and reports the file", async () => {
    openScore();
    fireEvent.click(screen.getByTestId("score-export-musicxml"));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Exported");
    });
    expect(screen.getByTestId("arrangement-file-report").textContent).toContain(".musicxml");
  });
  it("imports a MusicXML document as a new track with its notes", async () => {
    openScore();
    const exported = await musicXmlFileFor([{ pitch: 67, startBeats: 0, lengthBeats: 1, velocity: 100 }], 1, { title: "Flute" });
    const before = screen.getByTestId("arrangement-track-picker").querySelectorAll("button").length;
    pickInto(screen.getByTestId("score-import-musicxml-input"), new File([exported.blob], "flute.musicxml", { type: "application/xml" }));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported flute.musicxml");
    });
    const picker = screen.getByTestId("arrangement-track-picker");
    expect(picker.textContent).toContain("Flute");
    expect(picker.querySelectorAll("button").length).toBe(before + 1);
    expect(screen.getByTestId("arrangement-file-report").textContent).toContain("1 note(s)");
  });
  it("asks which instrument each MusicXML part is, and turns the named part into a sampler track", async () => {
    openScore();
    pickInto(screen.getByTestId("score-import-musicxml-input"), twoPartMusicXmlFile("duet.musicxml"));
    await waitFor(() => {
      expect(screen.getByTestId("import-instrument-mapping")).toBeDefined();
    });
    const rows = mappingRows();
    expect(rows.map((row) => row.name)).toEqual(["钢琴", "贝斯"]);
    expect(rows.map((row) => row.notes)).toEqual(["1 note(s)", "1 note(s)"]);
    expect(rows.map((row) => row.value)).toEqual(["", ""]);
    expect((screen.getByTestId("import-mapping-confirm") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("import-mapping-select-0"), { target: { value: "piano_lead" } });
    expect(screen.getByTestId("import-mapping-target-0").textContent).toContain("salamander-grand");
    fireEvent.click(screen.getByTestId("import-mapping-confirm"));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported duet.musicxml");
    });
    const piano = (reported?.tracks ?? []).find((track) => track.name === "钢琴")!;
    const bass = (reported?.tracks ?? []).find((track) => track.name === "贝斯")!;
    expect(piano.instrument).toBe("piano_lead");
    expect(piano.kind).toBe("sampler");
    expect(piano.sample?.assetId).toBe("salamander-grand");
    expect(sampledAssetForLane({ track_id: "lead", instrument: piano.instrument })).toBe("salamander-grand");
    expect(sampledAssetForLane({ track_id: "lead", instrument: piano.instrument, sample: piano.sample })).toBe("salamander-grand");
    expect(bass.instrument).toBeUndefined();
    expect(bass.kind).toBe("synth");
    expect((screen.getByTestId(`track-kind-${piano.id}-header`) as HTMLSelectElement).value).toBe("sampler");
    expect((screen.getByTestId(`track-kind-${bass.id}-header`) as HTMLSelectElement).value).toBe("synth");
    const report = screen.getByTestId("arrangement-file-report").textContent ?? "";
    expect(report).toContain("1 imported track(s) are now sampler tracks playing the recording you chose");
    expect(report).toContain("1 imported track(s) still play built-in synthesizers");
    expect(report).toContain("贝斯");
  });
  it("asks the same question of a compressed .mxl, which is the same score in a zip", async () => {
    openScore();
    pickInto(screen.getByTestId("score-import-musicxml-input"), twoPartMusicXmlFile("duet.mxl", { zipped: true }));
    await waitFor(() => {
      expect(screen.getByTestId("import-instrument-mapping")).toBeDefined();
    });
    expect(mappingRows().map((row) => row.name)).toEqual(["钢琴", "贝斯"]);
    fireEvent.change(screen.getByTestId("import-mapping-select-1"), { target: { value: "walking_upright" } });
    fireEvent.click(screen.getByTestId("import-mapping-confirm"));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported duet.mxl");
    });
    const bass = (reported?.tracks ?? []).find((track) => track.name === "贝斯")!;
    expect(bass.kind).toBe("sampler");
    expect(bass.sample?.assetId).toBe("dsmolken-double-bass:d-smolken-rubner-bass-pizz");
  });
  it("keeps a single-part MusicXML placing straight away, and says the track is still a synthesizer", async () => {
    openScore();
    const exported = await musicXmlFileFor([{ pitch: 67, startBeats: 0, lengthBeats: 1, velocity: 100 }], 1, { title: "Flute" });
    pickInto(screen.getByTestId("score-import-musicxml-input"), new File([exported.blob], "flute.musicxml", { type: "application/xml" }));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported flute.musicxml");
    });
    expect(screen.queryByTestId("import-instrument-mapping")).toBeNull();
    expect(screen.getByTestId("arrangement-file-report").textContent).toContain("1 imported track(s) still play built-in synthesizers");
    expect((reported?.tracks ?? []).find((track) => track.name === "Flute")!.kind).toBe("synth");
  });
  it("says what a MusicXML document could not carry, rather than importing it in silence", async () => {
    openScore();
    const graceDocument = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <note><grace/><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>
  </measure></part>
</score-partwise>`;
    pickInto(screen.getByTestId("score-import-musicxml-input"), new File([graceDocument], "grace.musicxml", { type: "application/xml" }));
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Imported grace.musicxml");
    });
    const report = screen.getByTestId("arrangement-file-report").textContent ?? "";
    expect(report).toContain("could not be carried exactly");
    expect(report).toContain("grace note");
  });
  it("refuses a MusicXML shape the reader does not implement, with the reader's own sentence", async () => {
    openScore();
    pickInto(
      screen.getByTestId("score-import-musicxml-input"),
      new File(['<?xml version="1.0"?><score-timewise version="4.0"></score-timewise>'], "timewise.musicxml", { type: "application/xml" })
    );
    await waitFor(() => {
      expect(screen.getByTestId("arrangement-file-report").textContent).toContain("Import failed");
    });
    const report = screen.getByTestId("arrangement-file-report").textContent ?? "";
    expect(report).toContain("unsupported MusicXML root");
    expect(report).toContain("score-partwise");
    expect(screen.queryByTestId("import-instrument-mapping")).toBeNull();
  });
});
