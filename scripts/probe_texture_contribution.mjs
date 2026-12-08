const value = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=")[1] : fallback;
};
const genre = value("genre", "hard-techno");
const out = value("out", "");
const BUNDLE = path.resolve("dist-mcp/groove-mcp.mjs");
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const ROOT = process.cwd();
if (!fs.existsSync(BUNDLE)) {
  console.error(`❌ ${path.relative(ROOT, BUNDLE)} is missing — run \`npm run mcp:build\` first.`);
  process.exit(1);
}
class Client {
  constructor() {
    this.child = spawn(process.execPath, [BUNDLE], { stdio: ["pipe", "pipe", "pipe"] });
    this.buffer = "";
    this.pending = new Map();
    this.nextId = 1;
    this.stderr = "";
    this.child.stdout.on("data", (chunk) => {
      this.buffer += chunk.toString();
      let index;
      while ((index = this.buffer.indexOf("\n")) !== -1) {
        const line = this.buffer.slice(0, index).trim();
        this.buffer = this.buffer.slice(index + 1);
        if (!line) continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        const resolve = this.pending.get(message.id);
        if (resolve) {
          this.pending.delete(message.id);
          resolve(message);
        }
      }
    });
    this.child.stderr.on("data", (chunk) => {
      this.stderr += chunk.toString();
    });
  }
  request(method, params) {
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${method} timed out after ${CLIENT_TIMEOUT_MS} ms`)), CLIENT_TIMEOUT_MS);
      this.pending.set(id, (message) => {
        clearTimeout(timer);
        if (message.error) reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      });
      this.child.stdin.write(payload);
    });
  }
  notify(method, params) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }
  async close() {
    this.child.kill("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}
const CLIENT_TIMEOUT_MS = Number(process.env.GROOVE_PROBE_TIMEOUT_MS ?? 180000);
const failures = [];
const notes = [];
const check = (label, ok, detail = "") => {
  if (ok) notes.push(`✅ ${label}`);
  else failures.push(`❌ ${label}${detail ? ` — ${detail}` : ""}`);
};
const client = new Client();
const payload = (result) => {
  const text = result?.content?.find((part) => part.type === "text")?.text ?? "{}";
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
};
try {
  await client.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "texture-probe", version: "1" } });
  const asWritten = payload(await client.request("tools/call", { name: "create_song", arguments: { genreId: genre, bars: 4 } }));
  if (!asWritten.songId) throw new Error(`create_song failed: ${JSON.stringify(asWritten).slice(0, 200)}`);
  const withoutTexture = payload(await client.request("tools/call", { name: "create_song", arguments: { genreId: genre, bars: 4 } }));
  const cleared = payload(await client.request("tools/call", { name: "apply_pattern_ops", arguments: { genreId: genre, ops: [{ op: "clear_track", track: "fx" }] } }));
  console.log(`  clear_track     : ${JSON.stringify(cleared?.applied ?? cleared).slice(0, 200)}`);
  if (!cleared?.pattern) {
    throw new Error(`apply_pattern_ops did not return a pattern — the server said: ${JSON.stringify(cleared).slice(0, 300)}`);
  }
  await client.request("tools/call", { name: "set_clip", arguments: { songId: withoutTexture.songId, slot: "A", pattern: cleared.pattern } });
  const timings = [];
  const read = async (songId, label) => {
    const startedAt = Date.now();
    const rendered = payload(await client.request("tools/call", { name: "render_song", arguments: { songId, format: "wav" } }));
    const analysed = payload(await client.request("tools/call", { name: "analyze_audio", arguments: { path: rendered.path } }));
    return {
      label,
      path: rendered.path,
      integratedLufs: analysed.integratedLufs,
      truePeakDb: analysed.truePeakDb,
      seconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
      metricKeys: Object.keys(analysed).slice(0, 24),
      bands: analysed.bandDb ?? null,
      centroidHz: analysed.centroidHz ?? null,
    };
  };
  const withLane = await read(asWritten.songId, "as written");
  const analysisRate = payload(await client.request("tools/call", { name: "create_song", arguments: { genreId: genre, bars: 4 } }));
  const normalized = payload(await client.request("tools/call", { name: "normalize_loudness", arguments: { songId: analysisRate.songId, targetLufs: -14, truePeakCeilingDb: -1, passes: 2 } }));
  const targetAsked = normalized.targetLufs ?? -14;
  const withinTarget = Math.abs((normalized.after?.integratedLufs ?? NaN) - targetAsked) <= 0.3;
  const peakLimited =
    normalized.limitedBy === "truePeak" && (normalized.after?.truePeakDb ?? NaN) <= (normalized.truePeakCeilingDb ?? -1) + 0.1;
  const limiterHeld =
    normalized.limitedBy === "masterLimiter" &&
    Array.isArray(normalized.attempts) &&
    normalized.attempts.length >= 2 &&
    normalized.attempts.every((attempt) => Math.abs(attempt.truePeakDb - normalized.attempts[0].truePeakDb) <= 0.05);
  const loudnessOk = Boolean(normalized.after) && (withinTarget || peakLimited || limiterHeld);
  check(
    `normalize_loudness reaches ${normalized.targetLufs ?? -14} LUFS or reports the ceiling that stopped it`,
    loudnessOk,
    `${normalized.before?.integratedLufs} → ${normalized.after?.integratedLufs} LUFS (trim ${normalized.appliedTrimDb} dB, ${normalized.limitedBy}, peaks ${normalized.after?.truePeakDb})`
  );
  console.log(
    `  ${loudnessOk ? "✅" : "❌"} normalize_loudness : ${normalized.before?.integratedLufs} → ${normalized.after?.integratedLufs} LUFS ` +
      `(target ${normalized.targetLufs ?? -14}, trim ${normalized.appliedTrimDb} dB, ${normalized.limitedBy}, ${normalized.passes} pass(es), peaks ${normalized.after?.truePeakDb})`
  );
  if (!loudnessOk) process.exitCode = 1;
  const preview = payload(await client.request("tools/call", { name: "render_arrangement_preview", arguments: { songId: analysisRate.songId, index: 0, bars: 4 } }));
  const previewOk = typeof preview.seconds === "number" && preview.seconds <= 3 && preview.preview === true;
  console.log(
    `  ${previewOk ? "✅" : "❌"} render_arrangement_preview : ${preview.seconds}s at ${preview.sampleRate} Hz, ${preview.channels} channel(s) ` +
      `(${preview.durationSec?.toFixed?.(2) ?? preview.durationSec}s of audio)`
  );
  if (!previewOk) process.exitCode = 1;
  const coarse = await (async () => {
    const startedAt = Date.now();
    const rendered = payload(await client.request("tools/call", { name: "render_song", arguments: { songId: analysisRate.songId, format: "wav", sampleRate: 8000 , channels: 1 } }));
    const analysed = payload(await client.request("tools/call", { name: "analyze_audio", arguments: { path: rendered.path } }));
    return {
      label: "8 kHz analysis render",
      seconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
      sampleRate: rendered.sampleRate ?? 8000,
      channels: rendered.channels ?? null,
      replyKeys: Object.keys(rendered).slice(0, 24),
      failureText: typeof rendered.raw === "string" ? rendered.raw.slice(0, 200) : null,
      integratedLufs: analysed.integratedLufs,
      metricKeys: Object.keys(analysed).slice(0, 6),
      bands: analysed.bandDb ?? null,
      centroidHz: analysed.centroidHz ?? null,
    };
  })();
  const withoutLane = await read(withoutTexture.songId, "fx lane cleared");
  const loud = structuredClone(cleared.pattern);
  const fxLane = (loud.tracks ?? []).find((track) => /(^|[^a-z])(fx|riser|texture|sweep|noise)([^a-z]|$)/.test(`${track.track_id ?? ""} ${track.name ?? ""}`.toLowerCase()));
  let rewrite = null;
  if (fxLane) {
    fxLane.steps = (fxLane.steps ?? []).map(() => 1);
    fxLane.velocity = (fxLane.steps ?? []).map(() => 120);
    if (Array.isArray(fxLane.pitch)) fxLane.pitch = fxLane.pitch.map(() => 60);
    const loudSong = payload(await client.request("tools/call", { name: "create_song", arguments: { genreId: genre, bars: 4 } }));
    await client.request("tools/call", { name: "set_clip", arguments: { songId: loudSong.songId, slot: "A", pattern: loud } });
    rewrite = await read(loudSong.songId, "fx lane saturated");
  }
  if (Array.isArray(withLane.bands) && Array.isArray(withoutLane.bands)) {
    const deltas = withLane.bands.map((value, index) => Number((value - (withoutLane.bands[index] ?? value)).toFixed(2)));
    console.log(`  band deltas     : [${deltas.join(", ")}] dB (as written minus cleared)`);
  } else {
    console.log("  band deltas     : no band array in the analyser's reply (see the keys above)");
  }
  console.log(`  analyze keys    : ${(withLane.metricKeys ?? []).join(", ")}`);
  if (Number.isFinite(withLane.centroidHz) && Number.isFinite(withoutLane.centroidHz)) {
    console.log(
      `  centroid        : ${withLane.centroidHz} Hz as written · ${withoutLane.centroidHz} Hz cleared — where the lane sits`
    );
  }
  if (Array.isArray(withLane.bands) && Array.isArray(withoutLane.bands)) {
    const deltas = withLane.bands.map((value, index) => Number((value - (withoutLane.bands[index] ?? value)).toFixed(2)));
    console.log(`  band deltas     : [${deltas.join(", ")}] dB (as written minus cleared)`);
  } else {
    console.log("  band deltas     : no band array in the analyser reply (see the keys above)");
  }
  const deltaLufs =
    Number.isFinite(withLane.integratedLufs) && Number.isFinite(withoutLane.integratedLufs)
      ? Number((withLane.integratedLufs - withoutLane.integratedLufs).toFixed(2))
      : null;
  console.log(`\ntexture lane contribution (${genre}):`);
  console.log(`  analyze keys    : ${(withLane.metricKeys ?? []).join(", ")}`);
  console.log(`  as written      : ${withLane.integratedLufs} LUFS · true peak ${withLane.truePeakDb} dBFS`);
  console.log(`  fx lane cleared : ${withoutLane.integratedLufs} LUFS · true peak ${withoutLane.truePeakDb} dBFS`);
  console.log(`  difference      : ${deltaLufs === null ? "n/a" : `${deltaLufs} LU`} — a mix that moves means the lane is audible`);
  if (rewrite) {
    const deltaLoud = Number((withLane.integratedLufs - rewrite.integratedLufs).toFixed(2));
    console.log(`  fx saturated    : ${rewrite.integratedLufs} LUFS — ${deltaLoud} LU against "as written"`);
    console.log(
      deltaLoud === 0
        ? "  → a saturated lane still moves nothing: the voice/preset is what is silent, not the notes"
        : "  → a saturated lane moves the mix: the genres' fx note data is what is quiet"
    );
  for (const reading of [withLane, withoutLane, rewrite, coarse].filter(Boolean)) {
    timings.push(`${reading.label} ${reading.seconds}s`);
  }
  console.log(`  render timings  : ${timings.join(" · ")}`);
  console.log(`  render reply    : ${(coarse.replyKeys ?? []).join(", ")}`);
  if (coarse.failureText) console.log(`  render failure  : ${coarse.failureText}`);
  console.log(
    `  analysis pass   : ${coarse.sampleRate} Hz, ${coarse.channels ?? "?"} channel(s), at ${coarse.seconds}s` +
      (withLane.seconds ? ` (44.1 kHz took ${withLane.seconds}s)` : "")
  );
  if (out && fs.existsSync(out)) {
    const report = JSON.parse(fs.readFileSync(out, "utf8"));
    report.rewrite = rewrite;
    report.deltaLoudLufs = deltaLoud;
    fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  }
  }
  if (out) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify({ genre, withLane, withoutLane, deltaLufs }, null, 2)}\n`);
    console.log(`  report          : ${out}`);
  }
  for (const line of notes) console.log(`  ${line}`);
  for (const line of failures) console.error(`  ${line}`);
  if (failures.length) process.exitCode = 1;
} finally {
  client.close?.();
}
