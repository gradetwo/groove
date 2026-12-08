import { stepCountFor, stepsPerBarFor } from "../src/data/noteEvents";
import { findGenre } from "./library";
import { patternFromGenre } from "../src/data/genreMix";
import { arrangementSeededFromGenre } from "../src/data/arrangementProjection";
import { toMusicXml, toMusicXmlScore } from "../src/data/musicxml";
import { fromMusicXml, fromMusicXmlBytes } from "../src/data/musicxmlImport";
import type { ImportedPart } from "../src/data/musicxmlImport";
import { fromMidi } from "../src/data/midiToArrangement";
import type { MidiArrangementImport } from "../src/data/midiToArrangement";
import { DEFAULT_NOTE_CONVENTION, noteName, type NoteConvention } from "../src/data/pitchTruth";
import { fromLogicProjectBase64 } from "../src/data/logicToArrangement";
import { logicProjectBundle } from "../src/data/arrangementToLogic";
import { arrangementToMidi } from "../src/data/arrangementToMidi";
import type { MusicXmlImport } from "../src/data/musicxmlImport";
import {
  TEMPLATES,
  addTake,
  addTrack,
  addTrackNote,
  addTrackNotes,
  assignTakeToRange,
  changeTrackKind,
  carriesStarterNotes,
  createArrangement,
  createArrangementFromTemplate,
  moveTrackNote,
  removeTrack,
  removeTrackNote,
  renameTrack,
  selectTrackTake,
  setCollapsed,
  setArrangementBars,
  setArrangementTempo,
  setArrangementTempoMap,
  setTrackFlag,
  setArrangementTimeSignature,
  setTrackAutomation,
  setTrackGain,
  setTrackNoteLength,
  setTrackNoteVelocity,
  setTrackPan,
  setTrackParent,
  setTrackSends,
  setTrackInsert,
  setTrackRegion,
  setTrackSample,
  setTrackSteps,
  quantizeArrangementNoteLengths,
  transposeNotesInRange,
  varyArrangementNotes,
  setTrackInstrument,
} from "../src/data/arrangementEdits";
import type { TrackInsertPatch } from "../src/data/trackInsert";
import { MASTER_DEFAULTS, normaliseMasterSettings, type MasterSettings } from "../src/data/masterSettings";
import { normaliseEffectsOverrides, type EffectsOverrides } from "../src/data/effectsOverrides";
import type { AutomationParameter } from "../src/data/automation";
import type { SequencerPattern } from "../src/types/genre";
import type { ArrangementV2, NoteEvent, TrackKindV2, TrackV2 } from "../src/types/arrangementV2";
import type { PlannedTake } from "../src/data/takePlanning";
import { flattenArrangementV2, laneInstrumentForTrack, laneRoleForTrack } from "../src/data/arrangementCompile";
import { resolveInstrumentPresetKey } from "../src/audio/instrumentPresets";
import { SAMPLED_INSTRUMENT_SYNTHS, sampledAssetForLane, sampledInstrumentFor, sampledInstrumentGapReason } from "../src/data/sampledInstruments";
import { playableTechniques, type StringTechniqueProgram } from "../src/data/stringTechniques";
import { placementForPart, placementForTrack, type SituationPlacement, type StringSituationSpec } from "../src/data/stringSituation";
import { barsCoveringNotes, importedPartVoice, importedTempoAndMeter } from "../src/data/arrangementImport";
import { DEFAULT_SYNTH_PRESETS } from "../src/audio/PolySynth";
import { stepsFromNotes, STEPS_PER_BEAT } from "../src/data/noteEvents";
import { beatsPerBar } from "../src/data/genreExpression";
import type { FlattenedSong } from "../src/data/songFlatten";
// The map is deliberately not persisted: the application owns projects, and this is a scratchpad for one session.
const arrangements = new Map<string, ArrangementV2>();
const masterSettingsByArrangement = new Map<string, MasterSettings>();
const effectsOverridesByArrangement = new Map<string, EffectsOverrides>();
let idSequence = 0;
export function clearMcpArrangements(): void {
  arrangements.clear();
  idSequence = 0;
}
export function getMcpArrangement(arrangementId: string): ArrangementV2 | undefined {
  return arrangements.get(arrangementId);
}
let importSequence = 0;
export function putMcpArrangement(
  arrangement: ArrangementV2,
  id = `imported-${Date.now().toString(36)}-${(importSequence++).toString(36)}`
): ArrangementSummary {
  arrangements.set(id, arrangement);
  return summariseArrangement(id, arrangement);
}
export function undoMcpArrangement(arrangementId: string, steps = 1): ArrangementEditResult {
  const entries = arrangementHistory.get(arrangementId);
  if (!entries?.length) {
    throw new Error(`nothing to undo for "${arrangementId}" — it has not been changed since it was created`);
  }
  const take = Math.max(1, Math.min(Math.floor(steps), entries.length));
  const before = entries[entries.length - take]!;
  arrangementHistory.set(arrangementId, entries.slice(0, entries.length - take));
  arrangements.set(arrangementId, before);
  return { summary: summariseArrangement(arrangementId, before), problems: [] };
}
const TRACK_KINDS: readonly TrackKindV2[] = ["drumkit", "synth", "sampler", "fx", "folder"];
export interface ArrangementEditResult { summary: ArrangementSummary; problems: string[]; changedNotes?: number; }
export interface ArrangementTrackSummary {
  id: string;
  kind: TrackKindV2;
  name: string;
  muted: boolean;
  soloed: boolean;
  collapsed: boolean;
  sound: ArrangementTrackSound;
  gainDb?: number;
  pan?: number;
  parentId?: string;
  sampleAssetId?: string;
  steps: number[];
  notes: Array<{ pitch: number; startBeats: number; lengthBeats: number; velocity: number }>;
  stepsOn: number;
  takes: string[];
  selectedTakeId?: string;
}
export interface ArrangementTrackSound {
  source: "catalogue-asset" | "builtin-synth" | "builtin-drums" | "silent";
  assetId?: string;
  presetKey?: string;
  presetName?: string;
  selectable: boolean;
  detail: string;
  guidance?: string;
}
function soundForTrack(track: TrackV2): ArrangementTrackSound {
  const role = laneRoleForTrack(track);
  if (role === undefined) {
    return { source: "silent", selectable: false, detail: "a folder groups without sounding" };
  }
  if (track.kind === "sampler") {
    if (!track.sample) {
      return {
        source: "silent",
        selectable: true,
        detail: "a sampler with no catalogue asset, so it is silent",
        guidance: "give it one with set_arrangement_track_asset, or re-create it with add_arrangement_track {kind:\"sampler\", assetId:\"…\"}",
      };
    }
    return {
      source: "catalogue-asset",
      assetId: track.sample.assetId,
      selectable: true,
      detail: `plays catalogue asset "${track.sample.assetId}"`,
    };
  }
  const laneInstrument = laneInstrumentForTrack(track);
  const presetKey = resolveInstrumentPresetKey(laneInstrument, role);
  const presetName = DEFAULT_SYNTH_PRESETS[presetKey]?.name ?? presetKey;
  const sampledAsset = sampledAssetForLane({ track_id: role, instrument: laneInstrument, sample: track.sample });
  if (sampledAsset) {
    return {
      source: "catalogue-asset",
      assetId: sampledAsset,
      selectable: false,
      detail: `plays the catalogue recording "${sampledAsset}" through the sampled path, resolved from the instrument "${laneInstrument}" — a configured sample mirror must serve it, or the lane falls back to the built-in preset. The instrument is chosen when the track is added (add_arrangement_track {kind:"synth", instrument:"…"}); nothing changes it afterwards`,
      guidance: `to change what this lane sounds, add the track again with a different instrument from list_arrangement_instruments's mappedInstruments, or use kind:"sampler" and point set_arrangement_track_asset at a catalogue asset`,
    };
  }
  if (track.kind === "drumkit") {
    return { source: "builtin-drums", selectable: false, detail: "the built-in drum voices (kick/snare/hat synthesis), not a sampled kit" };
  }
  const gapReason = sampledInstrumentGapReason(laneInstrument);
  if (track.kind === "fx") {
    return { source: "builtin-synth", presetKey, presetName, selectable: false, detail: `built-in synth preset "${presetName}" (${presetKey})` };
  }
  return {
    source: "builtin-synth",
    presetKey,
    presetName,
    selectable: false,
    detail: `built-in synth preset "${presetName}" (${presetKey}) — fixed, and not a sampled instrument`,
    guidance: gapReason
      ? `no catalogue recording is mapped for the instrument "${laneInstrument}" (${gapReason}), so this lane already has the best voice available — mirror a library that carries one and add a row to src/data/sampledInstruments.ts, or use kind:"sampler" with an asset from list_arrangement_instruments`
      : `a synth track's timbre cannot be pointed at a recorded instrument; for a real piano, strings or bass add a track with kind:"sampler" and give it an asset (add_arrangement_track {kind:"sampler", assetId:"…"}; list_arrangement_instruments lists the ids)`,
  };
}
export interface ArrangementSummary {
  arrangementId: string;
  songId: string;
  trackCount: number;
  tracks: ArrangementTrackSummary[];
  templates: string[];
  master: MasterSettings;
  effects: EffectsOverrides;
  bars?: number;
  bpm?: number;
  noteConvention?: NoteConvention;
  pitchNote?: string;
  steps: number;
  name?: string;
  problems: string[];
}
function requireArrangement(arrangementId: string): ArrangementV2 {
  const arrangement = arrangements.get(arrangementId);
  if (!arrangement) throw new Error(`unknown arrangementId "${arrangementId}" — create one with create_arrangement`);
  return arrangement;
}
function summariseTrack(track: TrackV2, arrangement: ArrangementV2): ArrangementTrackSummary {
  const notes = arrangement.notesByTrack?.[track.id] ?? [];
  const { steps } = stepsFromNotes(notes, Math.max(16, ...notes.map((note) => Math.round(note.startBeats * STEPS_PER_BEAT) + 1)));
  return {
    id: track.id,
    kind: track.kind,
    name: track.name,
    muted: track.muted === true,
    soloed: track.soloed === true,
    collapsed: track.collapsed === true,
    ...(track.gainDb === undefined ? {} : { gainDb: track.gainDb }),
    ...(track.pan === undefined ? {} : { pan: track.pan }),
    ...(track.sendA === undefined ? {} : { sendA: track.sendA }),
    ...(track.sendB === undefined ? {} : { sendB: track.sendB }),
    ...(track.parentId ? { parentId: track.parentId } : {}),
    ...(track.sample ? { sampleAssetId: track.sample.assetId } : {}),
    sound: soundForTrack(track),
    steps,
    stepsOn: steps.filter((value) => value !== 0).length,
    notes: notes.map((note) => ({ pitch: note.pitch, startBeats: note.startBeats, lengthBeats: note.lengthBeats, velocity: note.velocity })),
    takes: (track.takes ?? []).map((take) => take.id),
    ...(track.selectedTakeId ? { selectedTakeId: track.selectedTakeId } : {}),
  };
}
export function masterSettingsForRender(arrangementId: string): MasterSettings {
  return masterSettingsByArrangement.get(arrangementId) ?? MASTER_DEFAULTS;
}
export function effectsOverridesForRender(arrangementId: string): EffectsOverrides {
  return effectsOverridesByArrangement.get(arrangementId) ?? {};
}
export function setMcpEffectsOverrides(arrangementId: string, patch: unknown): ArrangementEditResult {
  const current = getMcpArrangement(arrangementId);
  if (!current) throw new Error(`no arrangement "${arrangementId}" — create one first`);
  const merged = normaliseEffectsOverrides({ ...effectsOverridesForRender(arrangementId), ...(patch as EffectsOverrides | undefined) });
  effectsOverridesByArrangement.set(arrangementId, merged);
  return { summary: summariseArrangement(arrangementId, current), problems: [] };
}
export function setMcpMasterSettings(arrangementId: string, patch: unknown): ArrangementEditResult {
  const current = getMcpArrangement(arrangementId);
  if (!current) throw new Error(`no arrangement "${arrangementId}" — create one first`);
  const merged = normaliseMasterSettings({ ...masterSettingsForRender(arrangementId), ...(patch as Partial<MasterSettings> | undefined) });
  masterSettingsByArrangement.set(arrangementId, merged);
  return { summary: summariseArrangement(arrangementId, current), problems: [] };
}
export function summariseArrangement(arrangementId: string, arrangement: ArrangementV2): ArrangementSummary {
  const problems: string[] = [];
  if (arrangement.tracks.length === 0) problems.push("the arrangement has no tracks, so it would render nothing");
  for (const track of arrangement.tracks) {
    if (track.kind === "sampler" && !track.sample) problems.push(`"${track.name}" is a sampler with no catalogue asset, so it will be silent`);
    const sound = soundForTrack(track);
    if (track.kind === "synth" && sound.source !== "catalogue-asset") {
      problems.push(
        `"${track.name}" is a synth track and sounds through the built-in preset "${sound.presetName}" (${sound.presetKey}): a synth's timbre cannot be pointed at a recorded instrument. For a real piano, strings or bass, add a track with kind:"sampler" and give it an asset — add_arrangement_track {kind:"sampler", assetId:"<id>"}, with the ids from list_arrangement_instruments`
      );
    }
    if (carriesStarterNotes(track.kind, arrangement.notesByTrack?.[track.id])) {
      problems.push(
        `"${track.name}" still holds the ${(arrangement.notesByTrack?.[track.id] ?? []).length} starter note(s) its kind is created with, which the caller did not write — clear or keep them deliberately`
      );
    }
    if (track.parentId && !arrangement.tracks.some((candidate) => candidate.id === track.parentId)) {
      problems.push(`"${track.name}" names a folder that is not there`);
    }
    /**
     * ⭐ **A chord in a step column loses notes, and now says so.**
     *
     * This model holds notes, so several may start together; the engine's lanes trigger at **one pitch per step**, and
     * `stepsFromNotes` keeps the lowest (its own comment says why). Making the lane play the whole stack would change
     * what every existing chord sounds like — a product decision, not taken here. What is taken is the silence: a
     * creator who writes a chord learns which column lost which pitches, in the same `problems` list that names a
     * sampler with no instrument. Deletion test: remove this branch and the criterion in
     * `src/test/mcpArrangement.test.ts` goes red.
     */
    /**
     * ⭐ **The notice that used to stand here is gone, because the loss it named is gone.**
     *
     * It read "a step column keeps one pitch … the render plays one note there", which was true while the
     * offline lane read the flattened singular `pitch`: `stepsFromNotes` keeps the lowest, so a chord reached
     * the lane as one note. **The model had already promised otherwise** — `SequencerTrack.pitches` is documented
     * as "every note sounding on a step, as a stack — the chord", with `pitch` kept as the root and "when
     * `pitches` is present the renderers play it verbatim instead of expanding `pitch` themselves", precisely so
     * that stored chords are not voiced twice and the piano roll "would [not] disagree with what is heard".
     * The offline lane was the renderer that did not honour that, so the piano roll drew the chord while the
     * render played its lowest note. This is a contract the lane now keeps rather than a new decision: it reads
     * the stack and starts every note in it, and `arrangementCompile` carries the stack it was already given.
     * Reporting a column as lost after that would be a false report, which is its own defect.
     *
     * The guard moved to where the behaviour lives: `src/test/audioLaneOfflineRender.test.ts` asserts that a
     * column holding three notes starts three voices on the same frame, so reverting the stack turns it red.
     * `collapsedNoteColumns` stays in `noteEvents` — its meaning did not change — for whoever needs the
     * detector again.
     */
  }
  const allNotes = Object.values(arrangement.notesByTrack ?? {}).flatMap((notes) => notes ?? []);
  return {
    ...(arrangement.name === undefined ? {} : { name: arrangement.name }),
    arrangementId,
    songId: arrangement.songId,
    ...(arrangement.bars === undefined ? {} : { bars: arrangement.bars }),
    ...(arrangement.bpm === undefined ? {} : { bpm: arrangement.bpm }),
    ...(arrangement.noteConvention === undefined ? {} : { noteConvention: arrangement.noteConvention }),
    ...(arrangement.noteConvention === undefined
      ? { pitchNote: "This project states no note-name convention, so names read as C4, and no migration is needed." }
      : {}),
    steps: stepCountFor(allNotes, arrangement.bars),
    master: masterSettingsForRender(arrangementId),
    effects: effectsOverridesForRender(arrangementId),
    trackCount: arrangement.tracks.length,
    tracks: arrangement.tracks.map((track) => summariseTrack(track, arrangement)),
    templates: TEMPLATES.map((template) => template.id),
    problems,
  };
}
export interface CreateMcpArrangementInput {
  songId?: string;
  templateId?: string;
  blankKind?: TrackKindV2;
  name?: string;
  genreId?: string;
  withGenreNotes?: boolean;
}
export function createMcpArrangement(input: CreateMcpArrangementInput = {}): ArrangementSummary {
  const songId = input.songId ?? "mcp";
  if (input.templateId !== undefined && !TEMPLATES.some((template) => template.id === input.templateId)) {
    throw new Error(`unknown templateId "${input.templateId}" — the templates are ${TEMPLATES.map((template) => template.id).join(", ")}, or omit it for a blank arrangement`);
  }
  const seeded = input.genreId
    ? (() => {
        const genre = findGenre(input.genreId as string);
        if (!genre) throw new Error(`unknown genreId "${input.genreId}" — use list_genres to see the ids`);
        return arrangementSeededFromGenre(songId, genre);
      })()
    : input.templateId
      ? createArrangementFromTemplate(songId, input.templateId, input.blankKind)
      : createArrangement(songId, input.blankKind ?? "synth");
  const keepGenreNotes = input.withGenreNotes === true && input.genreId !== undefined;
  const base: ArrangementV2 = { ...seeded, ...(keepGenreNotes ? {} : { notesByTrack: {} }), ...(input.name === undefined ? {} : { name: input.name }) };
  const id = `arrangement-${++idSequence}`;
  if (input.genreId) {
    arrangementGenreMap.set(id, input.genreId);
  }
  arrangements.set(id, base);
  return summariseArrangement(id, base);
}
const arrangementGenreMap = new Map<string, string>();
export function genreForArrangement(arrangementId: string): string | undefined {
  return arrangementGenreMap.get(arrangementId);
}
const arrangementHistory = new Map<string, ArrangementV2[]>();
const ARRANGEMENT_HISTORY_LIMIT = 50;
function edit(arrangementId: string, apply: (arrangement: ArrangementV2) => ArrangementV2): ArrangementEditResult {
  const arrangement = requireArrangement(arrangementId);
  arrangementHistory.set(arrangementId, [...(arrangementHistory.get(arrangementId) ?? []), arrangement].slice(-ARRANGEMENT_HISTORY_LIMIT));
  const next = apply(arrangement);
  arrangements.set(arrangementId, next);
  const summary = summariseArrangement(arrangementId, next);
  const changedNotes = countChangedNotes(arrangement, next);
  return { summary, problems: summary.problems, ...(changedNotes === 0 ? { changedNotes: 0 } : { changedNotes }) };
}
function countChangedNotes(before: ArrangementV2, after: ArrangementV2): number {
  const same = (a: NoteEvent, b: NoteEvent) =>
    a.pitch === b.pitch && a.startBeats === b.startBeats && a.lengthBeats === b.lengthBeats && a.velocity === b.velocity;
  const trackIds = new Set([...Object.keys(before.notesByTrack ?? {}), ...Object.keys(after.notesByTrack ?? {})]);
  let changed = 0;
  for (const trackId of trackIds) {
    const was = before.notesByTrack?.[trackId] ?? [];
    const now = after.notesByTrack?.[trackId] ?? [];
    if (was.length !== now.length) {
      changed += Math.abs(now.length - was.length);
      const paired = Math.min(was.length, now.length);
      for (let i = 0; i < paired; i += 1) if (!same(was[i]!, now[i]!)) changed += 1;
      continue;
    }
    for (let i = 0; i < was.length; i += 1) if (!same(was[i]!, now[i]!)) changed += 1;
  }
  return changed;
}
export function addMcpTrack(
  arrangementId: string,
  kind: TrackKindV2,
  name?: string,
  assetId?: string,
  instrument?: string,
  situation?: StringSituationSpec
): ArrangementEditResult & { situation?: SituationPlacement } {
  if (!TRACK_KINDS.includes(kind)) {
    throw new Error(
      `"${kind}" is not a track kind — the kinds are ${TRACK_KINDS.join(", ")} (a drum role such as "bass" or "chord" is a lane inside a drumkit, not a kind)`
    );
  }
  if (instrument !== undefined && kind !== "synth") {
    throw new Error(
      `instrument was given for a ${kind} track, and only a synth track declares one — a ${kind} track's sound is its own (a sampler names an assetId; a drum kit and an effect have no recorded instrument to declare)`
    );
  }
  if (situation !== undefined && kind !== "synth") {
    throw new Error(
      `a situation was given for a ${kind} track, and only a synth track can be named by playing technique — the chosen identity is a track instrument name, which a ${kind} track has not got (a sampler names an assetId directly)`
    );
  }
  if (assetId !== undefined && kind !== "sampler") {
    throw new Error(
      `assetId was given for a ${kind} track, and only a sampler track plays a catalogue asset — a ${kind} track cannot be pointed at one` +
        (kind === "synth" ? ` (a synth is a built-in instrument with a fixed timbre; for a recorded piano, strings or bass use kind:"sampler")` : "") +
        `; call add_arrangement_track again with kind:"sampler" and this assetId`
    );
  }
  const placement = situation === undefined ? undefined : placementForTrack(situation);
  const problems = [...(placement?.problems ?? [])];
  if (placement && !placement.instrument) {
    const refused = placement.refused ?? `no program serves the situation "${situation!.situation}" on ${situation!.instrument}`;
    throw new Error(`${refused}; nothing was created`);
  }
  if (placement?.instrument && instrument !== undefined) {
    problems.push(
      `both instrument "${instrument}" and the situation "${situation!.situation}" were given; the situation was applied, so the track is "${placement.instrument}" (${placement.assetId}) and the name was not`
    );
  }
  const chosen = placement?.instrument ?? instrument;
  const result = edit(arrangementId, (arrangement) => {
    const added = addTrack(arrangement, kind, name ?? defaultTrackName(kind), chosen === undefined ? {} : { instrument: chosen });
    const newTrackId = added.tracks[added.tracks.length - 1]!.id;
    const notesByTrack = { ...(added.notesByTrack ?? {}) };
    delete notesByTrack[newTrackId];
    const withAsset = assetId === undefined ? added : setTrackSample(added, newTrackId, assetId);
    return { ...withAsset, notesByTrack };
  });
  return { ...result, problems: [...result.problems, ...problems], ...(placement ? { situation: placement } : {}) };
}
function defaultTrackName(kind: TrackKindV2): string {
  const names: Record<TrackKindV2, string> = { synth: "Synth", drumkit: "Drums", sampler: "Sampler", fx: "Effect", folder: "Folder" };
  return names[kind];
}
export function removeMcpTrack(arrangementId: string, trackId: string): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => removeTrack(arrangement, trackId)));
}
export function setMcpTrackKind(arrangementId: string, trackId: string, kind: TrackKindV2): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => changeTrackKind(arrangement, trackId, kind)));
}
export function renameMcpTrack(arrangementId: string, trackId: string, name: string): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => renameTrack(arrangement, trackId, name)));
}
export function setMcpTrackFlag(arrangementId: string, trackId: string, flag: "muted" | "soloed", value: boolean): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => setTrackFlag(arrangement, trackId, flag, value)));
}
export function setMcpTrackParent(arrangementId: string, trackId: string, parentId: string | null): ArrangementEditResult {
  return edit(arrangementId, (arrangement) =>
    refuseUnknownTrack(arrangement, trackId, () => setTrackParent(arrangement, trackId, parentId ?? undefined))
  );
}
export function setMcpTrackAsset(arrangementId: string, trackId: string, assetId: string): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => {
    const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
    if (!track) throw new Error(unknownTrack(arrangement, trackId));
    if (track.kind !== "sampler") throw new Error(`"${track.name}" is a ${track.kind} track, and only a sampler track plays a catalogue asset`);
    return setTrackSample(arrangement, trackId, assetId);
  });
}
export function setMcpTrackInstrument(arrangementId: string, trackId: string, instrument: string): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => {
    const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
    if (!track) throw new Error(unknownTrack(arrangement, trackId));
    if (track.kind !== "synth") {
      throw new Error(
        `"${track.name}" is a ${track.kind} track, and only a synth track sounds through a built-in preset; a sampler track takes an assetId (set_arrangement_track_asset) and a drum track plays the built-in kit`
      );
    }
    const wanted = instrument.trim();
    if (wanted === "") throw new Error("the preset name is empty; name one of the built-in presets, for example warmPad");
    return setTrackInstrument(arrangement, trackId, wanted);
  });
}
export function setMcpTrackSteps(arrangementId: string, trackId: string, steps: readonly number[]): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => setTrackSteps(arrangement, trackId, steps)));
}
export interface AddMcpTakeInput { trackId: string; source: "audio" | "midi"; label?: string; recordedAt?: number; startBar?: number; endBar?: number; }
export function addMcpTake(arrangementId: string, input: AddMcpTakeInput): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => {
    const track = arrangement.tracks.find((candidate) => candidate.id === input.trackId);
    if (!track) throw new Error(unknownTrack(arrangement, input.trackId));
    const id = `take-${(track.takes?.length ?? 0) + 1}`;
    const planned: PlannedTake = {
      take: { id, recordedAt: input.recordedAt ?? Date.now(), source: input.source, ...(input.label ? { label: input.label } : {}) },
      ...(input.startBar !== undefined && input.endBar !== undefined
        ? { region: { startBar: input.startBar, endBar: input.endBar, takeId: id } }
        : {}),
    };
    return addTake(arrangement, input.trackId, planned);
  });
}
export function selectMcpTake(arrangementId: string, trackId: string, takeId: string | null): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => {
    const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
    if (!track) throw new Error(unknownTrack(arrangement, trackId));
    if (takeId !== null && !(track.takes ?? []).some((take) => take.id === takeId)) {
      throw new Error(`"${track.name}" has no take "${takeId}" — its takes are ${(track.takes ?? []).map((take) => take.id).join(", ") || "none"}`);
    }
    return selectTrackTake(arrangement, trackId, takeId ?? undefined);
  });
}
export function addMcpNote(arrangementId: string, input: { trackId: string; pitch: number; startBeats: number; lengthBeats?: number; velocity?: number }): ArrangementEditResult {
  return edit(arrangementId, (arrangement) =>
    refuseUnknownTrack(arrangement, input.trackId, () =>
      addTrackNote(arrangement, input.trackId, { pitch: input.pitch, startBeats: input.startBeats, lengthBeats: input.lengthBeats ?? 1, velocity: input.velocity ?? 100 })
    )
  );
}
export function varyMcpNotes(arrangementId: string, trackId: string): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => varyArrangementNotes(arrangement, trackId)));
}
export function quantizeMcpNoteLengths(arrangementId: string, trackId: string, snapBeats: number): ArrangementEditResult {
  return edit(arrangementId, (arrangement) =>
    refuseUnknownTrack(arrangement, trackId, () => quantizeArrangementNoteLengths(arrangement, trackId, snapBeats))
  );
}
export function getMcpTrack(arrangementId: string, trackId: string): TrackV2 | undefined {
  return getMcpArrangement(arrangementId)?.tracks.find((row) => row.id === trackId);
}
export function setMcpTrackGs1(
  arrangementId: string,
  trackId: string,
  patch: string | null | undefined,
  overrides?: TrackV2["gs1PatchOverrides"] | null
): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => {
    const tracks = arrangement.tracks.map((row) => {
      if (row.id !== trackId) return row;
      const next: TrackV2 = { ...row };
      if (patch !== undefined) {
        if (patch === null) delete next.gs1Patch;
        else next.gs1Patch = patch;
      }
      if (overrides !== undefined) {
        if (overrides === null) delete next.gs1PatchOverrides;
        else next.gs1PatchOverrides = overrides;
      }
      return next;
    });
    return { ...arrangement, tracks };
  });
}
export function transposeMcpNotes(
  arrangementId: string,
  trackId: string,
  fromBeats: number,
  toBeats: number,
  semitones: number
): ArrangementEditResult {
  return edit(arrangementId, (arrangement) =>
    refuseUnknownTrack(arrangement, trackId, () => transposeNotesInRange(arrangement, trackId, fromBeats, toBeats, semitones))
  );
}
export function removeMcpNote(arrangementId: string, trackId: string, at: { pitch: number; startBeats: number }): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => removeTrackNote(arrangement, trackId, at)));
}
export function moveMcpNote(
  arrangementId: string,
  trackId: string,
  from: { pitch: number; startBeats: number },
  to: { pitch: number; startBeats: number }
): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => moveTrackNote(arrangement, trackId, from, to)));
}
export function setMcpNoteVelocity(arrangementId: string, trackId: string, at: { pitch: number; startBeats: number }, velocity: number): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => setTrackNoteVelocity(arrangement, trackId, at, velocity)));
}
export function setMcpNoteLength(arrangementId: string, trackId: string, at: { pitch: number; startBeats: number }, lengthBeats: number): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => setTrackNoteLength(arrangement, trackId, at, lengthBeats)));
}
export function assignMcpTakeRange(arrangementId: string, trackId: string, takeId: string, startBar: number, endBar: number): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => {
    const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
    if (!track) throw new Error(unknownTrack(arrangement, trackId));
    if (!(track.takes ?? []).some((take) => take.id === takeId)) {
      throw new Error(`"${track.name}" has no take "${takeId}" — its takes are ${(track.takes ?? []).map((take) => take.id).join(", ") || "none"}`);
    }
    if (endBar <= startBar) throw new Error(`the range must end after it starts (got ${startBar} to ${endBar})`);
    return assignTakeToRange(arrangement, trackId, startBar, endBar, takeId);
  });
}
export function exportMcpMusicXml(arrangementId: string, options: { trackId?: string; title?: string; tempoBpm?: number } = {}): { filename: string; mimeType: string; bytes: number; xml: string; track: string; bars: number; parts?: string[]; } {
  const arrangement = requireArrangement(arrangementId);
  if (options.trackId === "all") {
    const tracks = arrangement.tracks.filter((candidate) => candidate.kind !== "folder");
    if (tracks.length === 0) throw new Error("this arrangement has no tracks to write");
    const parts = tracks.map((track) => ({
      notes: arrangement.notesByTrack?.[track.id] ?? [],
      options: { title: options.title ?? "Groove arrangement", partName: track.name, ...(options.tempoBpm === undefined ? {} : { tempoBpm: options.tempoBpm }) },
    }));
    const bars = Math.max(
      1,
      ...tracks.map((track) => Math.round(stepCountFor(arrangement.notesByTrack?.[track.id] ?? [], arrangement.bars) / STEPS_PER_BAR))
    );
    const xml = toMusicXmlScore(parts, bars, { title: options.title ?? "Groove arrangement" });
    const name = arrangement.name?.trim() || "score";
    const safe = name.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "") || "score";
    return {
      filename: `${safe}.musicxml`,
      mimeType: "application/vnd.recordare.musicxml+xml",
      bytes: xml.length,
      xml,
      track: tracks.map((track) => track.name).join(", "),
      bars,
      parts: tracks.map((track) => track.name),
    };
  }
  const track = options.trackId ? arrangement.tracks.find((candidate) => candidate.id === options.trackId) : arrangement.tracks.find((candidate) => candidate.kind !== "folder");
  if (!track) throw new Error(`no track to write: ${options.trackId ? `"${options.trackId}" is not in this arrangement` : "the arrangement has no tracks"}`);
  const notes = arrangement.notesByTrack?.[track.id] ?? [];
  const bars = Math.round(stepCountFor(notes, arrangement.bars) / STEPS_PER_BAR);
  const xml = toMusicXml(notes, bars, { title: options.title ?? "Groove arrangement", partName: track.name, ...(options.tempoBpm === undefined ? {} : { tempoBpm: options.tempoBpm }) });
  const safe = track.name.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "") || "track";
  return { filename: `${safe}.musicxml`, mimeType: "application/vnd.recordare.musicxml+xml", bytes: xml.length, xml, track: track.name, bars };
}
export interface ExportMcpMidiOptions { filename?: string; transposeSemitones?: number; }
export function exportMcpArrangementMidi(
  arrangementId: string,
  options: ExportMcpMidiOptions = {}
): {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  format: number;
  division: number;
  tracks: Array<{ id: string; name: string; kind: TrackKindV2; channel: number; notes: number }>;
  notes: number;
  bpm: number;
  timeSignature: string;
  tempoEvents: Array<{ tick: number; atBar: number; bpm: number }>;
  problems: string[];
} {
  const arrangement = requireArrangement(arrangementId);
  const file = arrangementToMidi(arrangement, { ...(options.transposeSemitones === undefined ? {} : { transposeSemitones: options.transposeSemitones }) });
  const base =
    (options.filename ?? arrangementId) .normalize("NFKC") .replace(/[\s/\\:*?"<>|]+/g, "-") .replace(/\p{Cc}/gu, "") .replace(/^[.-]+|[.-]+$/g, "") .slice(0, 40) || "arrangement";
  return {
    filename: base.toLowerCase().endsWith(".mid") ? base : `${base}.mid`,
    mimeType: "audio/midi",
    ...file,
  };
}
import { STEPS_PER_BAR } from "../src/data/noteEvents";
export type MusicXmlPartSelection = number | "all";
export interface ImportMcpMusicXmlOptions {
  partIndex?: MusicXmlPartSelection;
  instruments?: Record<number, string>;
  situations?: Record<number, StringSituationSpec>;
}
export function importMcpMusicXml(arrangementId: string, xml: string, options: ImportMcpMusicXmlOptions = {}): ArrangementEditResult & { problems?: string[]; notes?: number; trackIds?: string[]; situations?: SituationPlacement[]; } {
  return addImportedParts(arrangementId, fromMusicXml(xml), options);
}
export async function importMcpMusicXmlBytes(arrangementId: string, bytesBase64: string, options: ImportMcpMusicXmlOptions = {}): Promise<
  ArrangementEditResult & { problems?: string[]; notes?: number; trackIds?: string[]; format?: string; situations?: SituationPlacement[] }
> {
  const bytes = Buffer.from(bytesBase64, "base64");
  if (bytes.length === 0) throw new Error("the file's bytes are empty — `bytesBase64` must be the base64 of the .mxl (or .musicxml) file itself");
  const imported = await fromMusicXmlBytes(new Uint8Array(bytes));
  return { ...addImportedParts(arrangementId, imported, options), format: imported.format };
}
function midiPitchPlan(imported: MidiArrangementImport): {
  convention: NoteConvention;
  notes: number;
  range?: { lowest: number; highest: number; lowestName: string; highestName: string };
  transposed: boolean;
  transpositions: unknown[];
  methods: string[];
  notRead: string[];
} {
  const notes = imported.parts.flatMap((part) => part.notes ?? []);
  const base = { convention: DEFAULT_NOTE_CONVENTION, notes: notes.length, transposed: false, transpositions: [] };
  const methods = [
    "the notes' own pitch values, unchanged: `fromMidi` reads them and applies no offset",
  ];
  const notRead = [
    "channel 10 is not identified as drums — the importer reads channels to split a format-0 file but `ImportedPart` carries only `name` and `notes`, so the channel is consumed and dropped (first step: an optional `channel?: number` on `ImportedPart`)",
    "the target instrument's range — no tool exposes an SFZ's keyranges yet, so compare the range below yourself, or resolve a single note with `get_pitch_report`",
  ];
  if (notes.length === 0) {
    return { ...base, methods, notRead: [...notRead, "the file carries no notes, so there is no range to report"] };
  }
  let lowest = notes[0]!.pitch;
  let highest = notes[0]!.pitch;
  for (const note of notes) {
    if (note.pitch < lowest) lowest = note.pitch;
    if (note.pitch > highest) highest = note.pitch;
  }
  return { ...base, range: { lowest, highest, lowestName: noteName(lowest), highestName: noteName(highest) }, methods, notRead };
}
export function importMcpMidi(
  arrangementId: string,
  bytesBase64: string,
  options: ImportMcpMusicXmlOptions = {}
): ArrangementEditResult & { problems?: string[]; notes?: number; trackIds?: string[]; tempoBpm?: number; timeSignature?: string; format?: number; pitchPlan?: ReturnType<typeof midiPitchPlan>; situations?: SituationPlacement[] } {
  const bytes = Buffer.from(bytesBase64, "base64");
  if (bytes.length === 0) {
    throw new Error("the file's bytes are empty — `bytesBase64` must be the base64 of the .mid file");
  }
  const imported = fromMidi(new Uint8Array(bytes));
  return {
    ...addImportedParts(arrangementId, imported, options),
    ...(imported.tempoBpm === undefined ? {} : { tempoBpm: imported.tempoBpm }),
    ...(imported.timeSignature === undefined ? {} : { timeSignature: imported.timeSignature }),
    format: imported.format,
    pitchPlan: midiPitchPlan(imported),
  };
}
// Whether Logic itself opens the result is not proven here and stays in `needs`; what is proven is that this server's reader reads back the same music.
export function exportMcpLogicProject(arrangementId: string, trackIds?: readonly string[]):
  { projectDataBase64: string; metaDataBase64: string; projectInformationBase64: string; notes: number; parts: number; trackIds: string[]; tempoBpm: number } {
  const arrangement = requireArrangement(arrangementId);
  const lanes = (arrangement.tracks ?? []).filter((track) => track.kind !== "folder");
  const chosen = trackIds ? lanes.filter((track) => trackIds.includes(track.id)) : lanes;
  const parts = chosen.map((track) => ({ name: track.name ?? track.id, notes: (arrangement.notesByTrack ?? {})[track.id] ?? [] }));
  const bundle = logicProjectBundle(parts as never, arrangement.bpm ?? 120);
  const bytes = (path: string) => Buffer.from(bundle.files[path]!).toString("base64");
  return {
    projectDataBase64: bytes("Alternatives/000/ProjectData"),
    metaDataBase64: bytes("Alternatives/000/MetaData.plist"),
    projectInformationBase64: bytes("Resources/ProjectInformation.plist"),
    notes: parts.reduce((total, part) => total + part.notes.length, 0),
    parts: parts.length,
    trackIds: chosen.map((track) => track.id),
    tempoBpm: arrangement.bpm ?? 120,
  };
}
// Audio tracks, AU plugin chains and automation have no counterpart in `TrackKindV2`, and the reader does not drop them quietly: each reaches `problems` by name.
export function importMcpLogicProject(
  arrangementId: string,
  projectDataBase64: string,
  metaDataBase64: string,
  options: ImportMcpMusicXmlOptions = {}
): ArrangementEditResult & { problems?: string[]; notes?: number; trackIds?: string[]; tempoBpm?: number; timeSignature?: string; situations?: SituationPlacement[] } {
  const imported = fromLogicProjectBase64({ projectDataBase64, metaDataBase64 });
  return {
    ...addImportedParts(arrangementId, imported, options),
    ...(imported.tempoBpm === undefined ? {} : { tempoBpm: imported.tempoBpm }),
    ...(imported.timeSignature === undefined ? {} : { timeSignature: imported.timeSignature }),
  };
}
function addImportedParts(
  arrangementId: string,
  imported: { parts: ImportedPart[]; problems: string[]; tempoBpm?: number; timeSignature?: string },
  options: ImportMcpMusicXmlOptions
): ArrangementEditResult & { problems?: string[]; notes?: number; trackIds?: string[]; situations?: SituationPlacement[] } {
  const selection = options.partIndex ?? 0;
  const chosen = selection === "all" ? imported.parts.map((part, index) => ({ part, index })) : imported.parts.map((part, index) => ({ part, index })).filter((candidate) => candidate.index === selection);
  if (chosen.length === 0) {
    throw new Error(`the file has ${imported.parts.length} part(s), so there is no part ${selection}`);
  }
  const problems = [...imported.problems];
  const withNotes = chosen.filter((candidate) => {
    if (candidate.part.notes.length > 0) return true;
    problems.push(`part ${candidate.index + 1} "${candidate.part.name}" holds no notes and was not added as a track`);
    return false;
  });
  const instruments = options.instruments ?? {};
  const resolvedInstruments = new Map<number, string>();
  for (const index of Object.keys(instruments).map(Number)) {
    if (!Number.isInteger(index) || index < 0 || index >= imported.parts.length) {
      problems.push(
        `an instrument was named for part ${Number.isFinite(index) ? index + 1 : "(not a number)"}, and the file has ${imported.parts.length} part(s)` +
          ` (${imported.parts.map((part, at) => `${at + 1} "${part.name}"`).join(", ") || "none"}), so nothing was given that name`
      );
    }
  }
  for (const candidate of withNotes) {
    const named = instruments[candidate.index];
    if (named === undefined) continue;
    const wanted = named.trim();
    const served = sampledInstrumentFor(wanted) !== undefined || SAMPLED_INSTRUMENT_SYNTHS.includes(wanted);
    if (!served) {
      const gap = sampledInstrumentGapReason(wanted);
      problems.push(
        `part ${candidate.index + 1} "${candidate.part.name}" was named instrument "${wanted}", which no recorded instrument or built-in voice serves` +
          (gap ? ` — ${gap}` : "") +
          `; the track keeps its built-in voice, and list_arrangement_instruments names the recordings that exist`
      );
      continue;
    }
    resolvedInstruments.set(candidate.index, wanted);
  }
  const situations = options.situations ?? {};
  const placements: SituationPlacement[] = [];
  for (const index of Object.keys(situations).map(Number)) {
    const spec = situations[index];
    if (!spec) continue;
    if (!Number.isInteger(index) || index < 0 || index >= imported.parts.length) {
      problems.push(
        `a situation was given for part ${Number.isFinite(index) ? index + 1 : "(not a number)"}, and the file has ${imported.parts.length} part(s)` +
          ` (${imported.parts.map((part, at) => `${at + 1} "${part.name}"`).join(", ") || "none"}), so nothing was given that situation`
      );
      continue;
    }
    const part = imported.parts[index]!;
    const placement = placementForPart(spec, part.notes, getMcpArrangement(arrangementId)?.bpm ?? 120);
    placements.push(placement);
    problems.push(...placement.problems);
    if (placement.instrument) {
      if (instruments[index] !== undefined) {
        problems.push(
          `part ${index + 1} "${part.name}" was given both the instrument "${instruments[index]}" and the situation "${spec.situation}"; ` +
            `the situation was applied, so the track is "${placement.instrument}" (${placement.assetId}) and the name was not`
        );
      }
      resolvedInstruments.set(index, placement.instrument);
    } else if (instruments[index] !== undefined) {
      problems.push(
        `part ${index + 1} "${part.name}" was given the situation "${spec.situation}", which could not serve it, so the named instrument "${instruments[index]}" stands`
      );
    }
  }
  const result = edit(arrangementId, (current: ArrangementV2) => {
    let next = current;
    for (const candidate of withNotes) {
      const instrument = resolvedInstruments.get(candidate.index);
      const voice = importedPartVoice(instrument);
      const withTrack = addTrack(next, voice.kind, candidate.part.name.slice(0, 40) || "Imported", { ...(instrument === undefined ? {} : { instrument }), ...(voice.sample === undefined ? {} : { sample: voice.sample }) });
      const trackId = withTrack.tracks[withTrack.tracks.length - 1]!.id;
      next = { ...withTrack, notesByTrack: { ...(withTrack.notesByTrack ?? {}), [trackId]: candidate.part.notes } };
    }
    return {
      ...next,
      bars: barsCoveringNotes(next.bars ?? 8, withNotes.map(({ part }) => part), beatsPerBar(next.timeSignature)),
      ...importedTempoAndMeter(imported),
    };
  });
  const trackIds = withNotes.length === 0 ? [] : result.summary.tracks.slice(-withNotes.length).map((track) => track.id);
  return {
    ...result,
    problems,
    notes: withNotes.reduce((sum, candidate) => sum + candidate.part.notes.length, 0),
    trackIds,
    ...(placements.length ? { situations: placements } : {}),
  };
}
export function setMcpArrangementTempo(arrangementId: string, bpm: number): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => setArrangementTempo(arrangement, bpm));
}
export function setMcpArrangementTempoMap(
  arrangementId: string,
  points: readonly { atBar: number; bpm: number; curve?: "jump" | "linear" }[]
): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => setArrangementTempoMap(arrangement, points));
}
export function addMcpTrackNotes(arrangementId: string, trackId: string, notes: readonly NoteEvent[]): ArrangementEditResult {
  const result = edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => addTrackNotes(arrangement, trackId, notes)));
  const lane = getMcpArrangement(arrangementId)?.tracks.find((candidate) => candidate.id === trackId);
  const assetId = lane?.sample?.assetId ?? sampledAssetForLane(lane as never);
  const program = playableTechniques().find((candidate: StringTechniqueProgram) => candidate.assetId === assetId);
  if (program) {
    const bpm = getMcpArrangement(arrangementId)?.bpm ?? 120;
    const longestBeats = notes.reduce((longest, note) => Math.max(longest, note.lengthBeats), 0);
    const longestSeconds = (longestBeats * 60) / bpm;
    if (longestSeconds > program.maxSampleSeconds) {
      return {
        ...result,
        problems: [
          ...result.problems,
          `the longest note is ${longestSeconds.toFixed(2)}s and ${program.assetId} is a one-shot whose longest sample is ${program.maxSampleSeconds}s, so the recording stops before the note does — shorten it, or split it across repeated notes`,
        ],
      };
    }
    if (longestSeconds > program.safeSeconds) {
      return {
        ...result,
        problems: [
          ...result.problems,
          `the longest note is ${longestSeconds.toFixed(2)}s and ${program.assetId}'s shortest sample is ${program.safeSeconds}s (its longest is ${program.maxSampleSeconds}s), so whether it sounds whole depends on which pitch's sample answers it — keep it under ${program.safeSeconds}s to be sure`,
        ],
      };
    }
  }
  return result;
}
export function setMcpTrackNotes(
  arrangementId: string,
  trackId: string,
  notes: readonly NoteEvent[]
): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => {
    const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
    if (!track) throw new Error(unknownTrack(arrangement, trackId));
    if (track.kind === "fx" || track.kind === "folder") return arrangement;
    return { ...arrangement, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [trackId]: [...notes] } };
  });
}
export function setMcpArrangementTimeSignature(arrangementId: string, timeSignature: string): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => setArrangementTimeSignature(arrangement, timeSignature));
}
export function setMcpArrangementBars(arrangementId: string, bars: number): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => setArrangementBars(arrangement, bars));
}
export function setMcpTrackGain(arrangementId: string, trackId: string, gainDb: number): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => setTrackGain(arrangement, trackId, gainDb)));
}
export function setMcpTrackAutomation(
  arrangementId: string,
  trackId: string,
  points: Array<{ atBeats: number; value: number } | [number, number]>,
  parameter?: string
): ArrangementEditResult {
  const normPoints = points.map((p) =>
    Array.isArray(p) ? { atBeats: p[0], value: p[1] } : p
  );
  const normParam = ((parameter || "gainDb").replace(/^eq\./, "")) as AutomationParameter;
  return edit(arrangementId, (arrangement) =>
    refuseUnknownTrack(arrangement, trackId, () =>
      setTrackAutomation(arrangement, trackId, { parameter: normParam, points: normPoints })
    )
  );
}
export function setMcpTrackPan(arrangementId: string, trackId: string, pan: number): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => setTrackPan(arrangement, trackId, pan)));
}
export function setMcpTrackSends(
  arrangementId: string,
  trackId: string,
  sends: { sendA?: number; sendB?: number }
): ArrangementEditResult {
  return edit(arrangementId, (arrangement) =>
    refuseUnknownTrack(arrangement, trackId, () => setTrackSends(arrangement, trackId, sends))
  );
}
export function setMcpTrackInsert(
  arrangementId: string,
  trackId: string,
  patch: TrackInsertPatch
): ArrangementEditResult {
  return edit(arrangementId, (arrangement) =>
    refuseUnknownTrack(arrangement, trackId, () => setTrackInsert(arrangement, trackId, patch))
  );
}
export function setMcpTrackCollapsed(arrangementId: string, trackId: string, collapsed: boolean): ArrangementEditResult {
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => setCollapsed(arrangement, trackId, collapsed)));
}
export function setMcpTrackRegion(arrangementId: string, trackId: string, startBar: number | null, endBar: number | null): ArrangementEditResult {
  if ((startBar === null) !== (endBar === null)) {
    throw new Error("give both startBar and endBar, or neither (null clears the region back to the whole arrangement)");
  }
  const region = startBar === null || endBar === null ? undefined : { startBar, endBar };
  return edit(arrangementId, (arrangement) => refuseUnknownTrack(arrangement, trackId, () => setTrackRegion(arrangement, trackId, region)));
}
function unknownTrack(arrangement: ArrangementV2, trackId: string): string {
  const known = arrangement.tracks.map((track) => track.id).join(", ");
  return `no track "${trackId}" in this arrangement — its tracks are ${known || "none"}`;
}
function refuseUnknownTrack(arrangement: ArrangementV2, trackId: string, apply: () => ArrangementV2): ArrangementV2 {
  if (!arrangement.tracks.some((track) => track.id === trackId)) throw new Error(unknownTrack(arrangement, trackId));
  return apply();
}
export function notesInBarRange(
  notesByTrack: Record<string, readonly NoteEvent[]>,
  range: { startBar: number; endBar: number },
  beatsPerBar: number
): Record<string, NoteEvent[]> {
  if (!(range.endBar > range.startBar)) {
    throw new Error(`the range must end after it starts (got ${range.startBar} to ${range.endBar})`);
  }
  if (!(beatsPerBar > 0) || !(range.startBar >= 0)) {
    throw new Error(`a range needs a positive bar length and a non-negative start (got ${range.startBar}, ${beatsPerBar})`);
  }
  const startBeat = range.startBar * beatsPerBar;
  const endBeat = range.endBar * beatsPerBar;
  const kept: Record<string, NoteEvent[]> = {};
  for (const [trackId, notes] of Object.entries(notesByTrack)) {
    const inside = notes.filter((note) => note.startBeats < endBeat && note.startBeats + note.lengthBeats > startBeat);
    if (inside.length > 0) kept[trackId] = [...inside];
  }
  return kept;
}
function intoSpan(
  notesByTrack: Record<string, readonly NoteEvent[]>,
  startBeat: number
): Record<string, NoteEvent[]> {
  const moved: Record<string, NoteEvent[]> = {};
  for (const [trackId, notes] of Object.entries(notesByTrack)) {
    const within = notes
      .map((note) => {
        const clippedStart = Math.max(0, note.startBeats - startBeat);
        const end = note.startBeats + note.lengthBeats - startBeat;
        return { ...note, startBeats: clippedStart, lengthBeats: end - clippedStart };
      })
      .filter((note) => note.lengthBeats > 0);
    if (within.length > 0) moved[trackId] = within;
  }
  return moved;
}
export function flattenMcpArrangement(
  arrangementId: string,
  range?: { startBar: number; endBar: number },
  trackIds?: readonly string[]
): { flattened: FlattenedSong; bars: number } {
  const arrangement = requireArrangement(arrangementId);
  if (arrangement.tracks.length === 0) throw new Error("this arrangement has no tracks, so there is nothing to render");
  const allNotes = arrangement.notesByTrack ?? {};
  const scoped = trackIds
    ? Object.fromEntries(Object.entries(allNotes).filter(([trackId]) => trackIds.includes(trackId)))
    : allNotes;
  const beatsPerMeasure = beatsPerBar(arrangement.timeSignature);
  const spanStartBeat = range ? range.startBar * beatsPerMeasure : 0;
  const inRange = range ? notesInBarRange(scoped, range, beatsPerMeasure) : scoped;
  const notes = range ? intoSpan(inRange, spanStartBeat) : inRange;
  const { flattened } = flattenArrangementV2(range ? { ...arrangement, bars: range.endBar - range.startBar } : arrangement, notes);
  if (!flattened.totalBars || flattened.totalSteps <= 0) {
    throw new Error(`cannot render "${arrangementId}": ${flattened.problems.join("; ") || "no playable steps"}`);
  }
  return { flattened, bars: flattened.totalBars };
}
export function describeMcpArrangement(arrangementId: string, format?: "text" | "json"): string | Record<string, unknown> {
  const arrangement = requireArrangement(arrangementId);
  const summary = summariseArrangement(arrangementId, arrangement);
  if (format === "json") return summary as unknown as Record<string, unknown>;
  const lines = summary.tracks.map((track) => {
    const parts = [`${track.id}  ${track.name} (${track.kind})`];
    parts.push(track.sound.detail);
    if (track.steps.length > 0) parts.push(`${track.stepsOn}/${track.steps.length} steps`);
    if (track.takes.length > 0) parts.push(`${track.takes.length} take(s)${track.selectedTakeId ? `, ${track.selectedTakeId} playing` : ""}`);
    if (track.muted) parts.push("muted");
    return `  ${parts.join(" · ")}`;
  });
  return [`${summary.arrangementId} (${summary.trackCount} track(s))`, ...lines, ...summary.problems.map((problem) => `  ⚠ ${problem}`)].join("\n");
}
export function makeDryPattern(pattern: SequencerPattern): SequencerPattern {
  return {
    ...pattern,
    tracks: pattern.tracks.map((track) => ({
      ...track,
      sendA: 0,
      sendB: 0,
      insert: track.insert
        ? {
            ...track.insert,
            hpfEnabled: false,
            compEnabled: false,
            driveEnabled: false,
            low: { ...track.insert.low, enabled: false, gainDb: 0 },
            mid: { ...track.insert.mid, enabled: false, gainDb: 0 },
            high: { ...track.insert.high, enabled: false, gainDb: 0 },
          }
        : undefined,
      insertByStep: undefined,
    })),
  };
}
export function makeDryEffectsOverrides(effectsOverrides?: EffectsOverrides): EffectsOverrides {
  return {
    ...effectsOverrides,
    reverb: { ...effectsOverrides?.reverb, enabled: false },
    delay: { ...effectsOverrides?.delay, enabled: false, feedback: 0 },
    rack: { ...effectsOverrides?.rack, filterEnabled: false, saturationEnabled: false, chorusEnabled: false, bitcrusherEnabled: false, chorusMix: 0 },
  };
}
