import { songSlug } from "../utils/songSlug";
export function stemFilename(trackName: string, trackIdx: number, bpm: number): string {
  const trimmed = (trackName ?? "").trim();
  const name = trimmed === "" ? `track_${trackIdx + 1}` : songSlug(trimmed);
  const bpmPart = Number.isFinite(bpm) && bpm > 0 ? `_${Math.round(bpm)}bpm` : "";
  return `${String(trackIdx + 1).padStart(2, "0")}_${name}${bpmPart}.wav`;
}
