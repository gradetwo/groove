import { findSampleAsset, type SampleAsset } from "../data/sampleCatalogue";
import { sampledAssetForLane } from "../data/sampledInstruments";
import { stepPitches, stepVelocity } from "../data/noteLayer";
import { standDownSamplerLanes } from "../audio/samplerLanePrepare";
import type { SampleLoader } from "../audio/sampleLoader";
import type { SequencerPattern } from "../types/genre";
export interface SamplerLedgerLane { name: string; instrument?: string; assetId: string; notes: Array<{ step: number; pitch: number; velocity: number }>; }
export interface SamplerLedgerAsset {
  assetId: string;
  sourceUrl?: string;
  mirrorUrl?: string;
  notes: number[];
  loaded: number;
  samplePaths: string[];
  problems: string[];
}
export interface SamplerPlayRecord {
  entry: string;
  genre?: string;
  at: string;
  lanes: SamplerLedgerLane[];
  laneCount: number;
  assets: SamplerLedgerAsset[];
  progress: { loaded: number; total: number } | null;
  ready: boolean;
  empty: boolean;
  problems: string[];
  loaderBuilds?: number;
  decodes: number;
}
let record: SamplerPlayRecord | null = null;
export function publishSamplerPlay(next: SamplerPlayRecord): void {
  record = next;
}
export function samplerPlayRecord(): SamplerPlayRecord | null {
  return record;
}
export function __resetSamplerPlayLedger(): void {
  record = null;
}
export function ledgerLanesOf(pattern: SequencerPattern, assets: readonly SampleAsset[]): SamplerLedgerLane[] {
  return standDownSamplerLanes(pattern, assets).map(({ lane }) => ({
    name: lane.name || lane.track_id || "lane",
    ...(lane.instrument === undefined ? {} : { instrument: lane.instrument }),
    assetId: sampledAssetForLane(lane) ?? "",
    notes: lane.steps.flatMap((value, step) =>
      value
        ? stepPitches(lane, step).map((pitch) => ({ step, pitch, velocity: Math.round(stepVelocity(lane, step) * 127) }))
        : []
    ),
  }));
}
export function observingSamplerLoader(
  loader: SampleLoader,
  assets: readonly SampleAsset[],
  observed: Map<string, SamplerLedgerAsset>
): SampleLoader {
  const describe = (assetId: string): SamplerLedgerAsset => {
    const asset = findSampleAsset(assetId, assets);
    return {
      assetId,
      ...(asset?.sfz?.url ?? asset?.url ? { sourceUrl: asset?.sfz?.url ?? asset?.url } : {}),
      ...(asset?.sfz?.fallbackUrl ?? asset?.fallbackUrl
        ? { mirrorUrl: asset?.sfz?.fallbackUrl ?? asset?.fallbackUrl }
        : {}),
      notes: [],
      loaded: 0,
      samplePaths: [],
      problems: [],
    };
  };
  return {
    load: (assetId: string) => loader.load(assetId),
    loadNote: async (assetId, note, options) => {
      let entry = observed.get(assetId);
      if (entry === undefined) {
        entry = describe(assetId);
        observed.set(assetId, entry);
      }
      if (!entry.notes.includes(note)) entry.notes.push(note);
      try {
        const answer = await loader.loadNote(assetId, note, options);
        entry.loaded += 1;
        if (answer.samplePath && !entry.samplePaths.includes(answer.samplePath)) entry.samplePaths.push(answer.samplePath);
        return answer;
      } catch (error) {
        entry.problems.push(`${assetId} note ${note}: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
    },
    decodes: () => loader.decodes(),
  };
}
