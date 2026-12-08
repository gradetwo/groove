import { useCallback, useEffect, useState } from "react";
import { clipForGenre, readClipManifest, type GenreClip, type GenreClipManifest } from "../data/genreClips";
export interface ClipManifestLookup { loading: boolean; unavailable: string | null; clipFor: (genreId: string) => GenreClip | undefined; }
export function useClipManifest(): ClipManifestLookup {
  const [manifest, setManifest] = useState<GenreClipManifest | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const base = (import.meta.env?.BASE_URL ?? "/").replace(/\/+$/, "");
        const response = await fetch(`${base}/genre-clips.json`);
        if (!response.ok) throw new Error(String(response.status));
        const read = readClipManifest(await response.json());
        if (cancelled) return;
        setManifest(read);
        if (read.clips.length === 0) setFailed(read.emptyReason ?? "the manifest lists no clips");
      } catch (error: unknown) {
        if (!cancelled) setFailed(error instanceof Error ? error.message : String(error));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);
  const clipFor = useCallback(
    (genreId: string) => (manifest ? clipForGenre(manifest, genreId) : undefined),
    [manifest]
  );
  return { loading: manifest === null && failed === null, unavailable: failed, clipFor };
}
export interface GenreClipResult { clip: GenreClip | undefined; loading: boolean; unavailable: string | null; }
export function useGenreClip(genreId: string): GenreClipResult {
  const { loading, unavailable, clipFor } = useClipManifest();
  return { clip: clipFor(genreId), loading, unavailable };
}
export function playClipAudition(url: string, onFailure: () => void): HTMLAudioElement {
  const audio = new Audio(url);
  audio.loop = true;
  audio.setAttribute("data-testid", "clip-audition-audio");
  audio.hidden = true;
  if (typeof document !== "undefined") document.body.appendChild(audio);
  void audio.play().catch(onFailure);
  return audio;
}
export function stopClipAudition(audio: HTMLAudioElement | null): void {
  if (!audio) return;
  audio.pause();
  audio.remove();
}
