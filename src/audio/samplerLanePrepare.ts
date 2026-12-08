import { planSamplerSteps } from "./samplerSteps";
import { audibleSamplerLanesOf, samplerLanesOf, type SamplerLane } from "./samplerLanePlayback";
import { sampledStandDownIndexes } from "./sampledLanes";
import { findSampleAsset } from "../data/sampleCatalogue";
import type { SampleLoader } from "./sampleLoader";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { SequencerPattern } from "../types/genre";
export interface SamplerLaneProgress { loaded: number; total: number; }
export interface SamplerLanePreparation extends SamplerLaneProgress { ready: boolean; empty: boolean; problems: string[]; }
export interface PrepareSamplerLanesInput {
  pattern: SequencerPattern;
  catalogue: readonly SampleAsset[];
  loader: SampleLoader;
  bpm?: number;
  lanes?: readonly SamplerLane[];
  getTrackState?: (index: number) => { mute?: boolean; solo?: boolean } | undefined;
  getTrackStates?: () => readonly { mute?: boolean; solo?: boolean }[];
  onProgress?: (progress: SamplerLaneProgress) => void;
}
function noteKey(assetId: string, pitch: number, technique: string | undefined): string {
  return `${assetId}\u0000${pitch}\u0000${technique ?? ""}`;
}
export function standDownSamplerLanes(
  pattern: Pick<SequencerPattern, "tracks">,
  catalogue: readonly SampleAsset[]
): SamplerLane[] {
  const stoodDown = sampledStandDownIndexes(pattern, catalogue);
  const lanes: SamplerLane[] = [];
  (pattern.tracks ?? []).forEach((track, index) => {
    const assetId = stoodDown.get(index);
    if (assetId === undefined) return;
    if (!findSampleAsset(assetId, catalogue)) return;
    lanes.push({ sourceTrackId: track.track_id ?? track.name ?? `lane-${index}`, lane: track });
  });
  return lanes;
}
export async function prepareSamplerLanes(input: PrepareSamplerLanesInput): Promise<SamplerLanePreparation> {
  const lanes =
    input.lanes ??
    (input.getTrackState && input.getTrackStates
      ? audibleSamplerLanesOf(input.pattern, input.getTrackState, input.getTrackStates)
      : samplerLanesOf(input.pattern));
  const events = planSamplerSteps(lanes, input.bpm === undefined ? {} : { bpm: input.bpm });
  const wanted = new Map<string, { assetId: string; pitch: number; technique?: string }>();
  for (const event of events) {
    const key = noteKey(event.assetId, event.pitch, event.technique);
    if (!wanted.has(key)) wanted.set(key, { assetId: event.assetId, pitch: event.pitch, ...(event.technique === undefined ? {} : { technique: event.technique }) });
  }
  const problems: string[] = [];
  let loaded = 0;
  const total = wanted.size;
  input.onProgress?.({ loaded, total });
  for (const note of wanted.values()) {
    try {
      await input.loader.loadNote(note.assetId, note.pitch, note.technique === undefined ? undefined : { technique: note.technique });
      loaded += 1;
    } catch (error) {
      problems.push(
        `${note.assetId} note ${note.pitch}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    input.onProgress?.({ loaded, total });
  }
  return { loaded, total, ready: problems.length === 0, empty: total === 0, problems };
}
