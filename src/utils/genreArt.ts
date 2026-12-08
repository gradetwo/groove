const CATEGORY_HUES: Record<string, [number, number]> = { Electronic: [168, 196], "Rock/Metal": [318, 344], "Hip Hop": [256, 284], "Jazz/Blues": [204, 232], "Pop/R&B": [286, 312], "Latin/World": [150, 178] };
export const CATEGORY_SWATCH: Record<string, string> = { Electronic: "#5eead4", "Rock/Metal": "#fb7185", "Hip Hop": "#a78bfa", "Jazz/Blues": "#60a5fa", "Pop/R&B": "#f0abfc", "Latin/World": "#34d399" };
export function hashGenreId(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}
export function genreCoverUrl(id: string): string {
  return `/covers/${encodeURIComponent(id)}.jpg`;
}
export function genreCoverCandidates(id: string, skin?: string): string[] {
  const file = `${encodeURIComponent(id)}.jpg`;
  return skin ? [`/covers/${encodeURIComponent(skin)}/${file}`, `/covers/${file}`] : [`/covers/${file}`];
}
export function genreCoverThumbCandidates(id: string, skin?: string): string[] {
  const file = `${encodeURIComponent(id)}.jpg`;
  const thumb = (prefix: string) => `/covers/_thumbs/${prefix}${file}`;
  const full = (prefix: string) => `/covers/${prefix}${file}`;
  return skin
    ? [thumb(`${encodeURIComponent(skin)}/`), thumb(""), full(`${encodeURIComponent(skin)}/`), full("")]
    : [thumb(""), full("")];
}
export function genreArtBackground(genre: { id: string; category: string }): string {
  const hash = hashGenreId(genre.id);
  const [hueA, hueB] = CATEGORY_HUES[genre.category] ?? [172, 196];
  const spread = hueB - hueA;
  const first = hueA + (hash % Math.max(1, Math.abs(spread) + 1)) * Math.sign(spread || 1);
  const second = first + 34;
  const angle = 120 + (hash % 7) * 20;
  const blob = 40 + (hash % 40);
  return [
    `radial-gradient(130% 90% at ${blob}% 8%, hsl(${first} 82% 62%) 0%, transparent 58%)`,
    `radial-gradient(120% 110% at ${100 - blob}% 34%, hsl(${second} 76% 52%) 0%, transparent 62%)`,
    `radial-gradient(150% 120% at 50% 118%, hsl(${(first + second) / 2} 70% 40%) 0%, transparent 66%)`,
    `linear-gradient(${angle}deg, hsl(${first} 60% 14%), hsl(${second} 55% 8%))`,
  ].join(", ");
}
export function preloadGenreCover(
  id: string,
  options: { skin?: string; thumb?: boolean } = {}
): Promise<void> {
  if (typeof Image === "undefined") return Promise.resolve();
  const candidates = options.thumb === false ? genreCoverCandidates(id, options.skin) : genreCoverThumbCandidates(id, options.skin);
  const url = candidates[0] ?? genreCoverUrl(id);
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      if (typeof image.decode === "function") image.decode().then(resolve, resolve);
      else resolve();
    };
    image.onerror = () => resolve();
    image.src = url;
  });
}
export async function preloadGenreCovers(
  ids: readonly string[],
  options: { skin?: string; thumb?: boolean; concurrency?: number } = {}
): Promise<void> {
  const concurrency = Math.max(1, options.concurrency ?? 3);
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, ids.length) }, async () => {
    while (index < ids.length) {
      const id = ids[index];
      index += 1;
      await preloadGenreCover(id, options);
    }
  });
  await Promise.all(workers);
}
