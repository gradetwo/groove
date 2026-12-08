import { matchManifestEntry } from "./files.mjs";
const BUILT_IN = /^\*|[*?[\]]/;
export async function mirrorFiles({ plan, baseUrl, fetchImpl = fetch, outDir = null, writeFile = null, expected = new Map() }) {
  const skipped = [];
  const problems = [];
  let fetched = 0;
  for (const file of plan) {
    if (BUILT_IN.test(file.path)) {
      skipped.push({
        path: file.path,
        reason: "`*`-prefixed names are SFZ built-ins, not files — `*silence` means \"play nothing\", so there is nothing to mirror",
      });
      continue;
    }
    const url = `${baseUrl.replace(/\/$/, "")}/${file.path}`;
    let bytes;
    try {
      const response = await fetchImpl(url);
      if (!response.ok) {
        problems.push(`${file.path}: ${response.status} from ${url}`);
        continue;
      }
      bytes = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      problems.push(`${file.path}: ${error && error.message ? error.message : String(error)}`);
      continue;
    }
    fetched += 1;
    if (outDir && writeFile) writeFile(`${outDir}/${file.path}`, bytes);
    const promise = expected.get(file.path);
    if (promise) {
      const check = await matchManifestEntry(bytes, promise);
      if (!check.ok) problems.push(`${file.path}: ${check.problems.join("; ")}`);
    }
  }
  return { ok: problems.length === 0, fetched, skipped, problems };
}
