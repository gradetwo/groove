import type { OfflineAudioLaneProblem, OfflineAudioLaneRef, OfflineAudioLaneReport } from "../../../audio/offlineAudioLanes";
import type { RenderWavOptions } from "../../../audio/WavExporter";
import type { SampleAsset } from "../../../data/sampleCatalogue";
import { isSampledLane } from "../../../data/sampledInstruments";
export type AudioLaneRenderOptions = Pick<RenderWavOptions, "audioLaneCatalogue" | "onAudioLanes">;
export function hasAudioLane(pattern: { tracks?: Array<{ track_id?: string; instrument?: string; sample?: { assetId?: string } }> }): boolean {
  return (pattern.tracks ?? []).some((track) => (track.track_id || "").toLowerCase() === "audio" || isSampledLane(track));
}
export function audioLaneRenderOptions(
  catalogue: readonly SampleAsset[],
  onReport: (report: OfflineAudioLaneReport) => void
): AudioLaneRenderOptions {
  return { audioLaneCatalogue: catalogue, onAudioLanes: onReport };
}
export interface AudioLaneExportFacts { rendered: string[]; problems: string[]; }
function laneName(ref: OfflineAudioLaneRef | OfflineAudioLaneProblem): string {
  return ref.name || ref.laneId || ref.track_id || "audio lane";
}
export function audioLaneExportFacts(
  report: OfflineAudioLaneReport | null,
  catalogueProblems: readonly string[] = []
): AudioLaneExportFacts {
  return {
    rendered: (report?.lanes ?? []).map(laneName),
    problems: [
      ...catalogueProblems.map((problem) => `sample catalogue: ${problem}`),
      ...(report?.problems ?? []).map((problem) => `${laneName(problem)}: ${problem.reason}`),
    ],
  };
}
export function mergeAudioLaneReports(a: OfflineAudioLaneReport, b: OfflineAudioLaneReport): OfflineAudioLaneReport {
  const key = (lane: OfflineAudioLaneRef) => `${lane.trackIndex}|${lane.laneId ?? lane.track_id}`;
  const seen = new Set(a.lanes.map(key));
  const lanes = [...a.lanes];
  for (const lane of b.lanes) {
    if (seen.has(key(lane))) continue;
    seen.add(key(lane));
    lanes.push(lane);
  }
  return { lanes, events: a.events + b.events, problems: [...a.problems, ...b.problems] };
}
export interface PreparedAudioLaneExport { options: AudioLaneRenderOptions; catalogueProblems: readonly string[]; report: () => OfflineAudioLaneReport | null; }
export async function prepareAudioLaneExport(
  pattern: { tracks?: Array<{ track_id?: string }> },
  loadCatalogue: () => Promise<{ assets: SampleAsset[]; problems: string[] }>
): Promise<PreparedAudioLaneExport> {
  if (!hasAudioLane(pattern)) {
    return { options: {}, catalogueProblems: [], report: () => null };
  }
  const { assets, problems } = await loadCatalogue();
  let accumulated: OfflineAudioLaneReport | null = null;
  return {
    options: audioLaneRenderOptions(assets, (report) => {
      accumulated = accumulated ? mergeAudioLaneReports(accumulated, report) : report;
    }),
    catalogueProblems: problems,
    report: () => accumulated,
  };
}
