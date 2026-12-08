#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
const ROOT = process.cwd();
const BASELINE_PATH = path.join(ROOT, "scripts/redlines.baseline.json");
const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8"));
const failures = [];
const notes = [];
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
function check(label, ok, detail = "") {
  if (ok) {
    notes.push(`\u2705 ${label}`);
  } else {
    failures.push(`\u274c ${label}${detail ? ` \u2014 ${detail}` : ""}`);
  }
}
const pkg = JSON.parse(read("package.json"));
check(
  "R1 version: package.json is the only hand-edited version",
  JSON.parse(read("public/version.json")).version === pkg.version &&
    /const CACHE_VERSION = "groove-v[\d.]+";/.test(read("public/sw.js")) &&
    read("public/sw.js").includes(`groove-v${pkg.version}`) &&
    read("src/version.ts").includes(`APP_VERSION = "${pkg.version}"`),
  `package.json=${pkg.version}`
);
const SEMVER_LITERAL = /["'`]\d+\.\d+\.\d+["'`]/;
const walkSrc = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walkSrc(p) : [p];
  });
const semverOffenders = walkSrc(path.join(ROOT, "src"))
  .filter((f) => /\.tsx?$/.test(f))
  .filter((f) => !f.endsWith(path.join("src", "version.ts")))
  .filter((f) => !f.includes(`${path.sep}test${path.sep}`))
  .flatMap((f) => {
    const rel = path.relative(ROOT, f);
    return fs .readFileSync(f, "utf8") .split("\n")
      .map((line, i) => ({ line, n: i + 1 }))
      .filter(({ line }) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
      .filter(({ line }) => SEMVER_LITERAL.test(line))
      .map(({ n }) => `${rel}:${n}`);
  });
check("R1b no hand-written version literal outside src/version.ts", semverOffenders.length === 0, semverOffenders.join(", "));
const indexIds = [...read("src/data/index/genresIndex.ts").matchAll(/"id":\s*"([^"]+)"/g)].map((m) => m[1]);
const dataIds = fs .readdirSync(path.join(ROOT, "src/data/genres"))
  .filter((f) => f.endsWith(".ts") && f !== "index.ts")
  .flatMap((f) => [...read(`src/data/genres/${f}`).matchAll(/"id":\s*"([^"]+)"/g)].map((m) => m[1]));
check("R2a genre count matches baseline", dataIds.length === baseline.genreCount, `expected ${baseline.genreCount}, found ${dataIds.length}`);
check("R2b genre ids are unique", new Set(dataIds).size === dataIds.length);
check(
  "R2c genre index has no drift vs genre data",
  indexIds.length === dataIds.length && indexIds.every((id) => dataIds.includes(id)),
  `${indexIds.length} indexed vs ${dataIds.length} defined`
);
const relations = read("src/data/relations.ts");
const sources = [...relations.matchAll(/"source":\s*"([^"]+)"/g)].map((m) => m[1]);
const targets = [...relations.matchAll(/"target":\s*"([^"]+)"/g)].map((m) => m[1]);
const known = new Set(dataIds);
const dangling = [...sources, ...targets].filter((id) => !known.has(id));
const selfLoops = sources.filter((s, i) => s === targets[i]);
check("R3a no dangling relation endpoints", dangling.length === 0, `${dangling.length} dangling`);
check("R3b no self-loop relations", selfLoops.length === 0, `${selfLoops.length} self-loops`);
check(
  "R3c every genre appears as a relation source",
  new Set(sources).size >= baseline.relationSourceCoverage,
  `${new Set(sources).size} sources`
);
const tracked = execSync("git ls-files", { cwd: ROOT, encoding: "utf8" }).split("\n");
check("R4a no tracked .pyc / binary caches", !tracked.some((f) => /\.pyc$/.test(f)));
check(
  "R4b no tracked credential files",
  !tracked.some(
    (f) =>
      !f.endsWith(".example") &&
      (/(^|\/)\.env(\.|$)/.test(f) || /\.dev\.vars$/.test(f))
  )
);
const headers = read("public/_headers");
check("R5a hashed assets stay immutable", /\/assets\/\*[\s\S]{0,120}immutable/.test(headers));
check("R5b service worker stays uncached", /\/sw\.js[\s\S]{0,120}no-store/.test(headers));
const swInstallBlock = read("public/sw.js").split('self.addEventListener("message"')[0];
check("R5c sw.js install does not self-skipWaiting (update prompt must stay user-driven)", !/self\.skipWaiting\(\)/.test(swInstallBlock));
const distAssets = path.join(ROOT, "dist/assets");
if (fs.existsSync(distAssets)) {
  const files = fs.readdirSync(distAssets);
  const entryHtml = read("dist/index.html");
  const entryChunk = entryHtml.match(/src="\/assets\/(index-[^"]+\.js)"/)?.[1];
  const studioChunk = files.find((f) => f.startsWith("StudioView-") && f.endsWith(".js"));
  const staticallyImportsGenres = (file) => {
    if (!file) return false;
    const source = fs.readFileSync(path.join(distAssets, file), "utf8");
    return /from"\.\/genre-/.test(source) || /from '\.\/genre-/.test(source);
  };
  check(
    "R8a default route does not statically import genre chunks",
    !staticallyImportsGenres(entryChunk) && !staticallyImportsGenres(studioChunk),
    "genre-* reachable from the entry/StudioView chunk"
  );
  check(
    "R8b genre chunks still exist for on-demand loading",
    files.some((f) => f.startsWith("genre-") && f.endsWith(".js"))
  );
} else {
  notes.push("\u23ed  R8 skipped (no dist/ \u2014 run npm run build)");
}
const versionJsonSize = fs.statSync(path.join(ROOT, "public/version.json")).size;
check(
  "R7a update check payload stays under 8KB",
  versionJsonSize <= 8 * 1024,
  `${(versionJsonSize / 1024).toFixed(1)}KB`
);
const changelogPath = path.join(ROOT, "public/changelog.json");
check("R7b changelog archive exists separately", fs.existsSync(changelogPath));
if (fs.existsSync(changelogPath)) {
  const archive = JSON.parse(fs.readFileSync(changelogPath, "utf8"));
  const count = Array.isArray(archive.changelog) ? archive.changelog.length : 0;
  check("R7c1 release history keeps the whole archive", count >= Math.min(baseline.changelogEntries, 10));
  check(
    "R7c2 release history never exceeds the cap",
    count <= 10,
    `${count} entries (cap 10)`
  );
}
const scripts = JSON.parse(read("package.json")).scripts;
check("R6a lint:data stays wired", typeof scripts["lint:data"] === "string");
check(
  "R6b verify keeps every hard gate",
  ["typecheck", "lint", "lint:data", "test", "build", "check:budget", "test:e2e"].every((s) => scripts.verify.includes(`npm run ${s}`))
);
const matrixSource = read("scripts/test_matrix.js");
const matrixCode = matrixSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
const declaredDesktopTargets = [...matrixCode.matchAll(/browserType: "(chromium|firefox|webkit)"/g)].length;
check(
  "R6c the E2E matrix still declares all three desktop browsers",
  declaredDesktopTargets === 3,
  `${declaredDesktopTargets} target(s)`
);
check("R6c no phone or tablet target is left in the matrix", !/\bis(?:Mobile|Tablet):\s*true/.test(matrixCode));
check(
  "R6c the full matrix is still one command away",
  scripts["test:e2e:all"] === "E2E_PROFILE=all node scripts/test_matrix.js" &&
    scripts["test:e2e"] === "E2E_PROFILE=pc node scripts/test_matrix.js"
);
check("R6c the profile selector validates its input", matrixSource.includes("is not a profile") && matrixSource.includes("PROFILE_MATCHERS"));
const deploySource = read("scripts/deploy.mjs");
const layerSource = read("scripts/check_layers.mjs");
const allowBlock = layerSource.match(/const ALLOW = new Map\(\[([\s\S]*?)\]\);/);
check(
  "R6f the layer gate tolerates no violations",
  Boolean(allowBlock) && allowBlock[1].replace(/\/\*[\s\S]*?\*\//g, "").trim() === ""
);
check("R6g verify keeps the doc-reference gate", scripts.verify.includes("npm run check:docs:refs") && scripts["check:docs:refs"] === "vite-node scripts/check_doc_refs.mjs");
check("R6e verify keeps the CSS-usage gate", scripts.verify.includes("npm run check:css") && scripts["check:css"] === "vite-node scripts/check_css_usage.mjs");
check(
  "R6d deploy refuses a dist whose version is not package.json's",
  deploySource.includes("Stale build") &&
    deploySource.includes('path.join(ROOT, "dist", "version.json")') &&
    deploySource.includes("process.exit(1)")
);
const rawGenrePatternOffenders = walkSrc(path.join(ROOT, "src"))
  .filter((f) => /\.tsx?$/.test(f))
  .filter((f) => !f.includes(`${path.sep}test${path.sep}`))
  .flatMap((f) => {
    const rel = path.relative(ROOT, f);
    return fs .readFileSync(f, "utf8") .split("\n")
      .map((line, i) => ({ line, n: i + 1 }))
      .filter(({ line }) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
      .filter(({ line }) => /(^|[^\w])setPattern\(/.test(line) && line.includes(".sequencer_pattern"))
      .map(({ n }) => `${rel}:${n}`);
  });
check("R9a no raw genre pattern reaches setPattern (use patternFromGenre)", rawGenrePatternOffenders.length === 0, rawGenrePatternOffenders.join(", "));
const mixBlock = read("src/data/genreMix.ts").split("export const GENRE_MIX")[1].split("\n};")[0];
const mixIds = [...mixBlock.matchAll(/^\s{2}"([a-z0-9-]+)":\s*\{/gm)].map((m) => m[1]);
const missingMixIds = dataIds.filter((id) => !mixIds.includes(id));
const orphanMixIds = mixIds.filter((id) => !dataIds.includes(id));
check(
  "R9b genre mix table covers every genre id, no orphans",
  mixIds.length === dataIds.length && missingMixIds.length === 0 && orphanMixIds.length === 0,
  `${mixIds.length} mix entries vs ${dataIds.length} genres` +
    (missingMixIds.length ? `; missing ${missingMixIds.join(",")}` : "") +
    (orphanMixIds.length ? `; orphan ${orphanMixIds.join(",")}` : "")
);
const fxOverrideIds = [...read("src/data/genreFx.ts") .split("export const GENRE_FX")[1] .split("\n};")[0] .matchAll(/^\s{2}"?([a-zA-Z0-9_-]+)"?:\s*\{/gm)].map((m) => m[1]);
const orphanFxIds = fxOverrideIds.filter((id) => !dataIds.includes(id));
check(
  "R10 genre FX table has no orphan genre ids",
  orphanFxIds.length === 0,
  `${fxOverrideIds.length} overrides` +
    (orphanFxIds.length ? `; orphan ${orphanFxIds.join(",")}` : "")
);
const registrySource = fs.readdirSync("mcp")
  .filter((name) => /^registry.*\.ts$/.test(name))
  .sort()
  .map((name) => read(`mcp/${name}`))
  .join("\n");
const declaredTools = [...registrySource.matchAll(/^\s{4}name: "([a-z_]+)",$/gm)].map((match) => match[1]);
const REQUIRED_MCP_TOOLS = [
  "list_genres",
  "get_genre",
  "search_genres",
  "list_categories",
  "get_genre_relations",
  "list_chord_progressions",
  "get_chord_progression",
  "list_masterclasses",
  "compare_genres",
  "get_loudness_report",
  "analyze_audio",
  // ⭐ `get_pattern`, `apply_pattern_ops`, `apply_chord_progression`, `get_transposition_report`, `pattern_statistics`, `share_url` and
  //    `validate_pattern` are gone: each read or wrote a v1 pattern, and the arrangement replaced it. They were **deleted, not renamed**, so
  //    requiring them here would make the red line unsatisfiable -- the same reason `render_audio` and `render_preview_clip` left this list.
];
const missingTools = REQUIRED_MCP_TOOLS.filter((name) => !declaredTools.includes(name));
check(
  "R11a every declared MCP tool is still registered",
  missingTools.length === 0,
  missingTools.length ? `missing ${missingTools.join(", ")}` : `${declaredTools.length} tools`
);
const surfaceSource = read("mcp/server.ts");
check("R11a the MCP server still exposes resources and prompts", surfaceSource.includes("registerResource") && surfaceSource.includes("registerPrompt"));
const srcFiles = walkSrc(path.join(ROOT, "src"))
  .filter((file) => /\.tsx?$/.test(file))
  .filter((file) => !file.includes(`${path.sep}test${path.sep}`));
const appImportsMcp = srcFiles
  .map((file) => ({ file: path.relative(ROOT, file), source: fs.readFileSync(file, "utf8") }))
  .filter(({ source }) => /from "(\.\.\/)+mcp\//.test(source) || /from "@\/mcp\//.test(source))
  .map(({ file }) => file);
check("R11a no app source imports the MCP server", appImportsMcp.length === 0, appImportsMcp.slice(0, 3).join(", "));
check(
  "R11a the MCP gate stays wired (and builds what it checks)",
  typeof scripts["check:mcp"] === "string" &&
    scripts["check:mcp"].includes("build_mcp.mjs") &&
    scripts["check:mcp"].includes("check_mcp.mjs")
);
const roleTablePath = path.join(ROOT, "src", "data", "skinLiteralRoles.json");
check("R12a the shared literal→role table exists", fs.existsSync(roleTablePath));
if (fs.existsSync(roleTablePath)) {
  const roleTable = JSON.parse(fs.readFileSync(roleTablePath, "utf8"));
  const deviations = roleTable.deviations ?? [];
  check(
    "R12a every literal maps to a role in the vocabulary",
    Object.values(roleTable.literals ?? {}).every((role) => (roleTable.roles ?? []).includes(role)),
    `${Object.keys(roleTable.literals ?? {}).length} literals`
  );
  check(
    "R12a no deviations are recorded — the sheets they existed for are cut",
    deviations.length === 0,
    `${deviations.length} documented deviation(s)`
  );
}
check("R12a the drift check stays wired", typeof scripts["check:skin-roles"] === "string");
console.log("===============================================================");
console.log("  \ud83d\udea6 RED-LINE GATE");
console.log("===============================================================");
for (const line of notes) console.log(line);
if (failures.length > 0) {
  console.log("");
  for (const line of failures) console.error(line);
  console.error(`\n\u274c ${failures.length} red-line violation(s). If the baseline really must change, update scripts/redlines.baseline.json in its own commit and say why.`);
  process.exit(1);
}
console.log(`\n\u2705 All ${notes.length} red lines hold.`);
