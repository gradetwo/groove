import { parseManifest, sampleAssetsFromManifest, type ManifestResult } from "./sampleManifest";
import { mergeUserLibraries, type UserSoundLibrary } from "./userLibraries";
import { sampledAssetForLane } from "./sampledInstruments";
export interface SampleAsset {
  assetId: string;
  name: string;
  category?: string;
  subcategory?: string;
  kind: "loop" | "one-shot";
  seconds: number;
  url?: string;
  fallbackUrl?: string;
  sfz?: { url: string; fallbackUrl?: string; path?: string; };
}
export const SAMPLE_CATALOGUE: readonly SampleAsset[] = [];
export function findSampleAsset(assetId: string, catalogue: readonly SampleAsset[] = SAMPLE_CATALOGUE): SampleAsset | null {
  return catalogue.find((asset) => asset.assetId === assetId) ?? null;
}
export function sampleAssetIds(catalogue: readonly SampleAsset[] = SAMPLE_CATALOGUE): string[] {
  return catalogue.map((asset) => asset.assetId);
}
export function sampleReferenceProblem(
  track: { track_id?: string; instrument?: string; sample?: { assetId?: string } },
  catalogue: readonly SampleAsset[] = SAMPLE_CATALOGUE
): string | null {
  const kind = (track.track_id ?? "").toLowerCase();
  const declared = track.sample?.assetId;
  const assetId = sampledAssetForLane(track);
  if (declared && assetId === undefined) {
    return `lane "${track.track_id}" carries a sample id, but a "${track.track_id}" lane cannot play one — only an audio lane, or a bass/chords/lead lane whose instrument is mapped in src/data/sampledInstruments.ts, sounds a catalogue recording`;
  }
  if (kind !== "audio" && assetId === undefined) return null;
  if (!assetId) {
    return "an audio lane must name a sample — without one it would play nothing, which is indistinguishable from a broken lane";
  }
  if (!findSampleAsset(assetId, catalogue)) {
    const known = sampleAssetIds(catalogue);
    return known.length
      ? `no sample "${assetId}" — the catalogue holds ${known.join(", ")}`
      : `no sample "${assetId}" — no samples ship with the app yet, so every sample reference is an error until they do`;
  }
  return null;
}
export function catalogueFromManifestText(
  text: string,
  root: string,
  libraries: readonly UserSoundLibrary[] = [],
  prepared?: ManifestResult
): { assets: SampleAsset[]; problems: string[] } {
  const parsed = prepared ?? parseManifest(text);
  if (!parsed.ok || !parsed.manifest) {
    return { assets: [], problems: parsed.errors.map((error) => `manifest: ${error}`) };
  }
  const merged =
    libraries.length === 0
      ? { manifest: parsed.manifest, problems: [] as string[], added: [] as string[] }
      : mergeUserLibraries(parsed.manifest, libraries);
  const { assets, problems } = sampleAssetsFromManifest(merged.manifest, root);
  return { assets, problems: [...merged.problems, ...problems] };
}
