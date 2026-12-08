import type { Genre, SequencerPattern, SequencerTrack } from "../types/genre";
import { patternFromGenre } from "./genreMix";
import type { ArrangementV2, NoteEvent, TrackKindV2, TrackV2 } from "../types/arrangementV2";
const KIND_BY_TRACK_ID: Record<SequencerTrack["track_id"], TrackKindV2> = { kick: "drumkit", snare: "drumkit", hihat: "drumkit", percussion: "drumkit", bass: "synth", chords: "synth", lead: "synth", fx: "fx", audio: "sampler" };
function keyOf(track: SequencerTrack): string {
  return track.laneId ? `${track.track_id}::${track.laneId}` : track.track_id;
}
export function v1KindForTrackId(trackId: string): TrackKindV2 | undefined {
  return KIND_BY_TRACK_ID[trackId as SequencerTrack["track_id"]];
}
export interface ProjectionInput { id: string; clips: Record<string, SequencerPattern | undefined>; }
export function projectSongToV2(song: ProjectionInput): ArrangementV2 {
  const tracks: TrackV2[] = [];
  const seen = new Set<string>();
  const sourceSlots: string[] = [];
  for (const slot of Object.keys(song.clips).sort()) {
    const clip = song.clips[slot];
    if (!clip?.tracks?.length) continue;
    sourceSlots.push(slot);
    for (const track of clip.tracks) {
      const key = keyOf(track);
      if (seen.has(key)) continue;
      seen.add(key);
      tracks.push({ id: key, kind: KIND_BY_TRACK_ID[track.track_id], name: track.name || track.track_id, ...(track.sample ? { sample: { assetId: track.sample.assetId } } : {}), fromTrackId: track.track_id, ...(track.laneId ? { fromLaneId: track.laneId } : {}), ...(track.instrument ? { instrument: track.instrument } : {}), ...(typeof track.volume === "number" ? { gainDb: 20 * Math.log10(Math.max(0.0001, track.volume)) } : {}), ...(typeof track.pan === "number" ? { pan: track.pan } : {}), ...(typeof track.sendA === "number" ? { sendA: track.sendA } : {}), ...(typeof track.sendB === "number" ? { sendB: track.sendB } : {}), ...(track.insert ? { insert: track.insert } : {}) });
    }
  }
  const notesByTrack: Record<string, NoteEvent[]> = {};
  for (const slot of Object.keys(song.clips).sort()) {
    const clip = song.clips[slot];
    if (!clip?.tracks?.length) continue;
    for (const track of clip.tracks) {
      const key = keyOf(track);
      if (notesByTrack[key] !== undefined) continue;
      const notes = notesFromSteps(track, stepBeatsFor(clip.resolution));
      if (notes.length > 0) notesByTrack[key] = notes;
    }
  }
  return { songId: song.id, tracks, sourceSlots, ...(Object.keys(notesByTrack).length === 0 ? {} : { notesByTrack }) };
}
export function v1TrackKeys(song: ProjectionInput): string[] {
  const keys: string[] = [];
  for (const slot of Object.keys(song.clips).sort()) {
    for (const track of song.clips[slot]?.tracks ?? []) {
      const key = keyOf(track);
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return keys;
}
export function arrangementSeededFromGenre(songId: string, genre: Genre): ArrangementV2 {
  return projectSongToV2({ id: songId, clips: { A: patternFromGenre(genre) } });
}
function stepBeatsFor(resolution: SequencerPattern["resolution"] | undefined): number {
  const divisor = Number(String(resolution ?? "").split("/")[1]) || 16;
  return 4 / divisor;
}
function notesFromSteps(track: SequencerTrack, stepBeats: number, fallbackMidi = 60): NoteEvent[] {
  const notes: NoteEvent[] = [];
  const steps = track.steps ?? [];
  steps.forEach((value, stepIdx) => {
    if (!(value > 0)) return;
    const gate = track.gate?.[stepIdx] ?? 0.8;
    const velocity = Math.max(1, Math.min(127, track.velocity?.[stepIdx] ?? 100));
    const startBeats = stepIdx * stepBeats;
    const lengthBeats = Math.max(stepBeats, gate * stepBeats);
    const stack = track.pitches?.[stepIdx];
    const midis = Array.isArray(stack)
      ? [...new Set(stack.filter((n) => Number.isFinite(n) && n > 0).map((n) => Math.round(n)))]
      : [];
    const single = track.pitch?.[stepIdx];
    const chosen = midis.length > 0 ? midis : [typeof single === "number" && single > 0 ? single : fallbackMidi];
    for (const pitch of chosen) notes.push({ pitch, startBeats, lengthBeats, velocity });
  });
  return notes;
}
