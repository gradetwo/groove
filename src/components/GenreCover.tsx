import React, { useState } from "react";
import { genreCoverCandidates, genreCoverThumbCandidates, genreCoverUrl } from "../utils/genreArt";
import { useSkin } from "../hooks/useSkin";
export interface GenreCoverProps { genreId: string; className?: string; eager?: boolean; testId?: string; thumb?: boolean; }
export function GenreCover({ genreId, className, eager = false, testId, thumb = true }: GenreCoverProps) {
  const { skin } = useSkin();
  const [failed, setFailed] = useState<readonly string[]>([]);
  const candidates = thumb ? genreCoverThumbCandidates(genreId, skin) : genreCoverCandidates(genreId, skin);
  const src = candidates.find((candidate) => !failed.includes(candidate));
  if (!src) return null;
  return (
    <img src={src} alt="" data-testid={testId} loading={eager ? "eager" : "lazy"} decoding="async" className={className} onError={() => setFailed((previous) => (previous.includes(src) ? previous : [...previous, src]))} />
  );
}
export function genreCoverForSkin(genreId: string, skin: string | undefined, thumb = true): string {
  const [primary] = thumb ? genreCoverThumbCandidates(genreId, skin) : genreCoverCandidates(genreId, skin);
  return primary ?? genreCoverUrl(genreId);
}
