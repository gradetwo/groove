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
  const notesByTrack: Record<string, NoteEvent[]> = {};
  let hasNotes = false;
  const slots = Object.keys(song.clips).sort();
  for (let si = 0; si < slots.length; si++) {
    const slot = slots[si]!;
    const clip = song.clips[slot];
    if (!clip?.tracks?.length) continue;
    sourceSlots.push(slot);
    const stepBeats = stepBeatsFor(clip.resolution);
    const clipTracks = clip.tracks;
    for (let ti = 0; ti < clipTracks.length; ti++) {
      const track = clipTracks[ti]!;
      const key = keyOf(track);
      if (!seen.has(key)) {
        seen.add(key);
        tracks.push({
          id: key,
          kind: KIND_BY_TRACK_ID[track.track_id],
          name: track.name || track.track_id,
          ...(track.sample ? { sample: { assetId: track.sample.assetId } } : {}),
          fromTrackId: track.track_id,
          ...(track.laneId ? { fromLaneId: track.laneId } : {}),
          ...(track.instrument ? { instrument: track.instrument } : {}),
          ...(typeof track.volume === "number" ? { gainDb: 20 * Math.log10(Math.max(0.0001, track.volume)) } : {}),
          ...(typeof track.pan === "number" ? { pan: track.pan } : {}),
          ...(typeof track.sendA === "number" ? { sendA: track.sendA } : {}),
          ...(typeof track.sendB === "number" ? { sendB: track.sendB } : {}),
          ...(track.insert ? { insert: track.insert } : {}),
        });
      }
      if (notesByTrack[key] === undefined) {
        const notes = notesFromSteps(track, stepBeats);
        if (notes.length > 0) {
          notesByTrack[key] = notes;
          hasNotes = true;
        }
      }
    }
  }
  return { songId: song.id, tracks, sourceSlots, ...(hasNotes ? { notesByTrack } : {}) };
}
export function v1TrackKeys(song: ProjectionInput): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  const slots = Object.keys(song.clips).sort();
  for (let si = 0; si < slots.length; si++) {
    const clipTracks = song.clips[slots[si]!]?.tracks;
    if (!clipTracks) continue;
    for (let ti = 0; ti < clipTracks.length; ti++) {
      const key = keyOf(clipTracks[ti]!);
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
  }
  return keys;
}
export function arrangementSeededFromGenre(songId: string, genre: Genre): ArrangementV2 {
  return projectSongToV2({ id: songId, clips: { A: patternFromGenre(genre) } });
}
function stepBeatsFor(resolution: SequencerPattern["resolution"] | undefined): number {
  if (resolution === "1/8") return 0.5;
  if (resolution === "1/32") return 0.125;
  if (!resolution || resolution === "1/16") return 0.25;
  const divisor = Number(String(resolution).split("/")[1]) || 16;
  return 4 / divisor;
}
function notesFromSteps(track: SequencerTrack, stepBeats: number, fallbackMidi = 60): NoteEvent[] {
  const notes: NoteEvent[] = [];
  const steps = track.steps;
  if (!steps || steps.length === 0) return notes;
  const gates = track.gate;
  const vels = track.velocity;
  const stacks = track.pitches;
  const pitches = track.pitch;
  for (let stepIdx = 0; stepIdx < steps.length; stepIdx++) {
    if (!(steps[stepIdx]! > 0)) continue;
    const gate = gates?.[stepIdx] ?? 0.8;
    const rawVel = vels?.[stepIdx] ?? 100;
    const velocity = rawVel < 1 ? 1 : rawVel > 127 ? 127 : rawVel;
    const startBeats = stepIdx * stepBeats;
    const lengthBeats = gate * stepBeats > stepBeats ? gate * stepBeats : stepBeats;
    const stack = stacks?.[stepIdx];
    let emitted = 0;
    if (Array.isArray(stack) && stack.length > 0) {
      const sLen = stack.length;
      if (sLen <= 4) {
        let p0 = -1, p1 = -1, p2 = -1, p3 = -1;
        for (let k = 0; k < sLen; k++) {
          const raw = stack[k]!;
          if (!Number.isFinite(raw) || raw <= 0) continue;
          const m = Math.round(raw);
          if (m === p0 || m === p1 || m === p2 || m === p3) continue;
          if (emitted === 0) p0 = m;
          else if (emitted === 1) p1 = m;
          else if (emitted === 2) p2 = m;
          else p3 = m;
          notes.push({ pitch: m, startBeats, lengthBeats, velocity });
          emitted++;
        }
      } else {
        const seenPitch = new Set<number>();
        for (let k = 0; k < sLen; k++) {
          const raw = stack[k]!;
          if (!Number.isFinite(raw) || raw <= 0) continue;
          const m = Math.round(raw);
          if (seenPitch.has(m)) continue;
          seenPitch.add(m);
          notes.push({ pitch: m, startBeats, lengthBeats, velocity });
          emitted++;
        }
      }
    }
    if (emitted === 0) {
      const single = pitches?.[stepIdx];
      const pitch = typeof single === "number" && single > 0 ? single : fallbackMidi;
      notes.push({ pitch, startBeats, lengthBeats, velocity });
    }
  }
  return notes;
}
