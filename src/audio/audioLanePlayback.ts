import type { SampleAsset } from "../data/sampleCatalogue";
import { SAMPLE_CATALOGUE } from "../data/sampleCatalogue";
import { browserSampleLoader, browserSampleSink } from "./browserSampleGraph";
import { planAudioLaneEvents, type PlanInput } from "./audioLanePlan";
import { scheduleAudioLaneSamples, type AudioLaneScheduleReport, type ScheduleInput } from "./audioLaneScheduler";
export interface AudioLanePlaybackInput {
  song: ScheduleInput;
  context: BaseAudioContext;
  destination: AudioNode;
  catalogue?: readonly SampleAsset[];
  gainDb?: number;
}
export interface AudioLanePlaybackResult extends AudioLaneScheduleReport { planned: number; }
export async function playAudioLanes(input: AudioLanePlaybackInput): Promise<AudioLanePlaybackResult> {
  const catalogue = input.catalogue ?? SAMPLE_CATALOGUE;
  const plan = planAudioLaneEvents(input.song as PlanInput, catalogue);
  if (plan.events.length === 0) {
    return { planned: 0, scheduled: 0, seconds: [], problems: [...plan.problems] };
  }
  const loader = browserSampleLoader(input.context, catalogue);
  const sink = browserSampleSink(input.context, input.destination);
  const report = await scheduleAudioLaneSamples(input.song, loader, sink, input.gainDb ?? 0, catalogue);
  return { planned: plan.events.length, ...report };
}
