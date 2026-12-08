import { useEffect, useState } from "react";
import { genreCoverCandidates } from "../utils/genreArt";
import { useSkin } from "./useSkin";
export interface LabelArt { image: CanvasImageSource; key: string; }
const DECODED_CAP = 24;
const decoded = new Map<string, CanvasImageSource>();
function remember(url: string, image: CanvasImageSource): void {
  decoded.delete(url);
  decoded.set(url, image);
  while (decoded.size > DECODED_CAP) {
    const oldest = decoded.keys().next();
    if (oldest.done) break;
    decoded.delete(oldest.value);
  }
}
interface Loaded { genreId: string; art: LabelArt | null; pending: boolean; }
export function useLabelArt(genreId: string): LabelArt | null {
  const { skin } = useSkin();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [shown, setShown] = useState<LabelArt | null>(null);
  useEffect(() => {
    const candidates = genreCoverCandidates(genreId, skin);
    let alive = true;
    const cachedKey = candidates.find((url) => decoded.has(url));
    if (cachedKey !== undefined) {
      const art = { image: decoded.get(cachedKey)!, key: cachedKey };
      setLoaded({ genreId, art, pending: false });
      setShown(art);
      return () => {
        alive = false;
      };
    }
    setLoaded((current) => (current?.genreId === genreId ? current : { genreId, art: null, pending: true }));
    const tryNext = (index: number) => {
      if (!alive) return;
      if (index >= candidates.length) {
        setLoaded({ genreId, art: null, pending: false });
        return;
      }
      const url = candidates[index];
      const image = new Image();
      image.decoding = "async";
      image.onload = () => {
        remember(url, image);
        if (!alive) return;
        const art = { image, key: url };
        setLoaded({ genreId, art, pending: false });
        setShown(art);
      };
      image.onerror = () => tryNext(index + 1);
      image.src = url;
    };
    tryNext(0);
    return () => {
      alive = false;
    };
  }, [genreId, skin]);
  if (loaded?.genreId === genreId) return loaded.art ?? (loaded.pending ? shown : null);
  return loaded?.pending ? shown : null;
}
