const MAX_SLUG_LENGTH = 40;
function shortHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
export function songSlug(name: string | undefined | null): string {
  const raw = (name ?? "").trim();
  const ascii = raw .toLowerCase() .replace(/[^a-z0-9]+/g, "-") .replace(/^-+|-+$/g, "") .slice(0, MAX_SLUG_LENGTH);
  if (ascii.length > 0) return ascii;
  if (raw.length === 0) return "master";
  return `song-${shortHash(raw)}`;
}
