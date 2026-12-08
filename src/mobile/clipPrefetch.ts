import { clipForGenre, type GenreClip, type GenreClipManifest } from "../data/genreClips";
import { nextGenreForMode, type PlayMode } from "./vinyl/vinylMath";
export interface ClipPrefetchOptions { element?: HTMLMediaElement | null; url?: string; }
export class ClipPrefetch {
  private readonly blobs = new Map<string, string>();
  private pending?: Promise<string | undefined>;
  private disposed = false;
  cached(url: string): string | undefined {
    return this.blobs.get(url);
  }
  private isLoading(element: HTMLMediaElement | null | undefined, clipUrl: string | undefined): boolean {
    if (!element || !clipUrl) return false;
    return element.src === clipUrl && element.networkState === HTMLMediaElement.NETWORK_LOADING;
  }
  release(url: string, keep?: string): void {
    const objectUrl = this.blobs.get(url);
    if (!objectUrl || objectUrl === keep) return;
    URL.revokeObjectURL(objectUrl);
    this.blobs.delete(url);
  }
  load(url: string, options: ClipPrefetchOptions = {}): Promise<string | undefined> {
    const cached = this.cached(url);
    if (cached) return Promise.resolve(cached);
    if (this.disposed) return Promise.resolve(undefined);
    if (this.isLoading(options.element, options.url ?? url)) return Promise.resolve(undefined);
    if (!this.pending) {
      this.pending = this.fetchAsObjectUrl(url).finally(() => {
        this.pending = undefined;
      });
    }
    return this.pending;
  }
  private static shared: ClipPrefetch | null = null;
  static forApp(): ClipPrefetch {
    if (!ClipPrefetch.shared) ClipPrefetch.shared = new ClipPrefetch();
    return ClipPrefetch.shared;
  }
  private async fetchAsObjectUrl(url: string): Promise<string | undefined> {
    try {
      const response = await fetch(url);
      if (!response.ok) return undefined;
      const blob = await response.blob();
      if (typeof URL.createObjectURL !== "function") return undefined;
      const objectUrl = URL.createObjectURL(blob);
      if (this.disposed) {
        URL.revokeObjectURL(objectUrl);
        return undefined;
      }
      this.blobs.set(url, objectUrl);
      return objectUrl;
    } catch {
      return undefined;
    }
  }
  dispose(): void {
    this.disposed = true;
    for (const objectUrl of this.blobs.values()) URL.revokeObjectURL(objectUrl);
    this.blobs.clear();
  }
}
export const whenIdle = (run: () => void): (() => void) => {
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof idle === "function") {
    const id = idle(run, { timeout: 800 });
    return () => (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(run, 0);
  return () => window.clearTimeout(id);
};
export function prefetchClipForGenre(manifest: GenreClipManifest | null | undefined, genreId: string | null | undefined): () => void {
  if (!genreId || !manifest) return () => {};
  const clip: GenreClip | undefined = clipForGenre(manifest, genreId);
  if (!clip) return () => {};
  let cancelled = false;
  const cancel = whenIdle(() => {
    if (cancelled) return;
    void ClipPrefetch.forApp().load(clip.url).catch(() => {});
  });
  return () => {
    cancelled = true;
    cancel();
  };
}
export function resetSharedClipPrefetch(): void {
  ClipPrefetch.forApp().dispose();
  (ClipPrefetch as unknown as { shared: ClipPrefetch | null }).shared = null;
}
export function nextClipToWarm(
  playMode: PlayMode,
  currentGenreId: string | null | undefined,
  index: readonly { id: string; category: string }[]
): string | null {
  if (playMode === "one" || !currentGenreId) return null;
  return nextGenreForMode(playMode, currentGenreId, index, 1);
}
