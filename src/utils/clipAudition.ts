export type AuditionMode = "drums" | "full";
export function usesClipAudition(mode: AuditionMode): boolean {
  return mode === "full";
}
