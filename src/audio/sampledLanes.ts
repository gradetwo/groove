import { isAudioLane } from "./offlineAudioLanes";
import { findSampleAsset, type SampleAsset } from "../data/sampleCatalogue";
import { isSampledLane, sampledAssetForLane, sampledInstrumentGap } from "../data/sampledInstruments";
import type { SequencerPattern, SequencerTrack } from "../types/genre";
export interface SampledLaneRef { trackIndex: number; assetId: string; name: string; }
export function sampledLaneRefs(pattern: Pick<SequencerPattern, "tracks">): SampledLaneRef[] {
  const refs: SampledLaneRef[] = [];
  (pattern.tracks ?? []).forEach((track: SequencerTrack, trackIndex: number) => {
    const assetId = sampledAssetForLane(track);
    if (assetId === undefined) return;
    refs.push({ trackIndex, assetId, name: track.name || track.track_id });
  });
  return refs;
}
export function sampledStandDownIndexes(
  pattern: Pick<SequencerPattern, "tracks">,
  catalogue: readonly SampleAsset[]
): Map<number, string> {
  const stoodDown = new Map<number, string>();
  (pattern.tracks ?? []).forEach((track: SequencerTrack, trackIndex: number) => {
    const assetId = sampledAssetForLane(track);
    if (assetId !== undefined && findSampleAsset(assetId, catalogue)) {
      stoodDown.set(trackIndex, assetId);
      return;
    }
    if (isAudioLane(track) && assetId !== undefined) stoodDown.set(trackIndex, assetId);
  });
  return stoodDown;
}
export function sampledInstrumentProblems(
  pattern: Pick<SequencerPattern, "tracks">,
  catalogue: readonly SampleAsset[]
): string[] {
  const problems: string[] = [];
  (pattern.tracks ?? []).forEach((track: SequencerTrack, trackIndex: number) => {
    const gap = sampledInstrumentGap(track, catalogue);
    if (gap === undefined) return;
    problems.push(`${track.name || track.track_id} (track ${trackIndex}): ${gap}`);
  });
  return problems;
}
export function reportSampledLaneProblems(
  problems: readonly string[],
  warn: (message: string) => void = (message) => {
    // eslint-disable-next-line no-console -- the same prefix and shape `useTransportControls` reports lane problems with
    console.warn(message);
  }
): string[] {
  const reported = problems.map((problem) => `[sampled-instrument] ${problem}`);
  for (const line of reported) warn(line);
  return reported;
}
export { isSampledLane };
