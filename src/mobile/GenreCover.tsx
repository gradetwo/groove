import React, { useState } from "react";
import { genreCoverCandidates, genreCoverUrl } from "./genreArt";
import { useSkin } from "../hooks/useSkin";
export interface GenreCoverProps { genreId: string; className?: string; eager?: boolean; testId?: string; }
export function GenreCover({ genreId, className, eager = false, testId }: GenreCoverProps) {
  const { skin } = useSkin();
  const [failed, setFailed] = useState<readonly string[]>([]);
  const candidates = genreCoverCandidates(genreId, skin);
  const src = candidates.find((candidate) => !failed.includes(candidate));
  if (!src) return null;
  return (
    <img src={src} alt="" data-testid={testId} loading={eager ? "eager" : "lazy"} className={className} onError={() => setFailed((previous) => (previous.includes(src) ? previous : [...previous, src]))} />
  );
}
export function genreCoverForSkin(genreId: string, skin: string | undefined): string {
  const [primary] = genreCoverCandidates(genreId, skin);
  return primary ?? genreCoverUrl(genreId);
}
