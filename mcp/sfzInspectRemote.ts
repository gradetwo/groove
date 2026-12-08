import { expandRemoteIncludes } from "../src/audio/sfz/remoteIncludes";
import { parseSfz } from "../src/audio/sfz/parse";
import { summariseSfzParameters, type SfzParameterRow } from "./sfzInspect";
export interface InspectSfzResult { assetId: string; servedFrom: string; regions: number; rows: SfzParameterRow[]; missing: string[]; }
export interface InspectSfzDeps { fetchText: (url: string) => Promise<string>; }
export async function inspectSfzAt(
  asset: { assetId: string; sfz?: { url?: string; fallbackUrl?: string } },
  deps: InspectSfzDeps
): Promise<InspectSfzResult> {
  const primary = asset.sfz?.url;
  const mirror = asset.sfz?.fallbackUrl;
  if (!primary) throw new Error(`instrument "${asset.assetId}" has no SFZ address, so there is nothing to read`);
  let text: string;
  let servedFrom = primary;
  try {
    text = await deps.fetchText(primary);
  } catch (primaryError) {
    if (!mirror) throw primaryError;
    text = await deps.fetchText(mirror);
    servedFrom = mirror;
  }
  const programme = new URL(servedFrom);
  const programPath = programme.pathname.split("/").filter(Boolean).pop() ?? "program.sfz";
  const libraryBase = new URL(".", programme).toString();
  const expanded = await expandRemoteIncludes(text, { fetchText: deps.fetchText, programUrl: programPath, baseUrl: libraryBase });
  const regions = parseSfz(expanded.text);
  return { assetId: asset.assetId, servedFrom, regions: regions.length, rows: summariseSfzParameters(regions), missing: expanded.missing };
}
