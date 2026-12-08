import { SAMPLE_CATALOGUE, findSampleAsset, sampleReferenceProblem } from "../data/sampleCatalogue";
import { isAudioLane } from "./offlineAudioLanes";
import { stepDuration } from "../data/noteLayer";
import { STEPS_PER_BAR } from "../data/noteEvents";
import { stepTiming, totalSeconds } from "../data/tempoMap";
import type { SampleAsset } from "../data/sampleCatalogue";
import { sampledAssetForLane, sampledDrumVoicingForLane } from "../data/sampledInstruments";
import { programForIdentity } from "../data/stringTechniques";
import type { StringTechnique } from "../data/stringTechniques";
import { planLegatoJoins, type LegatoJoinCandidate, type LegatoJoinMark } from "./legatoJoin";
import type { SequencerTrack } from "../types/genre";
import type { TempoPoint } from "../data/tempoMap";
export interface AudioLaneEvent {
  trackIndex?: number;
  laneId?: string;
  name: string;
  assetId: string;
  atBar: number;
  atStep: number;
  pitch?: number;
  gateSteps?: number;
  seconds?: number;
  atSeconds?: number;
  pan?: number;
  voiceRank?: number;
  legato?: LegatoJoinMark;
  handedOn?: boolean;
  technique?: StringTechnique;
}
export interface AudioLanePlan { events: AudioLaneEvent[]; problems: string[]; }
export interface PlanInput {
  clips: Record<string, { tracks?: SequencerTrack[] } | undefined>;
  sections: Array<{ id?: string; slot?: string; bars?: number }>;
  boundaries?: number[];
  bpm?: number;
  tempoTrack?: TempoPoint[];
  totalSteps?: number;
}
export function audioLaneTotalSteps(events: readonly Pick<AudioLaneEvent, "atStep">[], stated?: number): number {
  return stated ?? events.reduce((longest, event) => Math.max(longest, event.atStep + 1), 16);
}
export function planAudioLaneEvents(song: PlanInput, catalogue: readonly SampleAsset[] = SAMPLE_CATALOGUE): AudioLanePlan {
  const events: AudioLaneEvent[] = [];
  const problems: string[] = [];
  const sections = song.sections ?? [];
  const lanes = new Map<string, number>();
  let bar = 0;
  sections.forEach((section, index) => {
    const startBar = song.boundaries?.[index] ?? bar;
    const clip = section.slot ? song.clips?.[section.slot] : undefined;
    const tracks = clip?.tracks ?? [];
    for (let trackInClip = 0; trackInClip < tracks.length; trackInClip += 1) {
      const track = tracks[trackInClip]!;
      const isAudio = isAudioLane(track);
      const assetId = sampledAssetForLane(track);
      if (!isAudio && assetId === undefined) continue;
      const label = `${track.name}${track.laneId ? ` (${track.laneId})` : ""}`;
      const problem = sampleReferenceProblem(track, catalogue);
      if (problem) {
        problems.push(`section ${section.id ?? index + 1} · ${label}: ${problem}`);
        continue;
      }
      const sectionBars = Math.max(1, Math.floor(section.bars ?? 1));
      if (assetId === undefined) continue;
      const asset = findSampleAsset(assetId, catalogue);
      if (asset?.sfz) {
        const drumNote = sampledDrumVoicingForLane(track)?.note;
        const notes = pitchedLaneSteps(track, drumNote);
        if (notes.length === 0) {
          problems.push(
            `section ${section.id ?? index + 1} · ${label}: "${assetId}" is an instrument, and the lane has no pitched steps, so there is no note to resolve from it`
          );
          continue;
        }
        const pan = typeof track.pan === "number" && Number.isFinite(track.pan) ? Math.max(-1, Math.min(1, track.pan)) : undefined;
        const technique = programForIdentity(track.instrument ?? "")?.technique;
        const laneKey = `${section.slot ?? ""}#${trackInClip}`;
        let trackIndex = lanes.get(laneKey);
        if (trackIndex === undefined) {
          trackIndex = lanes.size;
          lanes.set(laneKey, trackIndex);
        }
        for (let offset = 0; offset < sectionBars; offset += 1) {
          for (const { step, pitch } of notes) {
            events.push({
              trackIndex,
              ...(track.laneId ? { laneId: track.laneId } : {}),
              name: track.name,
              assetId,
              atBar: startBar + offset,
              atStep: (startBar + offset) * STEPS_PER_BAR + step,
              pitch,
              gateSteps: stepDuration(track, step),
              ...(pan === undefined ? {} : { pan }),
              ...(technique === undefined ? {} : { technique }),
            });
          }
        }
        continue;
      }
      events.push({ ...(track.laneId ? { laneId: track.laneId } : {}), name: track.name, assetId, atBar: startBar, atStep: startBar * STEPS_PER_BAR });
    }
    bar = startBar + Math.max(1, Math.floor(section.bars ?? 1));
  });
  if (song.bpm !== undefined) {
    const totalSteps = audioLaneTotalSteps(events, song.totalSteps);
    const tempo = { bpm: song.bpm, ...(song.tempoTrack === undefined ? {} : { tempoTrack: [...song.tempoTrack] }) };
    const notes: Array<{ event: AudioLaneEvent; seconds: number | undefined; atSeconds: number }> = [];
    for (const event of events) {
      if (event.pitch === undefined) continue;
      const timing = audioLaneInstrumentSeconds(event.atStep, tempo, totalSteps);
      const seconds = event.gateSteps === undefined ? undefined : event.gateSteps * timing.stepSeconds;
      event.atSeconds = timing.atSeconds;
      event.seconds = seconds;
      notes.push({ event, seconds, atSeconds: timing.atSeconds });
    }
    const joined = planLegatoJoins<LegatoJoinCandidate>(
      notes.map(({ event, seconds, atSeconds }) => ({ trackIndex: event.trackIndex ?? 0, name: event.name, assetId: event.assetId, pitch: event.pitch!, atSeconds, ...(seconds === undefined ? {} : { seconds }) }))
    );
    joined.events.forEach((marked, position) => {
      const event = notes[position]!.event;
      event.voiceRank = marked.voiceRank;
      event.legato = marked.legato;
      event.handedOn = marked.handedOn;
    });
  }
  return { events, problems };
}
export function audioLaneEventSeconds(
  event: Pick<AudioLaneEvent, "atBar">,
  song: { bpm: number; tempoTrack?: Array<{ atBar: number; bpm: number; curve?: "jump" | "linear" }> }
): number {
  return totalSeconds(song, event.atBar);
}
export function audioLaneInstrumentSeconds(
  step: number,
  song: { bpm: number; tempoTrack?: TempoPoint[] },
  totalSteps: number
): { atSeconds: number; stepSeconds: number } {
  const timing = stepTiming(song, Math.max(totalSteps, step + 1), STEPS_PER_BAR);
  const bounded = Math.max(0, Math.min(step, timing.starts.length - 1));
  return { atSeconds: timing.starts[bounded] ?? 0, stepSeconds: timing.lengthAt(bounded) };
}
function pitchedLaneSteps(track: SequencerTrack, fallbackPitch?: number): Array<{ step: number; pitch: number }> {
  const notes: Array<{ step: number; pitch: number }> = [];
  (track.steps ?? []).forEach((value, step) => {
    if (!value) return;
    const stack = track.pitches?.[step];
    if (Array.isArray(stack) && stack.length > 0) {
      for (const pitch of stack) if (typeof pitch === "number" && pitch > 0) notes.push({ step, pitch });
      return;
    }
    const pitch = track.pitch?.[step];
    if (typeof pitch === "number" && pitch > 0) notes.push({ step, pitch });
    // A drum lane's step is an attack with no pitch of its own; the role supplies the pad. See `offlineAudioLanes.pitchedSteps`.
    else if (fallbackPitch !== undefined) notes.push({ step, pitch: fallbackPitch });
  });
  return notes;
}
