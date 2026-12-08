import type { Take, TrackV2 } from "../types/arrangementV2";
export function resolveTakeForBar(track: Pick<TrackV2, "takes" | "selectedTakeId" | "takeRegions">, bar: number): Take | undefined {
  const takes = track.takes ?? [];
  const byId = (id: string | undefined) => takes.find((take) => take.id === id);
  for (const region of track.takeRegions ?? []) {
    if (bar >= region.startBar && bar < region.endBar) {
      const chosen = byId(region.takeId);
      if (chosen) return chosen;
      break;
    }
  }
  return byId(track.selectedTakeId);
}
export function takesInOrder(track: Pick<TrackV2, "takes">): Take[] {
  return [...(track.takes ?? [])].sort((a, b) => a.recordedAt - b.recordedAt);
}
