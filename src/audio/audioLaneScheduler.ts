import { audioLaneEventSeconds, audioLaneInstrumentSeconds, audioLaneTotalSteps, planAudioLaneEvents } from "./audioLanePlan";
import type { AudioLaneEvent, PlanInput } from "./audioLanePlan";
import type { LoadedNote, SampleLoader } from "./sampleLoader";
import { SAMPLE_CATALOGUE } from "../data/sampleCatalogue";
import type { SampleAsset } from "../data/sampleCatalogue";
export interface SampleSink { start(buffer: AudioBuffer, whenSeconds: number, gainDb: number, event: AudioLaneEvent, note: LoadedNote | null): void; }
export type ScheduleInput = PlanInput & { bpm: number; tempoTrack?: Array<{ atBar: number; bpm: number; curve?: "jump" | "linear" }>; totalSteps?: number; };
export interface AudioLaneScheduleReport { scheduled: number; seconds: number[]; problems: string[]; }
export async function scheduleAudioLaneSamples(
  song: ScheduleInput,
  loader: SampleLoader,
  sink: SampleSink,
  gainDb = 0,
  catalogue: readonly SampleAsset[] = SAMPLE_CATALOGUE
): Promise<AudioLaneScheduleReport> {
  const { events, problems } = planAudioLaneEvents(song, catalogue);
  const seconds: number[] = [];
  let scheduled = 0;
  const totalSteps = audioLaneTotalSteps(events, song.totalSteps);
  for (const event of events) {
    try {
      const pitch = typeof event.pitch === "number" && event.pitch > 0 ? event.pitch : undefined;
      const note = pitch === undefined ? null : await loader.loadNote(event.assetId, pitch, event.technique === undefined ? undefined : { technique: event.technique });
      const buffer = note === null ? await loader.load(event.assetId) : note.buffer;
      const untimed = pitch !== undefined && (event.atSeconds === undefined || event.seconds === undefined);
      const timing = untimed ? audioLaneInstrumentSeconds(event.atStep, song, totalSteps) : null;
      const when = event.atSeconds ?? (timing === null ? audioLaneEventSeconds(event, song) : timing.atSeconds);
      const seconds_ =
        event.seconds ?? (timing !== null && event.gateSteps !== undefined ? event.gateSteps * timing.stepSeconds : undefined);
      sink.start(buffer, when, gainDb, seconds_ === undefined ? event : { ...event, seconds: seconds_ }, note);
      seconds.push(when);
      scheduled += 1;
    } catch (error) {
      problems.push(`section at bar ${event.atBar} · ${event.name}: ${(error as Error).message}`);
    }
  }
  return { scheduled, seconds, problems };
}
