import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { catalogueFromManifestText, type SampleAsset } from "../src/data/sampleCatalogue";
import { parseManifest } from "../src/data/sampleManifest";
import { mergeUserLibraries } from "../src/data/userLibraries";
import { readUserLibraries } from "./sampleLibraries";
import { filterInstruments } from "../src/data/instrumentSearch";
import { playableTechniques, STRING_SITUATION_RULES, type StringInstrument, type StringSituation, type StringTechnique } from "../src/data/stringTechniques";
import { ALL_SAMPLED_INSTRUMENTS } from "../src/data/sampledInstruments";
function resolveManifestPath(): string {
  const bundleRoot = path.resolve(import.meta.url.replace(/^file:\/\//, ""), "..", "..");
  const candidates = [
    process.env.GROOVE_MCP_ROOT ? path.resolve(process.env.GROOVE_MCP_ROOT, "public/samples/manifest.json") : "",
    path.resolve(bundleRoot, "public/samples/manifest.json"),
    path.resolve(process.cwd(), "public/samples/manifest.json"),
    path.resolve(process.cwd(), "groove/public/samples/manifest.json"),
    path.resolve("public/samples/manifest.json"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return "public/samples/manifest.json";
}
let cachedManifestPath: string | null = null;
let cachedManifestText: string | null = null;
let cachedManifestJson: { entries?: { id: string }[] } | null = null;
let cachedBaseCatalogue: { root: string; assets: SampleAsset[]; byId: Map<string, SampleAsset>; problems: string[] } | null = null;
interface BuiltCatalogue {
  root: string;
  manifest: { entries?: { id: string }[] };
  all: CatalogueInstrument[];
  libraries: string[];
  categories: Array<{ name: string; count: number; subcategories: Array<{ name: string; count: number }> }>;
  mappedProblems: string[];
}
let cachedBuiltCatalogue: BuiltCatalogue | null = null;
function loadManifest(): { text: string; manifest: { entries?: { id: string }[] } } {
  if (!cachedManifestText) {
    cachedManifestPath = resolveManifestPath();
    cachedManifestText = readFileSync(cachedManifestPath, "utf8");
    cachedManifestJson = JSON.parse(cachedManifestText);
  }
  return { text: cachedManifestText, manifest: cachedManifestJson! };
}
let cachedParsedManifest: { text: string; result: ReturnType<typeof parseManifest> } | null = null;
function parsedManifest(): ReturnType<typeof parseManifest> {
  const { text } = loadManifest();
  if (!cachedParsedManifest || cachedParsedManifest.text !== text) {
    cachedParsedManifest = { text, result: parseManifest(text) };
  }
  return cachedParsedManifest.result;
}
function ensureBaseCatalogue(root: string) {
  if (!cachedBaseCatalogue || cachedBaseCatalogue.root !== root) {
    const { text } = loadManifest();
    const result = catalogueFromManifestText(text, root, [], parsedManifest());
    const byId = new Map<string, SampleAsset>();
    for (let i = 0; i < result.assets.length; i++) byId.set(result.assets[i]!.assetId, result.assets[i]!);
    cachedBaseCatalogue = { root, assets: [...result.assets], byId, problems: [...result.problems] };
  }
  return cachedBaseCatalogue;
}
function getBaseCatalogue(root: string): { assets: SampleAsset[]; problems: string[] } {
  const c = ensureBaseCatalogue(root);
  return { assets: [...c.assets], problems: [...c.problems] };
}
export function catalogueAssetById(assetId: string): SampleAsset | undefined {
  const root = process.env.GROOVE_SAMPLE_ROOT ?? "";
  const stored = readUserLibraries();
  if (stored.libraries.length === 0) {
    return ensureBaseCatalogue(root).byId.get(assetId);
  }
  const { text } = loadManifest();
  const { assets } = catalogueFromManifestText(text, root, stored.libraries);
  return assets.find((asset) => asset.assetId === assetId);
}
export function nearestCatalogueAssetIds(assetId: string, limit = 3): string[] {
  const tokens = assetId .trim() .toLowerCase() .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3);
  if (tokens.length === 0) return [];
  return listCatalogueInstruments({ limit: 5000 })
    .instruments.map((instrument) => ({
      id: instrument.assetId,
      score: tokens.filter((token) => instrument.assetId.toLowerCase().includes(token)).length,
    }))
    .filter((candidate) => candidate.score > 0)
    .sort((a, b) => b.score - a.score || a.id.length - b.id.length || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((candidate) => candidate.id);
}
function situationsFor(technique: StringTechnique): StringSituation[] {
  return STRING_SITUATION_RULES.filter((rule) => rule.preferred.includes(technique)).map((rule) => rule.situation);
}
function servesSituation(
  program: { lowestNote: number; highestNote: number; technique: StringTechnique },
  situation: StringSituation
): boolean {
  const rule = STRING_SITUATION_RULES.find((candidate) => candidate.situation === situation);
  if (!rule || !rule.preferred.includes(program.technique)) return false;
  if (!rule.range) return true;
  const [low, high] = rule.range;
  return program.lowestNote >= low && program.highestNote <= high;
}
const TECHNIQUE_BY_ASSET = new Map(playableTechniques().map((program) => [program.assetId, program]));
export interface CatalogueInstrument {
  assetId: string;
  name: string;
  seconds: number;
  library: string;
  category?: string;
  subcategory?: string;
  program?: string;
  stringInstrument?: StringInstrument;
  technique?: StringTechnique;
  situations?: StringSituation[];
  maxHeldSeconds?: number;
  dynamicLayers?: number;
}
export interface InstrumentList {
  instruments: CatalogueInstrument[];
  libraries: string[];
  categories: Array<{ name: string; count: number; subcategories: Array<{ name: string; count: number }> }>;
  problems: string[];
  mappedInstruments: Array<{ instrument: string; assetId: string; because: string }>;
  root: string;
}
function getBuiltCatalogue(root: string): {
  all: CatalogueInstrument[];
  libraries: string[];
  categories: Array<{ name: string; count: number; subcategories: Array<{ name: string; count: number }> }>;
  mappedProblems: string[];
} {
  const { manifest } = loadManifest();
  if (
    cachedBuiltCatalogue &&
    cachedBuiltCatalogue.root === root &&
    cachedBuiltCatalogue.manifest === manifest
  ) {
    return cachedBuiltCatalogue;
  }
  const { assets } = getBaseCatalogue(root);
  const libraries = (manifest.entries ?? []).map((entry) => entry.id);
  const all: CatalogueInstrument[] = assets
    // Only what can actually be played: an asset without an SFZ is a sample rather than an instrument, and pointing a sampler track at one would be the silent-sampler mistake.
    .filter((asset) => asset.sfz !== undefined)
    .map((asset) => {
      const separator = asset.assetId.indexOf(":");
      const technique = TECHNIQUE_BY_ASSET.get(asset.assetId);
      return {
        assetId: asset.assetId,
        name: asset.name,
        seconds: asset.seconds,
        library: separator === -1 ? asset.assetId : asset.assetId.slice(0, separator),
        ...(asset.category ? { category: asset.category } : {}),
        ...(asset.subcategory ? { subcategory: asset.subcategory } : {}),
        ...(asset.sfz ? { program: asset.sfz.path } : {}),
        ...(technique
          ? {
              stringInstrument: technique.instrument,
              technique: technique.technique,
              lowestNote: technique.lowestNote,
              highestNote: technique.highestNote,
              situations: situationsFor(technique.technique).filter((situation) =>
                servesSituation({ lowestNote: technique.lowestNote, highestNote: technique.highestNote, technique: technique.technique }, situation)
              ),
              maxHeldSeconds: technique.maxSampleSeconds,
              safeHeldSeconds: technique.safeSeconds,
              legatoSupported: false,
              dynamicLayers: technique.velocityLayers.length,
            }
          : {}),
      };
    })
    .sort((a, b) => a.library.localeCompare(b.library) || a.name.localeCompare(b.name));
  const byCategory = new Map<string, Map<string, number>>();
  for (const instrument of all) {
    const name = instrument.category ?? "Uncategorised";
    if (!byCategory.has(name)) byCategory.set(name, new Map());
    const subs = byCategory.get(name)!;
    const sub = instrument.subcategory ?? "";
    subs.set(sub, (subs.get(sub) ?? 0) + 1);
  }
  const categories = [...byCategory.entries()]
    .map(([name, subs]) => ({
      name,
      count: [...subs.values()].reduce((total, value) => total + value, 0),
      subcategories: [...subs.entries()]
        .filter(([sub]) => sub !== "")
        .map(([sub, count]) => ({ name: sub, count }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const mappedProblems: string[] = [];
  const knownIds = new Set(all.map((instrument) => instrument.assetId));
  for (const choice of ALL_SAMPLED_INSTRUMENTS) {
    if (knownIds.has(choice.assetId)) continue;
    mappedProblems.push(
      `the recorded-instrument table maps "${choice.instrument}" to "${choice.assetId}", which public/samples/manifest.json does not declare — that lane falls back to its built-in preset`
    );
  }
  cachedBuiltCatalogue = { root, manifest, all, libraries, categories, mappedProblems };
  return cachedBuiltCatalogue;
}
export function listCatalogueInstruments({
  library,
  category,
  subcategory,
  situation,
  query,
  limit,
}: { library?: string; category?: string; subcategory?: string; situation?: StringSituation; query?: string; limit?: number; } = {}): InstrumentList {
  const root = process.env.GROOVE_SAMPLE_ROOT ?? "";
  const { problems: baseProblems } = getBaseCatalogue(root);
  const { all, libraries, categories, mappedProblems } = getBuiltCatalogue(root);
  const problems = [...baseProblems, ...mappedProblems];
  const narrowed = filterInstruments(all, query ?? "")
    .filter((instrument) => library === undefined || instrument.library === library)
    .filter((instrument) => category === undefined || instrument.category === category)
    .filter((instrument) => subcategory === undefined || instrument.subcategory === subcategory)
    /**
     * ⭐ **The situation filter, which is the query a composer actually has.**
     *
     * `situation: "plucked-walking"` must find the contrabass pizzicato without the caller knowing that a pluck is
     * spelled `Pizz` in one program and `pizz` in another. The register travels with the rule — "walking" is a low
     * line — so this filters on `servesSituation`, the same function that fills each instrument's own `situations`,
     * rather than on the raw preference list.
     */
    .filter((instrument) => situation === undefined || (instrument.situations ?? []).includes(situation));
  const mappedInstruments = ALL_SAMPLED_INSTRUMENTS.map((choice) => ({ ...choice }));
  return { instruments: limit !== undefined && limit >= 0 ? narrowed.slice(0, limit) : narrowed, libraries, categories, problems, mappedInstruments, root };
}
export interface SampleLibrary {
  id: string;
  name: string;
  licence: string;
  sourceUrl?: string;
  repo?: string;
  pin?: string;
  instruments: number;
  durationSeconds?: number;
  source: "built-in" | "user";
  problems: string[];
}
export function listSampleLibraries(): { libraries: SampleLibrary[]; root: string; note: string } {
  const root = process.env.GROOVE_SAMPLE_ROOT ?? "";
  const { text } = loadManifest();
  const stored = readUserLibraries();
  const parsed = parsedManifest();
  const builtInIds = new Set((parsed.ok && parsed.manifest ? parsed.manifest.entries : []).map((entry) => entry.id));
  const merged =
    parsed.ok && parsed.manifest
      ? mergeUserLibraries(parsed.manifest, stored.libraries)
      : { manifest: { version: 1 as const, entries: [] }, problems: parsed.errors, added: [] as string[] };
  const { assets, problems: catalogueProblems } =
    stored.libraries.length === 0
      ? getBaseCatalogue(root)
      : catalogueFromManifestText(text, root, stored.libraries, parsed);
  const counts = new Map<string, number>();
  for (const asset of assets) {
    if (!asset.sfz) continue;
    const library = asset.assetId.includes(":") ? asset.assetId.slice(0, asset.assetId.indexOf(":")) : asset.assetId;
    counts.set(library, (counts.get(library) ?? 0) + 1);
  }
  const libraries = merged.manifest.entries.map((entry) => {
    const problems: string[] = [];
    if (entry.licence === undefined) problems.push("the manifest declares no licence, so the material must be treated as all rights reserved");
    if (entry.durationSeconds === undefined) {
      problems.push("no measured duration: nothing has been downloaded, so the manifest reports the gap rather than a number");
    }
    if ((counts.get(entry.id) ?? 0) === 0) {
      problems.push("this library contributes no instrument to the catalogue — either it declares none, or the catalogue could not read its SFZ");
    }
    return {
      id: entry.id,
      name: entry.name ?? entry.id,
      licence: entry.licence ?? "unknown",
      source: builtInIds.has(entry.id) ? ("built-in" as const) : ("user" as const),
      ...(entry.sourceUrl === undefined ? {} : { sourceUrl: entry.sourceUrl }),
      ...(entry.repo === undefined ? {} : { repo: entry.repo }),
      ...(entry.pin === undefined ? {} : { pin: entry.pin }),
      instruments: counts.get(entry.id) ?? 0,
      ...(entry.durationSeconds === undefined ? {} : { durationSeconds: entry.durationSeconds }),
      problems,
    };
  });
  const attribution = libraries.filter((library) => /BY/i.test(library.licence)).map((library) => library.id);
  return {
    libraries,
    root,
    ...(stored.problems.length + merged.problems.length + catalogueProblems.length === 0
      ? {}
      : { problems: [...stored.problems, ...merged.problems, ...catalogueProblems] }),
    note:
      attribution.length === 0
        ? "No declared library requires attribution by its licence name."
        : `These libraries require attribution by their licence name: ${attribution.join(", ")}. Point at the \`sourceUrl\` (and the \`repo\`/\`pin\` for a byte-for-byte reference).`,
  };
}
