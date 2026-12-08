import { useCallback, useMemo, useRef, useState } from "react";
import { sampledKeyCoverage, type CoverageAsset, type SampledKeyCoverage } from "../features/sampledCoverage/sampledKeyCoverage";
import { cachedProgramText, catalogueProgramText, type InstrumentAsset, type ProgramTextSource } from "../features/sampledCoverage/programText";
import type { SampleAsset } from "../data/sampleCatalogue";
export type SampledCoverageStatus = "idle" | "loading" | "ready" | "failed";
export interface SampledCoverageEntry {
  status: SampledCoverageStatus;
  coverage?: SampledKeyCoverage | null;
  program?: string;
  reason?: string;
  unloaded?: boolean;
}
export interface SampledCoverageLookup {
  statusOf(assetId: string | undefined): SampledCoverageStatus;
  coverageOf(assetId: string | undefined): SampledKeyCoverage | null | undefined;
  programOf(assetId: string | undefined): string | undefined;
  reasonOf(assetId: string | undefined): string | undefined;
  request(assetId: string | undefined): void;
}
export interface UseSampledCoverageOptions { programText?: ProgramTextSource; }
const defaultProgramText = cachedProgramText(catalogueProgramText());
export function useSampledCoverage(
  assets: readonly SampleAsset[],
  options: UseSampledCoverageOptions = {}
): SampledCoverageLookup {
  const entries = useRef(new Map<string, SampledCoverageEntry>());
  const [, bump] = useState(0);
  const assetsRef = useRef(assets);
  assetsRef.current = assets;
  const sourceRef = useRef<{ source: ProgramTextSource | undefined; cached: ProgramTextSource } | undefined>(undefined);
  if (sourceRef.current === undefined || sourceRef.current.source !== options.programText) {
    sourceRef.current = { source: options.programText, cached: options.programText === undefined ? defaultProgramText : cachedProgramText(options.programText) };
    entries.current.clear();
  }
  const request = useCallback((assetId: string | undefined) => {
    if (assetId === undefined) return;
    const existing = entries.current.get(assetId);
    const asset = assetsRef.current.find((candidate) => candidate.assetId === assetId);
    if (existing && !(existing.unloaded === true && asset?.sfz)) return;
    if (!asset) {
      entries.current.set(assetId, {
        status: "failed",
        reason: `no sample "${assetId}" in this catalogue`,
        unloaded: true,
      });
      bump((value) => value + 1);
      return;
    }
    if (!asset.sfz) {
      entries.current.set(assetId, {
        status: "failed",
        reason: `sample "${assetId}" is not an instrument (it has no sfz)`,
      });
      bump((value) => value + 1);
      return;
    }
    entries.current.set(assetId, { status: "loading" });
    bump((value) => value + 1);
    const source = sourceRef.current!.cached;
    source(asset as InstrumentAsset)
      .then((text) => {
        entries.current.set(assetId, { status: "ready", coverage: sampledKeyCoverage(asset as CoverageAsset, text), program: text });
        bump((value) => value + 1);
      })
      .catch((error: unknown) => {
        entries.current.set(assetId, { status: "failed", reason: error instanceof Error ? error.message : String(error) });
        bump((value) => value + 1);
      });
  }, []);
  return useMemo<SampledCoverageLookup>(
    () => ({
      statusOf: (assetId) => (assetId === undefined ? "idle" : entries.current.get(assetId)?.status ?? "idle"),
      coverageOf: (assetId) => (assetId === undefined ? undefined : entries.current.get(assetId)?.coverage),
      programOf: (assetId) => (assetId === undefined ? undefined : entries.current.get(assetId)?.program),
      reasonOf: (assetId) => (assetId === undefined ? undefined : entries.current.get(assetId)?.reason),
      request,
    }),
    [request, options.programText]
  );
}
