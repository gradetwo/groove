export interface GenreClip {
  genreId: string;
  url: string;
  seconds: number;
  bytes?: number;
  lufs?: number;
  engineVersion: string;
  recipeVersion: string;
  generatedAt: string;
  recordedLanes: number;
  skippedLanes?: number;
  warnings?: Array<{ code: string; detail: string }>;
  builtInLanes: number;
}
export interface GenreHealthSummary { audited: number; withFindings: number; tally: Record<string, number>; }
export interface GenreClipManifest { bars?: number; health?: GenreHealthSummary; emptyReason?: string; clips: GenreClip[]; }
const REQUIRED: readonly (keyof GenreClip)[] = ["genreId", "url", "seconds", "engineVersion", "recipeVersion", "generatedAt", "recordedLanes", "builtInLanes"];
export function readClipManifest(raw: unknown): GenreClipManifest {
  if (typeof raw !== "object" || raw === null) throw new Error("the clip manifest must be an object");
  const manifest = raw as Record<string, unknown>;
  if (!Array.isArray(manifest.clips)) throw new Error("the clip manifest must carry a `clips` array");
  const clips = manifest.clips.map((entry, index) => {
    if (typeof entry !== "object" || entry === null) throw new Error(`clips[${index}] must be an object`);
    const clip = entry as Record<string, unknown>;
    for (const field of REQUIRED) {
      if (clip[field] === undefined) throw new Error(`clips[${index}] is missing \`${field}\``);
    }
    if (typeof clip.genreId !== "string" || clip.genreId.trim() === "") throw new Error(`clips[${index}].genreId must be a non-empty string`);
    if (typeof clip.url !== "string" || clip.url.trim() === "") throw new Error(`clips[${index}].url must be a non-empty string`);
    if (typeof clip.seconds !== "number" || !(clip.seconds > 0)) throw new Error(`clips[${index}].seconds must be a positive number`);
    if (typeof clip.recordedLanes !== "number" || typeof clip.builtInLanes !== "number") {
      throw new Error(`clips[${index}] must count its recorded and synth lanes`);
    }
    return clip as unknown as GenreClip;
  });
  const manifestOut: GenreClipManifest = { clips };
  if (typeof manifest.bars === "number") manifestOut.bars = manifest.bars;
  const health = (manifest as { health?: GenreHealthSummary }).health;
  if (health && typeof health.audited === "number" && typeof health.withFindings === "number") {
    manifestOut.health = { audited: health.audited, withFindings: health.withFindings, tally: { ...(health.tally ?? {}) } };
  }
  if (typeof manifest.emptyReason === "string") manifestOut.emptyReason = manifest.emptyReason;
  if (clips.length === 0 && !manifestOut.emptyReason) {
    throw new Error("an empty clip manifest must say why it is empty (`emptyReason`), so 'the phone has no audio' is a decision rather than an accident");
  }
  return manifestOut;
}
export interface StaleClip { genreId: string; reason: string; }
export function staleClips(manifest: GenreClipManifest, engineVersion: string, recipeVersion: string): StaleClip[] {
  return manifest.clips
    .map((clip) => {
      if (clip.engineVersion !== engineVersion) {
        return { genreId: clip.genreId, reason: `cut by engine ${clip.engineVersion}, this build is ${engineVersion}` };
      }
      if (clip.recipeVersion !== recipeVersion) {
        return { genreId: clip.genreId, reason: `cut by recipe ${clip.recipeVersion}, this recipe is ${recipeVersion}` };
      }
      return undefined;
    })
    .filter((entry): entry is StaleClip => entry !== undefined);
}
export function clipForGenre(manifest: GenreClipManifest, genreId: string): GenreClip | undefined {
  return manifest.clips.find((clip) => clip.genreId === genreId);
}
