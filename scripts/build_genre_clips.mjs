import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
const BUNDLE = "dist-mcp/groove-mcp.mjs";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function chromiumPids() {
  const pids = [];
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const cmd = readFileSync(`/proc/${entry}/cmdline`, "utf8").replaceAll("\0", " ");
      if (/chromium_headless|chrome-linux|headless_shell/.test(cmd) && !cmd.includes("probe_browser_death")) pids.push(Number(entry));
    } catch {
      /* gone */
    }
  }
  return pids;
}
const child = spawn(process.execPath, [BUNDLE], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env } });
let id = 0;
const pending = new Map();
let buffer = "";
child.stdout.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (!line.trim()) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    } catch {
      /* not JSON-RPC */
    }
  }
});
const request = (method, params) =>
  new Promise((resolve) => {
    const myId = ++id;
    pending.set(myId, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: myId, method, params }) + "\n");
  });
const callTool = async (name, args) => {
  const reply = await request("tools/call", { name, arguments: args });
  const text = reply?.result?.content?.[0]?.text ?? JSON.stringify(reply?.error ?? reply);
  return { ok: !reply?.error && !reply?.result?.isError, text: String(text) };
};
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : args[at + 1];
};
const OUT = flag("out", "dist-clips");
const BARS_CACHE = `${OUT}/bars.json`;
const barsCache = existsSync(BARS_CACHE) ? JSON.parse(readFileSync(BARS_CACHE, "utf8")) : {};
const MERGE = args.includes("--merge");
const ONLY = flag("only", undefined);
const ALL = args.includes("--all");
const RECIPE_VERSION = "1";
const FORMAT = flag("format", "wav");
const KEEP_WAV = args.includes("--keep-wav");
const BASE = String(flag("base", "")).replace(/\/+$/, "");
const withBase = (url) => (BASE && !/^https?:\/\//.test(url) ? `${BASE}/${url.replace(/^\//, "")}` : url);
const asObject = (value) => {
  if (value && typeof value === "object" && typeof value.text === "string") {
    try {
      return JSON.parse(value.text);
    } catch {
      console.error(`   ⚠ the harness reply was not JSON; its text begins: ${String(value.text).slice(0, 240)}`);
      return value;
    }
  }
  if (value && typeof value === "object") return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return {};
  }
};
const listed = asObject(await callTool("list_genres", { limit: 200 }));
const allGenres = (Array.isArray(listed.genres) ? listed.genres : Array.isArray(listed) ? listed : [])
  .map((entry) => (typeof entry === "string" ? entry : entry?.id))
  .filter((id) => typeof id === "string" && id.length > 0);
