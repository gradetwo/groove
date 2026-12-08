export type GroupBus = "drum" | "music";
const DRUM_ROLES = new Set(["kick", "snare", "hihat", "percussion"]);
const DRUM_NAME_HINTS = ["kick", "snr", "snare", "hat", "shaker", "clap", "perc", "tom", "ride", "crash", "cymbal"];
export function resolveGroupBus(
  role: string | null | undefined,
  name?: string | null
): GroupBus {
  const id = typeof role === "string" ? role.trim().toLowerCase() : "";
  if (DRUM_ROLES.has(id)) return "drum";
  if (id === "bass" || id === "chords" || id === "lead" || id === "fx") return "music";
  if (id === "audio") return "music";
  const lower = typeof name === "string" ? name.toLowerCase() : "";
  if (lower && DRUM_NAME_HINTS.some((hint) => lower.includes(hint))) return "drum";
  return "music";
}
export const GROUP_BUS_ROLES: readonly { role: string; bus: GroupBus }[] = [
  { role: "kick", bus: "drum" },
  { role: "snare", bus: "drum" },
  { role: "hihat", bus: "drum" },
  { role: "percussion", bus: "drum" },
  { role: "bass", bus: "music" },
  { role: "chords", bus: "music" },
  { role: "lead", bus: "music" },
  { role: "fx", bus: "music" },
];
