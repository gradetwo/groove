export type TrackColourRole = "kick" | "snare" | "hat" | "perc" | "bass" | "chord" | "lead" | "fx";
const TRACK_COLOUR_ROLES: readonly TrackColourRole[] = ["kick", "snare", "hat", "perc", "bass", "chord", "lead", "fx"];
export function trackColour(role: TrackColourRole, kind: "fill" | "ink" = "fill"): string {
  return kind === "ink" ? `var(--d-track-${role}-ink)` : `var(--d-track-${role})`;
}