const SHARD = flag("shard", undefined);
const [shardIndex, shardCount] = SHARD ? SHARD.split("/").map((value) => Number(value)) : [0, 1];
const genreIds = (ALL ? allGenres : [ONLY].filter(Boolean)).filter((_, index) =>
  shardCount > 1 ? index % shardCount === shardIndex : true
);
const PART = `${OUT}/manifest-${ONLY && !SHARD ? `only-${ONLY}` : shardIndex}.json`;
console.log(`${ALL ? "all" : "only"}: ${genreIds.length} genre(s)`);
if (ONLY && !args.includes("--out") && !SHARD) {
  console.log(`   ⚠ --only without --out writes ${PART}, the same name a full shard uses; pass --out <dir> to keep them apart`);
}
if (MERGE) {
  const parts = readdirSync(OUT).filter((name) => /^manifest-\d+\.json$/.test(name));
  const fromParts = parts.flatMap((name) => JSON.parse(readFileSync(`${OUT}/${name}`, "utf8")).clips ?? []);
  const merged = fromParts.filter((clip) => {
    const present = existsSync(`${OUT}/${clip.url}`);
    if (!present) console.error(`merge: ${clip.genreId} names ${clip.url}, which is not in ${OUT}/ — left out`);
    return present;
  });
  const ENGINE_VERSION = flag("engine-version", undefined);
  if (ENGINE_VERSION) {
    for (const clip of merged) clip.engineVersion = ENGINE_VERSION;
    console.log(`re-stamped ${merged.length} clip(s) as engineVersion=${ENGINE_VERSION}`);
  } else {
    const shipped = JSON.parse(readFileSync("public/version.json", "utf8")).version;
    const stale = merged.filter((clip) => clip.engineVersion !== shipped);
    if (stale.length > 0) {
      const seen = [...new Set(stale.map((clip) => clip.engineVersion))].join(", ");
      console.log(`   ⚠ ${stale.length} clip(s) were rendered by a different engine than ${shipped} (${seen}); re-render them, or re-stamp with --engine-version if the engine did not change`);
    }
  }
  if (merged.length === 0) {
    console.error(`no shard manifests in ${OUT}/; nothing to merge`);
    process.exit(1);
  }
  const health = parts.map((name) => JSON.parse(readFileSync(`${OUT}/${name}`, "utf8")).health).find(Boolean);
  writeFileSync("public/genre-clips.json", JSON.stringify({ bars: 8, ...(health ? { health } : {}), clips: merged.map((clip) => ({ ...clip, url: withBase(clip.url) })) }, null, 2) + "\n");
  console.log(`merged ${merged.length} clip(s) from ${parts.length} shard manifest(s)`);
  process.exit(0);
}
if (genreIds.length === 0) {
  console.error("nothing to do: pass --only <genreId>, --all or --merge");
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });
const version = JSON.parse(readFileSync("public/version.json", "utf8")).version;
const clips = [];
for (const genreId of genreIds) {
  const started = Date.now();
  const created = asObject(await callTool("create_arrangement", { genreId, withGenreNotes: true }));
  const arrangementId = created.arrangementId ?? created.id;
  if (!arrangementId) {
    console.error(`${genreId}: could not create an arrangement: ${JSON.stringify(created).slice(0, 200)}`);
    continue;
  }
  const tracks = Array.isArray(created.tracks) ? created.tracks : [];
  const fallbacks = tracks.filter((track) => {
    const source = track?.sound?.source;
    return source !== undefined && source !== "catalogue-asset" && track?.sound?.assetId === undefined;
  });
  const TARGET_SECONDS = 20;
  const IN_RANGE = (seconds) => seconds >= 15 && seconds <= 30;
  const remembered = Number(barsCache[genreId] ?? 0);
  const firstGuess = remembered > 0 ? remembered : Number(flag("bars", 6));
  if (remembered > 0) console.log(`   using the remembered ${remembered} repeat(s) for ${genreId}`);
  let banner = asObject(await callTool("render_arrangement", { arrangementId, format: FORMAT, bitrateKbps: 192, bars: firstGuess, ...(flag("sample-rate", undefined) ? { sampleRate: Number(flag("sample-rate")) } : {}), ...(flag("channels", undefined) ? { channels: Number(flag("channels")) } : {}) }));
  let passes = Number(banner.passes ?? flag("bars", 6)) || 1;
  const measuredReply = (() => {
    const at = typeof banner.path === "string" ? banner.path : "";
    if (!at || !existsSync(at)) return 0;
    const out = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", at], { encoding: "utf8" });
    return Number(String(out.stdout ?? "").trim()) || 0;
  })();
  const truth = measuredReply > 0 ? measuredReply : Number(banner.durationSec ?? 0);
  if (!IN_RANGE(truth)) {
    const one = truth / passes;
    const wanted = one > 0 ? Math.max(1, Math.round(TARGET_SECONDS / one)) : passes;
    console.log(`   ${truth}s (measured ${measuredReply > 0 ? "from the artifact" : "from the reply"}) is outside 15–30s; asking for ${wanted} repeat(s) instead`);
    banner = asObject(await callTool("render_arrangement", { arrangementId, format: FORMAT, bitrateKbps: 192, bars: wanted, ...(flag("sample-rate", undefined) ? { sampleRate: Number(flag("sample-rate")) } : {}), ...(flag("channels", undefined) ? { channels: Number(flag("channels")) } : {}) }));
    passes = wanted;
  }
  const skipped = Array.isArray(banner.skippedLanes) ? banner.skippedLanes : [];
  console.log(
    `   bars=${String(banner.bars)} passes=${String(banner.passes)} totalSteps=${String(banner.totalSteps)} ` +
      `durationSec=${String(banner.durationSec)} sampleRate=${String(banner.sampleRate)} channels=${String(banner.channels)} ` +
      `lufs=${String(banner.integratedLufs)}`
  );
  for (const lane of skipped) console.log(`   ⚠ skipped: ${JSON.stringify(lane).slice(0, 240)}`);
  console.log(`   reply keys: ${Object.keys(banner).join(", ")}`);
  barsCache[genreId] = passes;
  writeFileSync(BARS_CACHE, JSON.stringify(barsCache, null, 2) + "\n");
  const clipWarnings = [];
  if (skipped.length > 0) {
    clipWarnings.push({ code: "skipped-lanes", detail: `${skipped.length} lane(s) had nothing to resolve and are not in the clip` });
  }
  const recorded = tracks.filter((track) => track?.sound?.source === "catalogue-asset").length;
  if (recorded === 0) {
    clipWarnings.push({ code: "no-recordings", detail: "no lane in this clip sounds through a real recording — the owner's requirement is that a clip carries its genre's own instruments" });
  }
  let seconds = Number(banner.durationSec ?? 0);
  const file = banner.file ?? banner.output ?? banner.path ?? banner.outputPath ?? banner.writtenTo;
  let bytes;
  let copied;
  if (typeof file === "string" && existsSync(file)) {
    const wav = `${OUT}/${genreId}.wav`;
    copyFileSync(file, wav);
    const mp3 = `${OUT}/${genreId}.mp3`;
    const encoded = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-codec:a", "libmp3lame", "-b:a", "192k", mp3], { stdio: ["ignore", "ignore", "pipe"] });
    if (encoded.status === 0 && existsSync(mp3)) {
      bytes = statSync(mp3).size;
      copied = mp3;
      if (!KEEP_WAV) rmSync(wav, { force: true });
    } else {
      bytes = statSync(wav).size;
      copied = wav;
      clipWarnings.push({ code: "ffmpeg-failed", detail: `ffmpeg could not encode the MP3 (${String(encoded.stderr ?? "").slice(0, 120)}); the WAV was kept` });
    }
  }
  if (!(Number(banner.durationSec) > 0)) {
    console.error(`${genreId}: the render reported durationSec=${String(banner.durationSec)} — skipped, nothing written`);
    continue;
  }
  const produced = copied && existsSync(copied) && statSync(copied).size > 0 ? copied : undefined;
  let peakDb;
  if (produced) {
    const probe = spawnSync("ffmpeg", ["-hide_banner", "-i", produced, "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" });
    const found = String(probe.stderr ?? "").match(/max_volume:\s*(-?[\d.]+) dB/);
    peakDb = found ? Number(found[1]) : undefined;
    const probed = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", produced], { encoding: "utf8" });
    const measured = Number(String(probed.stdout ?? "").trim());
    if (measured > 0) {
      seconds = measured;
    } else {
      clipWarnings.push({ code: "duration-unmeasured", detail: "the clip's real length could not be measured, so the render's own number stands" });
    }
    if (!(seconds >= 15 && seconds <= 30)) {
      clipWarnings.push({ code: "length-out-of-range", detail: `${seconds.toFixed(1)}s is outside the owner's 15–30s window` });
    }
    if (peakDb === undefined || !(peakDb > -60)) {
      clipWarnings.push({
        code: "silent-clip",
        detail: `the clip's peak measures ${peakDb === undefined ? "unmeasurable" : `${peakDb} dB`}, so it may carry no sound`,
      });
    }
  }
  if (!produced) {
    console.error(`${genreId}: the render produced no file (durationSec=${String(banner.durationSec)}) — skipped, nothing written`);
    continue;
  }
  clips.push({
    genreId,
    url: withBase(`${genreId}.${produced.endsWith(".wav") ? "wav" : "mp3"}`),
    seconds: Number(banner.durationSec ?? 0) || 0,
    ...(bytes === undefined ? {} : { bytes }),
    ...(typeof banner.integratedLufs === "number" ? { lufs: banner.integratedLufs } : {}),
    bars: passes,
    engineVersion: version,
    recipeVersion: RECIPE_VERSION,
    generatedAt: new Date().toISOString().slice(0, 10),
    recordedLanes: tracks.filter((track) => track?.sound?.source === "catalogue-asset").length,
    builtInLanes: tracks.filter((track) => track?.sound?.source !== "catalogue-asset").length,
    ...(skipped.length === 0 ? {} : { skippedLanes: skipped.length }),
    ...(clipWarnings.length === 0 ? {} : { warnings: clipWarnings }),
  });
  console.log(
    `${genreId}: ${((Date.now() - started) / 1000).toFixed(1)}s, ${bytes ?? "?"} bytes, ` +
      `${clips.at(-1).recordedLanes}/${tracks.length} lanes with a recording` +
      (fallbacks.length ? ` — ⚠ ${fallbacks.length} lane(s) fell back to the built-in preset` : "")
  );
  for (const track of tracks) {
    console.log(`   ${String(track?.id ?? track?.name)}: ${String(track?.sound?.source ?? "?")} ${String(track?.sound?.assetId ?? "")}`);
  }
}
if (clips.length === 0) {
  console.error("no clips were produced; public/genre-clips.json was left as it was");
  process.exit(1);
}
writeFileSync(PART, JSON.stringify({ bars: 8, clips }, null, 2) + "\n");
console.log(`wrote ${PART} with ${clips.length} clip(s); MP3s are in ${OUT}/ (not in git). Merge with --merge`);
process.exit(0);
