#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalogueFromManifestText } from "../src/data/sampleCatalogue";
import { expandRemoteIncludes } from "../src/audio/sfz/remoteIncludes";
import { resolveInstrumentNote } from "../src/audio/sfz/instrument";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const arg = (name: string, fallback?: string): string | undefined => {
  const hit = process.argv.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : fallback;
};
const argAll = (name: string): string[] => process.argv.filter((a) => a.startsWith(`${name}=`)).map((a) => a.slice(name.length + 1));
const wantAssets = argAll("--asset");
const query = (arg("--query") ?? "").toLowerCase();
const notes = (arg("--notes", "40,48,60,72") ?? "").split(",").map(Number).filter((n) => Number.isFinite(n));
const text = readFileSync(path.join(ROOT, "public", "samples", "manifest.json"), "utf8");
const { assets, problems } = catalogueFromManifestText(text, process.env.GROOVE_SAMPLE_ROOT ?? "");
if (problems.length) console.log(`catalogue problems: ${problems.join(" | ")}`);
const byId = new Map(assets.map((asset) => [asset.assetId, asset]));
const wanted = wantAssets.length
  ? wantAssets.map((id) => byId.get(id)).filter((asset): asset is NonNullable<typeof asset> => asset !== undefined)
  : assets.filter(
      (asset) =>
        asset.sfz !== undefined &&
        (query === "" || asset.assetId.toLowerCase().includes(query) || (asset.sfz.path ?? "").toLowerCase().includes(query))
    );
console.log(`${wanted.length} instrument(s) to probe, notes ${notes.join(",")}`);
const fetchText = async (url: string): Promise<string> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
  return response.text();
};
for (const asset of wanted) {
  const url = asset.sfz!.url;
  let expanded;
  try {
    const programme = new URL(url);
    const programPath = programme.pathname.split("/").filter(Boolean).pop() ?? "program.sfz";
    const libraryBase = new URL(".", programme).toString();
    const raw = await fetchText(url);
    expanded = await expandRemoteIncludes(raw, { fetchText, programUrl: programPath, baseUrl: libraryBase });
  } catch (error) {
    console.log(`skip ${asset.assetId}: ${(error as Error).message}`);
    continue;
  }
  const rows: string[] = [];
  for (const note of notes) {
    const resolution = resolveInstrumentNote(asset, expanded.text, note);
    if (!resolution.ok) {
      rows.push(`  note ${note}: no playback — ${resolution.reason}`);
      continue;
    }
    const info = resolution.note;
    rows.push(
      `  note ${note}: switchState=${info.switchState ?? "-"} switchLabel=${JSON.stringify(info.switchLabel ?? null)} sample=${info.samplePath}`
    );
  }
  const anySwitch = rows.some((row) => !row.includes("switchState=- "));
  console.log(`${anySwitch ? "SWITCH" : "no-switch"} ${asset.assetId} (regions=${expanded.text.length ? "expanded" : "?"}, missing=${expanded.missing.length})`);
  console.log(rows.join("\n"));
}
