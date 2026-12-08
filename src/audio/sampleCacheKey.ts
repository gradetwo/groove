import type { SampleAsset } from "../data/sampleCatalogue";
export const SAMPLE_CACHE_KEY_VERSION = "v1";
function urlIdentity(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}
function libraryIdentity(asset: SampleAsset): string | undefined {
  const candidates: Array<{ url: string; path?: string }> = [];
  if (asset.sfz?.url) candidates.push({ url: asset.sfz.url, ...(asset.sfz.path ? { path: asset.sfz.path } : {}) });
  if (asset.sfz?.fallbackUrl) candidates.push({ url: asset.sfz.fallbackUrl, ...(asset.sfz.path ? { path: asset.sfz.path } : {}) });
  if (asset.url && !isAbsoluteAddress(asset.assetId)) {
    candidates.push({ url: asset.url, path: asset.assetId });
  }
  for (const candidate of candidates) {
    let identity: string;
    try {
      identity = urlIdentity(candidate.url);
    } catch {
      continue;
    }
    const suffix = trimmedSuffix(candidate.path);
    if (suffix && identity.endsWith(suffix)) identity = identity.slice(0, identity.length - suffix.length);
    const root = identity.replace(/\/+$/, "");
    if (root) return root;
  }
  return undefined;
}
function isAbsoluteAddress(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) || value.startsWith("/");
}
function trimmedSuffix(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.replace(/^\/+/, "");
}
export function sampleCacheKey(asset: SampleAsset): string {
  if (asset.sfz) return `${SAMPLE_CACHE_KEY_VERSION}\u0000asset\u0000${asset.assetId}`;
  if (!asset.url) return `${SAMPLE_CACHE_KEY_VERSION}\u0000asset\u0000${asset.assetId}`;
  let url: string;
  try {
    url = urlIdentity(asset.url);
  } catch {
    return `${SAMPLE_CACHE_KEY_VERSION}\u0000url\u0000${asset.url}`;
  }
  const library = libraryIdentity(asset);
  return library ? `${SAMPLE_CACHE_KEY_VERSION}\u0000file\u0000${library}\u0000${url}` : `${SAMPLE_CACHE_KEY_VERSION}\u0000file\u0000\u0000${url}`;
}
export function programCacheKey(url: string): string {
  return `${SAMPLE_CACHE_KEY_VERSION}\u0000program\u0000${url}`;
}
