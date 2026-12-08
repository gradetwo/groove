import { expandRemoteIncludes } from "../../audio/sfz/remoteIncludes";
import type { SampleAsset } from "../../data/sampleCatalogue";
export type InstrumentAsset = SampleAsset & { sfz: NonNullable<SampleAsset["sfz"]> };
export type ProgramTextFetcher = (url: string) => Promise<string>;
export type ProgramTextSource = (asset: InstrumentAsset) => Promise<string>;
export const fetchProgramText: ProgramTextFetcher = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`SFZ "${url}" could not be fetched (${response.status})`);
  return response.text();
};
export function catalogueProgramText(fetchText: ProgramTextFetcher = fetchProgramText): ProgramTextSource {
  return async (asset) => {
    const addresses = [asset.sfz.url, asset.sfz.fallbackUrl].filter(
      (url): url is string => typeof url === "string" && url.length > 0
    );
    let raw: string | undefined;
    let firstFailure: unknown;
    for (const url of addresses) {
      try {
        raw = await fetchText(url);
        break;
      } catch (error) {
        if (firstFailure === undefined) firstFailure = error;
      }
    }
    if (raw === undefined) {
      throw firstFailure instanceof Error
        ? firstFailure
        : new Error(`no address served the program for "${asset.assetId}"`);
    }
    const programPath = asset.sfz.path;
    const baseUrl = programPath ? asset.sfz.url.slice(0, asset.sfz.url.length - programPath.length) : asset.sfz.url;
    const expanded = await expandRemoteIncludes(raw, { fetchText, programUrl: programPath || asset.sfz.url, baseUrl });
    return expanded.text;
  };
}
export function cachedProgramText(source: ProgramTextSource): ProgramTextSource {
  const cache = new Map<string, Promise<string>>();
  return (asset) => {
    const cached = cache.get(asset.assetId);
    if (cached) return cached;
    const pending = source(asset).catch((error: unknown) => {
      cache.delete(asset.assetId);
      throw error;
    });
    cache.set(asset.assetId, pending);
    return pending;
  };
}
