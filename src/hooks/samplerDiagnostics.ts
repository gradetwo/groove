import { sampledKeyCoverage, notesOutsideCoverage, keyRuns, type CoverageAsset } from "../features/sampledCoverage/sampledKeyCoverage";
import { cachedProgramText, catalogueProgramText, type InstrumentAsset } from "../features/sampledCoverage/programText";
import { appCatalogueRuntime } from "../data/sampleCatalogueRuntime";
import { findSampleAsset } from "../data/sampleCatalogue";
import { samplerPlayRecord, type SamplerPlayRecord } from "./samplerPlayLedger";
const programText = cachedProgramText(catalogueProgramText());
export type SamplerCoverageStatus = "idle" | "loading" | "ready" | "failed" | "not-an-instrument";
export interface SamplerDiagAsset {
  assetId: string;
  sourceUrl?: string;
  mirrorUrl?: string;
  mirrorOnly: boolean;
  notes: number[];
  loaded: number;
  samplePaths: string[];
  problems: string[];
  lanes: string[];
  written: Array<{ step: number; pitch: number; velocity: number }>;
  coverageStatus: SamplerCoverageStatus;
  coverageRange?: string;
  playableKeys?: number;
  outside?: number[];
  coverageReason?: string;
}
export interface SamplerAddressProbe { assetId: string; kind: "source" | "mirror"; url: string; status: string; ok: boolean; reason?: string; }
export interface SamplerDiagView {
  record: SamplerPlayRecord | null;
  melodicLanes: Array<{ name: string; instrument?: string; assetId: string }>;
  drumLanes: Array<{ name: string; instrument?: string; assetId: string }>;
  assets: SamplerDiagAsset[];
  lines: string[];
}
function distinctPitches(notes: readonly { pitch: number }[]): number[] {
  return [...new Set(notes.map((note) => note.pitch))].sort((a, b) => a - b);
}
function rangeLabel(keys: readonly number[], holes: readonly number[]): string {
  if (keys.length === 0) return "no key sounds";
  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  const holesLabel = holes.length > 0 ? `，缺 ${keyRuns(holes).map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ")}` : "";
  return `${first}–${last}${holesLabel}`;
}
const coverageCache = new Map<string, { status: SamplerCoverageStatus; label?: string; playableKeys?: number; outside?: number[]; reason?: string }>();
async function readCoverage(
  assetId: string,
  written: readonly { step: number; pitch: number; velocity: number }[]
): Promise<{ status: SamplerCoverageStatus; label?: string; playableKeys?: number; outside?: number[]; reason?: string }> {
  const cached = coverageCache.get(assetId);
  if (cached) return cached;
  const asset = findSampleAsset(assetId, appCatalogueRuntime.assets);
  if (asset === null) {
    const failure = { status: "idle" as const, reason: `the session's catalogue does not carry "${assetId}"` };
    coverageCache.set(assetId, failure);
    return failure;
  }
  if (!asset.sfz) {
    const failure = { status: "not-an-instrument" as const, reason: `"${assetId}" is a sample, not an instrument, so a note cannot select from it` };
    coverageCache.set(assetId, failure);
    return failure;
  }
  try {
    const text = await programText(asset as InstrumentAsset);
    const coverage = sampledKeyCoverage(asset as CoverageAsset, text);
    const outside = notesOutsideCoverage(asset as CoverageAsset, text, written);
    const answer = {
      status: "ready" as const,
      label: coverage === null ? "no key sounds" : rangeLabel(coverage.keys, coverage.holes),
      playableKeys: coverage === null ? 0 : coverage.keys.length,
      outside: outside.map((note) => note.pitch),
    };
    coverageCache.set(assetId, answer);
    return answer;
  } catch (error) {
    const failure = { status: "failed" as const, reason: error instanceof Error ? error.message : String(error) };
    coverageCache.set(assetId, failure);
    return failure;
  }
}
export function __resetSamplerDiagnostics(): void {
  coverageCache.clear();
}
export async function samplerDiagView(): Promise<SamplerDiagView> {
  const record = samplerPlayRecord();
  if (record === null) {
    return { record: null, melodicLanes: [], drumLanes: [], assets: [], lines: ["no play has been recorded on this page yet — press Play and this fills in."] };
  }
  const byAsset = new Map<string, SamplerDiagAsset>();
  for (const lane of record.lanes) {
    const asset = findSampleAsset(lane.assetId, appCatalogueRuntime.assets);
    const existing = byAsset.get(lane.assetId);
    const target =
      existing ??
      ({
        assetId: lane.assetId,
        ...(asset?.sfz?.url ?? asset?.url ? { sourceUrl: asset?.sfz?.url ?? asset?.url } : {}),
        ...(asset?.sfz?.fallbackUrl ?? asset?.fallbackUrl
          ? { mirrorUrl: asset?.sfz?.fallbackUrl ?? asset?.fallbackUrl }
          : {}),
        mirrorOnly: (asset?.sfz?.url ?? asset?.url) === undefined,
        notes: [],
        loaded: 0,
        samplePaths: [],
        problems: [],
        lanes: [],
        written: [],
        coverageStatus: "idle" as const,
      } satisfies SamplerDiagAsset);
    target.lanes.push(lane.name);
    target.written.push(...lane.notes);
    if (!existing) byAsset.set(lane.assetId, target);
  }
  for (const observed of record.assets) {
    const target = byAsset.get(observed.assetId);
    if (!target) continue;
    target.notes = [...observed.notes].sort((a, b) => a - b);
    target.loaded = observed.loaded;
    target.samplePaths = observed.samplePaths;
    target.problems = observed.problems;
  }
  const assets = [...byAsset.values()];
  await Promise.all(
    assets.map(async (asset) => {
      const reading = await readCoverage(asset.assetId, asset.written);
      asset.coverageStatus = reading.status;
      if (reading.label !== undefined) asset.coverageRange = reading.label;
      if (reading.playableKeys !== undefined) asset.playableKeys = reading.playableKeys;
      if (reading.outside !== undefined) asset.outside = reading.outside;
      if (reading.reason !== undefined) asset.coverageReason = reading.reason;
    })
  );
  const melodicLanes = record.lanes
    .filter((lane) => lane.notes.length > 0)
    .map(({ name, instrument, assetId }) => ({ name, ...(instrument === undefined ? {} : { instrument }), assetId }));
  const drumLanes = record.lanes
    .filter((lane) => lane.notes.length === 0)
    .map(({ name, instrument, assetId }) => ({ name, ...(instrument === undefined ? {} : { instrument }), assetId }));
  const lines: string[] = [];
  lines.push(`entry      ${record.entry}${record.genre === undefined ? "" : ` · ${record.genre}`} · ${record.at}`);
  lines.push(
    `lanes      ${record.lanes.length} of ${record.laneCount} mapped · 旋律 ${melodicLanes.length} · 鼓 ${drumLanes.length}`
  );
  if (record.lanes.length === 0) {
    lines.push("           no lane of this pattern is a catalogue recording — every lane is the built-in synthesiser.");
  }
  for (const lane of record.lanes) {
    const pitches = distinctPitches(lane.notes);
    lines.push(
      `  lane     ${lane.name} → ${lane.instrument ?? "(no instrument)"} → ${lane.assetId}${
        lane.notes.length === 0 ? "  [writes no pitch: nothing to fetch]" : `  written ${pitches.join(", ")} (${lane.notes.length} notes)`
      }`
    );
  }
  for (const asset of assets) {
    lines.push(`  asset    ${asset.assetId}`);
    lines.push(`    source ${asset.sourceUrl ?? "— (no pinned source address on the catalogue entry)"}`);
    lines.push(`    mirror ${asset.mirrorUrl ?? "— (no mirror address on the catalogue entry)"}`);
    lines.push(`    lanes  ${asset.lanes.join(", ")}`);
    lines.push(
      `    asked  ${asset.notes.length} distinct → ${asset.loaded} resolved${
        asset.samplePaths.length > 0 ? ` · e.g. ${asset.samplePaths[0]}` : ""
      }`
    );
    lines.push(
      asset.problems.length === 0
        ? "    served  ok (which host answered is not reported by the loader for a successful load — press 探测 to ask the two addresses)"
        : `    served  FAILED · ${asset.problems.length} note(s) · ${asset.problems[0]}`
    );
    if (asset.written.length > 0) {
      const written = distinctPitches(asset.written);
      lines.push(`    written ${written.join(", ")} (${asset.written.length} notes)`);
    }
    lines.push(
      asset.coverageStatus === "ready"
        ? `    playable ${asset.coverageRange} · ${asset.playableKeys} keys · 超出 ${asset.outside?.length ?? 0} note(s)${
            asset.outside && asset.outside.length > 0 ? ` (${[...new Set(asset.outside)].sort((a, b) => a - b).join(", ")})` : ""
          }`
        : `    playable not read (${asset.coverageStatus})${asset.coverageReason === undefined ? "" : `: ${asset.coverageReason}`}`
    );
  }
  lines.push(
    `progress   ${
      record.progress === null ? "nothing to wait for" : `${record.progress.loaded} / ${record.progress.total} ready`
    } · ready ${record.ready} · empty ${record.empty}`
  );
  if (record.problems.length > 0) {
    lines.push(`problems   ${record.problems.length}`);
    for (const problem of record.problems) lines.push(`  problem  ${problem}`);
  } else {
    lines.push("problems   none — every mapped lane this session can serve was served");
  }
  lines.push(
    `cache      loader builds ${
      record.loaderBuilds === undefined ? "not reported on this entry" : record.loaderBuilds
    } · decodes ${record.decodes} (a second play that reports decodes again is a cache miss)`
  );
  return { record, melodicLanes, drumLanes, assets, lines };
}
export async function probeSamplerAddresses(): Promise<SamplerAddressProbe[]> {
  const record = samplerPlayRecord();
  if (record === null) return [];
  const addresses = new Map<string, { source?: string; mirror?: string }>();
  for (const lane of record.lanes) {
    if (addresses.has(lane.assetId)) continue;
    const asset = findSampleAsset(lane.assetId, appCatalogueRuntime.assets);
    addresses.set(lane.assetId, {
      ...(asset?.sfz?.url ?? asset?.url ? { source: asset?.sfz?.url ?? asset?.url } : {}),
      ...(asset?.sfz?.fallbackUrl ?? asset?.fallbackUrl ? { mirror: asset?.sfz?.fallbackUrl ?? asset?.fallbackUrl } : {}),
    });
  }
  const probes: SamplerAddressProbe[] = [];
  for (const [assetId, { source, mirror }] of addresses) {
    for (const [kind, url] of [["source", source], ["mirror", mirror]] as const) {
      if (url === undefined) continue;
      try {
        const response = await fetch(url);
        probes.push({ assetId, kind, url, status: String(response.status), ok: response.ok });
      } catch (error) {
        probes.push({ assetId, kind, url, status: "—", ok: false, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return probes;
}
