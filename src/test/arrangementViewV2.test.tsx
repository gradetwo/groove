import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import React from "react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { createArrangementFromTemplate } from "../data/arrangementEdits";
import { GENRES_MAP } from "../data/genres";
import { patternFromGenre } from "../data/genreMix";
import { arrangementSeededFromGenre, projectSongToV2 } from "../data/arrangementProjection";
import type { ArrangementV2 } from "../types/arrangementV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const renderView = (ui: React.ReactElement) => {
  localStorage.setItem("groove_language", "en");
  return render(<LanguageProvider>{ui}</LanguageProvider>);
};
const noCapture = () => new Promise<never>(() => undefined);
describe("ArrangementViewV2", () => {
  it("shows a track added through the list, in the same arrangement the picker reads", () => {
    renderView(<ArrangementViewV2 songId="s" capture={noCapture} />);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getAllByRole("button", { name: "+ Sampler" })[0]!);
    expect(screen.getByTestId("arrangement-track-picker").textContent).toContain("sampler");
  });
  it("says nothing is selected rather than showing an empty panel", () => {
    renderView(<ArrangementViewV2 songId="s" capture={noCapture} />);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(screen.getByTestId("arrangement-detail").textContent).toMatch(/Select a track/);
  });
  it("drops the selection when the selected track is removed, so the take selector cannot describe a track that is gone", () => {
    renderView(<ArrangementViewV2 songId="s" capture={noCapture} />);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getAllByRole("button", { name: "+ Sampler" })[0]!);
    expect(screen.getByTestId("take-selector-v2")).toBeDefined();
    const removers = screen.getAllByRole("button", { name: "×" });
    fireEvent.click(removers[removers.length - 1]!);
    expect(screen.getByTestId("arrangement-detail").textContent).toMatch(/Select a track/);
  });
});
describe("the play button and the engine seam", () => {
  const chooserThrough = () => {
    renderView(<ArrangementViewV2 songId="s" capture={noCapture} />);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
  };
  it("is disabled and says why when no engine is connected, rather than looking broken", () => {
    chooserThrough();
    const play = screen.getByRole("button", { name: /Play/ }) as HTMLButtonElement;
    expect(play.disabled).toBe(true);
    expect(screen.getByTestId("arrangement-transport").textContent).toMatch(/not connected yet/);
  });
  it("hands the arrangement to the injected engine and reports what it planned, including zero", async () => {
    const play = vi.fn(async () => ({ planned: 0 }));
    renderView(<ArrangementViewV2 songId="s" capture={noCapture} player={{ play, pause: vi.fn(() => 0) }} />);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getByRole("button", { name: /Play/ }));
    await screen.findByTestId("arrangement-played");
    const label = screen.getByTestId("arrangement-played").textContent ?? "";
    expect(label).toMatch(/planned 0 active step/);
    expect(label, "the notes are shown beside the steps, so the two numbers cannot be confused").toMatch(/4 notes/);
  });
});
describe("the arrangement a host hands in, and what the host is told", () => {
  it("⭐ opens straight into the arrangement when a project is handed in, with no chooser over it", () => {
    const stored = createArrangementFromTemplate("new", "drums-bass");
    renderView(<ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={stored} />);
    expect(screen.queryByRole("button", { name: "Create" })).toBeNull();
    expect(screen.getByTestId("arrangement-view-v2")).toBeDefined();
    expect(screen.getByTestId("arrangement-track-picker").textContent).toContain("Drums");
    expect(screen.getByTestId("arrangement-track-picker").textContent).toContain("Bass");
  });
  it("⭐ reports the arrangement it holds, including the first one, so a restored project is stored again rather than only read", () => {
    const stored = createArrangementFromTemplate("new", "drums-bass");
    const onArrangementChange = vi.fn();
    renderView(<ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={stored} onArrangementChange={onArrangementChange} />);
    expect(onArrangementChange).toHaveBeenCalledWith(stored);
    const before = onArrangementChange.mock.calls.length;
    fireEvent.click(screen.getAllByRole("button", { name: "+ Sampler" })[0]!);
    expect(onArrangementChange.mock.calls.length).toBeGreaterThan(before);
    expect(onArrangementChange.mock.calls.at(-1)?.[0].tracks.length).toBe(stored.tracks.length + 1);
  });
  it("⭐ hands the panel's name to the host at Create, which is the only moment a name and an arrangement exist together", () => {
    const onCreateProject = vi.fn();
    renderView(<ArrangementViewV2 songId="new" capture={noCapture} onCreateProject={onCreateProject} />);
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Evening Tune" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreateProject).toHaveBeenCalledTimes(1);
    expect(onCreateProject.mock.calls[0]![0]).toBe("Evening Tune");
    expect(onCreateProject.mock.calls[0]![1].tracks.length).toBeGreaterThan(0);
  });
  it("⭐ starts from a genre, and what it creates is the genre's music rather than a template's", async () => {
    const onCreateProject = vi.fn();
    renderView(<ArrangementViewV2 songId="new" capture={noCapture} onCreateProject={onCreateProject} />);
    const genre = Object.values(GENRES_MAP)[0]!;
    expect(screen.getByTestId(`genre-${genre.id}`)).toBeDefined();
    const create = screen.getByRole("button", { name: "Create" });
    fireEvent.click(screen.getByTestId(`genre-${genre.id}`));
    fireEvent.click(create);
    await waitFor(() => expect(onCreateProject).toHaveBeenCalledTimes(1));
    const notes = (value: ArrangementV2) => Object.values(value.notesByTrack ?? {}).flat();
    const expected = projectSongToV2({ id: "new", clips: { A: patternFromGenre(genre) } });
    const arrangement = onCreateProject.mock.calls[0]![1] as ArrangementV2;
    expect(arrangement.tracks.map((track) => track.name)).toEqual(expected.tracks.map((track) => track.name));
    expect(notes(arrangement).length).toBe(notes(expected).length);
  });
  it("⭐ offers a velocity ramp and a length quantiser on the arrangement it shows", () => {
    const seeded = arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!);
    renderView(<ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={seeded} />);
    expect(screen.getByRole("button", { name: "Ramp velocity" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Quantize lengths" })).toBeDefined();
  });
  it("⭐ a genre project arrives with the genre's notes, not only its tracks", () => {
    const seeded = arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!);
    const notes = Object.values(seeded.notesByTrack ?? {}).flat();
    expect(seeded.tracks.length).toBeGreaterThan(0);
    expect(notes.length).toBeGreaterThan(0);
    expect(Math.min(...notes.map((note) => note.startBeats))).toBe(0);
  });
  it("⭐ ramps velocity from first to last, and puts lengths on the grid without moving a start", () => {
    const seeded = arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!);
    const onArrangementChange = vi.fn();
    renderView(
      <ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={seeded} onArrangementChange={onArrangementChange} />
    );
    const read = () => onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    const notesOf = (value: ArrangementV2) => Object.values(value.notesByTrack ?? {}).flat();
    fireEvent.click(screen.getByTestId("arrangement-ramp-velocity"));
    const ramped = read();
    const byStart = [...notesOf(ramped)].sort((a, b) => a.startBeats - b.startBeats);
    expect(byStart.length).toBeGreaterThan(1);
    const lowest = Math.min(...byStart.map((note) => note.velocity ?? 0));
    const highest = Math.max(...byStart.map((note) => note.velocity ?? 0));
    expect(lowest).toBe(40);
    expect(highest).toBe(120);
    const startsBefore = notesOf(ramped).map((note) => note.startBeats).sort();
    fireEvent.click(screen.getByTestId("arrangement-quantize-lengths"));
    const quantised = read();
    expect(notesOf(quantised).map((note) => note.startBeats).sort()).toEqual(startsBefore);
    for (const note of notesOf(quantised)) {
      expect(note.lengthBeats).toBeGreaterThan(0);
      expect(Math.abs(note.lengthBeats / 0.25 - Math.round(note.lengthBeats / 0.25))).toBeLessThan(1e-9);
    }
  });
  it("⭐ says why an unreadable project is not shown, instead of drawing a chooser in silence over work that still exists", () => {
    renderView(<ArrangementViewV2 songId="new" capture={noCapture} loadProblem='track "Bass" names kind "instrument", which this build does not have' />);
    const alert = screen.getByTestId("arrangement-load-problem");
    expect(alert.textContent).toContain("instrument");
  });
});
describe("copying what the roll has marked", () => {
  it("⭐ copies the marked notes by the span they cover, and leaves the originals in place", () => {
    const seeded = arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!);
    const track = seeded.tracks[0]!;
    const notes = seeded.notesByTrack?.[track.id] ?? [];
    const first = notes[0]!;
    const second = notes.find((note) => note.startBeats > first.startBeats)!;
    const stepOf = (beats: number) => Math.round(beats / 0.25);
    const onArrangementChange = vi.fn();
    renderView(
      <ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={seeded} onArrangementChange={onArrangementChange} />
    );
    fireEvent.click(within(screen.getByTestId("arrangement-track-picker")).getByText(track.name));
    const cell = (pitch: number, step: number) => screen.getByTestId(`roll-cell-${pitch}-${step}`);
    expect(screen.queryByTestId("roll-selection-velocity")).toBeNull();
    fireEvent.pointerDown(cell(first.pitch, stepOf(first.startBeats)));
    fireEvent.pointerEnter(cell(second.pitch, stepOf(second.startBeats)));
    fireEvent.pointerUp(cell(second.pitch, stepOf(second.startBeats)));
    fireEvent.click(screen.getByTestId("arrangement-copy-selection"));
    const after = onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    const landed = after.notesByTrack?.[track.id] ?? [];
    const delta = second.startBeats - first.startBeats;
    expect(landed.some((note) => note.pitch === first.pitch && note.startBeats === first.startBeats)).toBe(true);
    expect(landed.some((note) => note.pitch === first.pitch && note.startBeats === first.startBeats + delta)).toBe(true);
    const velocitySlider = screen.getByTestId("arrangement-selection-velocity") as HTMLInputElement;
    expect(velocitySlider.disabled).toBe(false);
    fireEvent.change(velocitySlider, { target: { value: "42" } });
    const reVoiced = onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    const markedNote = (reVoiced.notesByTrack?.[track.id] ?? []).find(
      (note) => note.pitch === first.pitch && note.startBeats === first.startBeats
    );
    expect(markedNote?.velocity).toBe(42);
    const rollVelocity = screen.getByTestId("roll-selection-velocity") as HTMLInputElement;
    expect(Number(rollVelocity.value)).toBe(42);
    fireEvent.change(rollVelocity, { target: { value: "88" } });
    const reVoicedAgain = onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    expect(
      (reVoicedAgain.notesByTrack?.[track.id] ?? []).find(
        (note) => note.pitch === first.pitch && note.startBeats === first.startBeats
      )?.velocity
    ).toBe(88);
  });
});
describe("making the marked notes reach", () => {
  it("⭐ stretches the earlier marked note to where the next one starts", () => {
    const seeded = arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!);
    const track = seeded.tracks[0]!;
    const notes = seeded.notesByTrack?.[track.id] ?? [];
    const first = notes[0]!;
    const second = notes.find((note) => note.startBeats > first.startBeats)!;
    const stepOf = (beats: number) => Math.round(beats / 0.25);
    const onArrangementChange = vi.fn();
    renderView(
      <ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={seeded} onArrangementChange={onArrangementChange} />
    );
    fireEvent.click(within(screen.getByTestId("arrangement-track-picker")).getByText(track.name));
    const cell = (pitch: number, step: number) => screen.getByTestId(`roll-cell-${pitch}-${step}`);
    fireEvent.pointerDown(cell(first.pitch, stepOf(first.startBeats)));
    fireEvent.pointerEnter(cell(second.pitch, stepOf(second.startBeats)));
    fireEvent.pointerUp(cell(second.pitch, stepOf(second.startBeats)));
    fireEvent.click(screen.getByTestId("arrangement-legato-selection"));
    const after = onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    const landed = after.notesByTrack?.[track.id] ?? [];
    const stretched = landed.find((note) => note.pitch === first.pitch && note.startBeats === first.startBeats)!;
    expect(stretched.lengthBeats).toBeCloseTo(second.startBeats - first.startBeats, 6);
    expect(landed.length).toBe(notes.length);
  });
});
describe("arpeggiating the marks", () => {
  it("⭐ takes a marked chord apart in time", () => {
    const seeded = arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!);
    const track = seeded.tracks.find((candidate) =>
      (seeded.notesByTrack?.[candidate.id] ?? []).some(
        (note, _index, all) => all.filter((other) => other.startBeats === note.startBeats).length > 1
      )
    )!;
    expect(track, "no track in this genre holds a chord — the criterion needs one").toBeDefined();
    const notes = seeded.notesByTrack?.[track.id] ?? [];
    const chordStart = notes.find((note) => notes.filter((other) => other.startBeats === note.startBeats).length > 1)!.startBeats;
    const chord = notes.filter((note) => note.startBeats === chordStart);
    const later = notes.find((note) => note.startBeats > chordStart)!;
    const stepOf = (beats: number) => Math.round(beats / 0.25);
    const onArrangementChange = vi.fn();
    renderView(
      <ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={seeded} onArrangementChange={onArrangementChange} />
    );
    fireEvent.click(within(screen.getByTestId("arrangement-track-picker")).getByText(track.name));
    const cell = (pitch: number, step: number) => screen.getByTestId(`roll-cell-${pitch}-${step}`);
    fireEvent.pointerDown(cell(chord[0]!.pitch, stepOf(chordStart)));
    fireEvent.pointerEnter(cell(later.pitch, stepOf(later.startBeats)));
    fireEvent.pointerUp(cell(later.pitch, stepOf(later.startBeats)));
    fireEvent.click(screen.getByTestId("arrangement-arpeggiate-selection"));
    const after = onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    const landed = after.notesByTrack?.[track.id] ?? [];
    const atChordStart = landed.filter(
      (note) => note.startBeats === chordStart && chord.some((member) => member.pitch === note.pitch)
    );
    expect(atChordStart.length).toBeLessThan(chord.length);
    expect(landed.length).toBe(notes.length);
  });
});
describe("stamping a chord on the marks", () => {
  it("⭐ leaves a chord where the mark's start was, and touches nowhere else", () => {
    const seeded = arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!);
    const track = seeded.tracks.find((candidate) => (seeded.notesByTrack?.[candidate.id] ?? []).length > 1)!;
    const notes = seeded.notesByTrack?.[track.id] ?? [];
    const first = notes[0]!;
    const later = notes.find((note) => note.startBeats > first.startBeats)!;
    const othersBefore = notes
      .filter((note) => note.startBeats !== first.startBeats)
      .map((note) => `${note.pitch}@${note.startBeats}`)
      .sort();
    const stepOf = (beats: number) => Math.round(beats / 0.25);
    const onArrangementChange = vi.fn();
    renderView(
      <ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={seeded} onArrangementChange={onArrangementChange} />
    );
    fireEvent.click(within(screen.getByTestId("arrangement-track-picker")).getByText(track.name));
    const cell = (pitch: number, step: number) => screen.getByTestId(`roll-cell-${pitch}-${step}`);
    fireEvent.pointerDown(cell(first.pitch, stepOf(first.startBeats)));
    fireEvent.pointerEnter(cell(later.pitch, stepOf(later.startBeats)));
    fireEvent.pointerUp(cell(later.pitch, stepOf(later.startBeats)));
    fireEvent.click(screen.getByTestId("arrangement-stamp-chord"));
    const after = onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    const landed = after.notesByTrack?.[track.id] ?? [];
    expect(landed.filter((note) => note.startBeats === first.startBeats).length).toBeGreaterThanOrEqual(3);
    expect(
      landed.filter((note) => note.startBeats !== first.startBeats).map((note) => `${note.pitch}@${note.startBeats}`).sort()
    ).toEqual(othersBefore);
  });
});
describe("choosing an arrangement form", () => {
  it("⭐ writes the form's length and leaves every note alone", () => {
    const seeded = arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!);
    const onArrangementChange = vi.fn();
    renderView(
      <ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={seeded} onArrangementChange={onArrangementChange} />
    );
    fireEvent.click(screen.getByTestId("arrangement-form-club"));
    const club = onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    expect(club.bars).toBe(40);
    const shapeOf = (a: ArrangementV2) =>
      (a.notesByTrack?.[seeded.tracks[0]!.id] ?? [])
        .map((note) => `${note.pitch}@${note.startBeats}+${note.lengthBeats}`)
        .sort();
    expect(shapeOf(club)).toEqual(shapeOf(seeded));
    fireEvent.click(screen.getByTestId("arrangement-form-loop"));
    const loop = onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    const trackId = seeded.tracks[0]!.id;
    expect(loop.bars).toBe(4);
    const shape = (a: ArrangementV2) =>
      (a.notesByTrack?.[trackId] ?? []).map((note) => `${note.pitch}@${note.startBeats}+${note.lengthBeats}`).sort();
    expect(shape(loop)).toEqual(shape(club));
    expect(shape(club)).toEqual(shape(seeded));
  });
});
describe("transposing a marked span", () => {
  it("⭐ lifts the marked notes by the stated interval and leaves the rest alone", () => {
    const seeded = arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!);
    const track = seeded.tracks[0]!;
    const notes = seeded.notesByTrack?.[track.id] ?? [];
    const first = notes[0]!;
    const second = notes.find((note) => note.startBeats > first.startBeats)!;
    const stepOf = (beats: number) => Math.round(beats / 0.25);
    const onArrangementChange = vi.fn();
    renderView(
      <ArrangementViewV2 songId="new" capture={noCapture} initialArrangement={seeded} onArrangementChange={onArrangementChange} />
    );
    fireEvent.click(within(screen.getByTestId("arrangement-track-picker")).getByText(track.name));
    const cell = (pitch: number, step: number) => screen.getByTestId(`roll-cell-${pitch}-${step}`);
    fireEvent.pointerDown(cell(first.pitch, stepOf(first.startBeats)));
    fireEvent.pointerEnter(cell(second.pitch, stepOf(second.startBeats)));
    fireEvent.pointerUp(cell(second.pitch, stepOf(second.startBeats)));
    fireEvent.change(screen.getByTestId("arrangement-transpose-semitones"), { target: { value: "12" } });
    fireEvent.click(screen.getByTestId("arrangement-transpose-apply"));
    const after = onArrangementChange.mock.calls.at(-1)?.[0] as ArrangementV2;
    const landed = after.notesByTrack?.[track.id] ?? [];
    const lifted = landed.find((note) => note.startBeats === first.startBeats && note.pitch === first.pitch + 12);
    expect(lifted, "the marked note did not rise by the interval").toBeDefined();
    const untouched = landed.find((note) => note.startBeats > second.startBeats);
    if (untouched) {
      const before = notes.find((note) => note.startBeats === untouched.startBeats)!;
      expect(untouched.pitch).toBe(before.pitch);
    }
  });
  it("⭐ the collapsed list's summary reads as a disclosure, not as a second heading", () => {
    const locale = readFileSync(resolve(__dirname, "../i18n/locales/common.ts"), "utf8");
    const at = locale.indexOf("arrangement_track_list_summary:");
    expect(at, "the string exists").toBeGreaterThan(-1);
    const line = locale.slice(at, at + 260);
    expect(line, "English names the control").toMatch(/"Show the track list/);
    expect(line, "and so does Chinese").toMatch(/显示轨道列表/);
    const view = readFileSync(resolve(__dirname, "../components/arrangement/ArrangementViewV2.tsx"), "utf8");
    expect(view, "it is the summary of a disclosure").toMatch(/<summary[^>]*>\s*\{t\("arrangement_track_list_summary"/);
  });
  it("⭐ a drum track is told what it is, not asked for a sampler it can never use", () => {
    const locale = readFileSync(resolve(__dirname, "../i18n/locales/common.ts"), "utf8");
    const at = locale.indexOf("keyboard_needs_drumkit:");
    expect(at, "the sentence exists").toBeGreaterThan(-1);
    const block = locale.slice(at, at + 360);
    expect(block, "English names the built-in kit").toMatch(/built-in kit/i);
    expect(block, "and says roles are what you pick").toMatch(/roles/);
    expect(block, "Chinese says the same").toMatch(/内置套鼓/);
    const view = readFileSync(resolve(__dirname, "../components/arrangement/ArrangementViewV2.tsx"), "utf8");
    expect(view, "a drumkit track gets its own message").toMatch(/selected\.kind === "drumkit"[\s\S]{0,80}keyboard_needs_drumkit/);
    expect(view, "and a sampler still gets its own").toContain("keyboard_needs_instrument");
  });
});
