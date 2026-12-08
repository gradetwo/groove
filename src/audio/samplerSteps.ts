import { STEPS_PER_BEAT } from "../data/noteEvents";
import { stepDuration } from "../data/noteLayer";
import { sampledAssetForLane } from "../data/sampledInstruments";
import { programForIdentity } from "../data/stringTechniques";
import type { StringTechnique } from "../data/stringTechniques";
import { samplerReleaseSeconds, startSamplerNote, type SamplerVoice } from "./samplerVoice";
import { planLegatoJoins, type LegatoJoinCandidate, type LegatoJoinMark } from "./legatoJoin";
import { createLegatoVoiceLedger, type LegatoVoiceReading } from "./legatoVoices";
import type { SampleLoader } from "./sampleLoader";
import type { SequencerTrack } from "../types/genre";
export interface SamplerStepEvent {
  trackIndex: number;
  sourceTrackId: string;
  assetId: string;
  step: number;
  pitch: number;
  gateSteps: number;
  technique?: StringTechnique;
  pan?: number;
  voiceRank?: number;
  legato?: LegatoJoinMark;
  handedOn?: boolean;
}
export interface SamplerStepInput {
  context: BaseAudioContext;
  destination: AudioNode;
  loader: SampleLoader;
  startSeconds?: number;
  fromStep?: number;
  gainDb?: number;
  bpm?: number;
}
export interface SamplerStepReport { started: number; voices: SamplerVoice[]; problems: string[]; legato: LegatoVoiceReading; }
const DEFAULT_STEP_BPM = 120;
export interface SamplerStepPlanOptions { bpm?: number; }
export function planSamplerSteps(
  lanes: readonly { sourceTrackId: string; lane: SequencerTrack }[],
  options: SamplerStepPlanOptions = {}
): SamplerStepEvent[] {
  const events: SamplerStepEvent[] = [];
  lanes.forEach(({ sourceTrackId, lane }, trackIndex) => {
    const assetId = sampledAssetForLane(lane);
    if (!assetId) return;
    lane.steps.forEach((value, step) => {
      if (!value) return;
      const stack = lane.pitches?.[step];
      const single = lane.pitch?.[step];
      const pitches: number[] =
        Array.isArray(stack) && stack.length > 0
          ? stack.filter((candidate): candidate is number => typeof candidate === "number" && candidate > 0)
          : typeof single === "number" && single > 0
            ? [single]
            : [];
      if (pitches.length === 0) return;
      const pan = typeof lane.pan === "number" && Number.isFinite(lane.pan) ? Math.max(-1, Math.min(1, lane.pan)) : undefined;
      const gateSteps = stepDuration(lane, step);
      const technique = programForIdentity(lane.instrument ?? "")?.technique;
      for (const pitch of pitches) {
        events.push({ trackIndex, sourceTrackId, assetId, step, pitch, gateSteps, ...(pan === undefined ? {} : { pan }), ...(technique === undefined ? {} : { technique }) });
      }
    });
  });
  const bpm = options.bpm && options.bpm > 0 ? options.bpm : DEFAULT_STEP_BPM;
  const stepSeconds = 60 / bpm / STEPS_PER_BEAT;
  const joined = planLegatoJoins<LegatoJoinCandidate>(
    events.map((event) => ({ trackIndex: event.trackIndex, name: event.sourceTrackId, assetId: event.assetId, pitch: event.pitch, atSeconds: event.step * stepSeconds, seconds: event.gateSteps * stepSeconds }))
  );
  joined.events.forEach((marked, index) => {
    const event = events[index]!;
    event.voiceRank = marked.voiceRank;
    event.legato = marked.legato;
    event.handedOn = marked.handedOn;
  });
  return events;
}
export async function scheduleSamplerSteps(events: readonly SamplerStepEvent[], input: SamplerStepInput): Promise<SamplerStepReport> {
  const stepSeconds = 60 / (input.bpm && input.bpm > 0 ? input.bpm : DEFAULT_STEP_BPM) / STEPS_PER_BEAT;
  const ledger = createLegatoVoiceLedger();
  const fromStep = Math.max(0, input.fromStep ?? 0);
  const startSeconds = input.startSeconds ?? input.context.currentTime - fromStep * stepSeconds;
  const voices: SamplerVoice[] = [];
  const problems: string[] = [];
  for (const event of events) {
    if (event.step < fromStep) continue;
    try {
      const note = await input.loader.loadNote(event.assetId, event.pitch, event.technique === undefined ? undefined : { technique: event.technique });
      const whenSeconds = startSeconds + event.step * stepSeconds;
      const seconds = event.gateSteps * stepSeconds;
      const ratio = Number.isFinite(note.ratio) && note.ratio > 0 ? note.ratio : 1;
      const recordingSeconds = note.buffer.duration / ratio;
      const startVoice = (): SamplerVoice =>
        startSamplerNote({
          context: input.context,
          destination: input.destination,
          buffer: note.buffer,
          ratio: note.ratio,
          whenSeconds,
          seconds,
          ...(samplerReleaseSeconds(seconds, recordingSeconds) === undefined
            ? {}
            : { releaseSeconds: samplerReleaseSeconds(seconds, recordingSeconds)! }),
          ...(note.loopMode === undefined ? {} : { loopMode: note.loopMode }),
          ...(note.loopStartFrames === undefined ? {} : { loopStartFrames: note.loopStartFrames }),
          ...(note.loopEndFrames === undefined ? {} : { loopEndFrames: note.loopEndFrames }),
          ...(input.gainDb === undefined ? {} : { gainDb: input.gainDb }),
          ...(event.pan === undefined ? {} : { pan: event.pan }),
        });
      voices.push(
        ledger.play({
          trackIndex: event.trackIndex,
          name: event.sourceTrackId,
          rank: event.voiceRank ?? 0,
          pitch: event.pitch,
          atSeconds: whenSeconds,
          seconds,
          ratio: note.ratio,
          recordingSeconds: note.buffer.duration,
          ...(event.legato === undefined ? {} : { join: event.legato }),
          start: startVoice,
        })
      );
    } catch (error) {
      problems.push(`${event.sourceTrackId} step ${event.step}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { started: voices.length, voices, problems, legato: ledger.reading() };
}
