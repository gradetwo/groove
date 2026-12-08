#!/usr/bin/env node
import { spawn } from "node:child_process";
import { readFileSync, readdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUNDLE = path.join(ROOT, "dist-mcp", "groove-mcp.mjs");
const arg = (name, fallback) => {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : fallback;
};
const num = (name, fallback) => Number(arg(name, String(fallback)));
const SAMPLERS = num("samplers", 1);
const INSTRUMENTS = num("instruments", 0);
const DRUMKITS = num("drumkits", 0);
const BARS = num("bars", 1);
const NOTES_PER_TRACK = num("notes", 1);
const WATCHDOG_SEC = num("watchdog", Math.round(900_000 / 1000) + 90);
const SAMPLE_RATE = num("sampleRate", 44100);
const CHANNELS = num("channels", 2);
const KILL_AFTER_SEC = num("killAfter", 0);
const KILL_AFTER_CHROMIUM_SEC = num("killAfterChromium", 0);
const RERENDER = arg("rerender", "0") === "1";
const LABEL = arg("label", `s${SAMPLERS}-i${INSTRUMENTS}-d${DRUMKITS}-b${BARS}-n${NOTES_PER_TRACK}`);
const ASSETS = [
  "vsco2ce:ViolinEnsSusVib",
  "vsco2ce:CelloEnsSusVib",
  "vsco2ce:FHornSus",
  "vsco2ce:FluteSusVib",
  "vsco2ce:TrumpetSus",
  "vsco2ce:ViolaEnsSusVib",
  "vsco2ce:BassoonSus",
  "vsco2ce:ClarinetSus",
];
const outDir = mkdtempSync(path.join(tmpdir(), "groove-scale-"));
const child = spawn(process.execPath, [BUNDLE], { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, GROOVE_MCP_OUT: outDir } });
let id = 0;
const pending = new Map();
let buffer = "";
const progressByToken = new Map();
const progressMessages = [];
child.stdout.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (!line.trim()) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.method === "notifications/progress") {
      const token = msg.params?.progressToken;
      progressByToken.set(token, (progressByToken.get(token) ?? 0) + 1);
      const message = msg.params?.message;
      if (message && !progressMessages.includes(message)) progressMessages.push(message);
      continue;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});
const request = (method, params) =>
  new Promise((resolve) => {
    const myId = ++id;
    pending.set(myId, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: myId, method, params }) + "\n");
  });
const callTool = async (name, args, meta) => {
  const reply = await request("tools/call", { name, arguments: args, ...(meta ? { _meta: meta } : {}) });
  const text = reply?.result?.content?.[0]?.text ?? JSON.stringify(reply?.error ?? reply);
  return { ok: !reply?.error && !reply?.result?.isError, text: String(text), timedOut: false };
};
function chromiumPids(rootPid) {
  const ppidOf = (pid) => {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const tail = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      return Number(tail[1]);
    } catch {
      return null;
    }
  };
  const cmdlineOf = (pid) => {
    try {
      return readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ");
    } catch {
      return "";
    }
  };
  const parent = new Map();
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    const ppid = ppidOf(pid);
    if (ppid !== null) parent.set(pid, ppid);
  }
  const isDescendant = (pid) => {
    let cursor = pid;
    for (let hops = 0; hops < 12 && cursor > 1; hops += 1) {
      cursor = parent.get(cursor);
      if (cursor === undefined) return false;
      if (cursor === rootPid) return true;
    }
    return false;
  };
  const pids = [];
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (!isDescendant(pid)) continue;
    if (!/chromium_headless|chrome-linux|headless_shell/.test(cmdlineOf(pid))) continue;
    pids.push(pid);
  }
  return pids;
}
function chromiumRssMb(rootPid) {
  let totalKb = 0;
  const pids = chromiumPids(rootPid);
  for (const pid of pids) {
    try {
      totalKb += Number(/VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0);
    } catch {
      /* gone between the list and the read */
    }
  }
  return { mb: Math.round(totalKb / 1024), count: pids.length };
}
const summary = (text) => {
  const parse = (pattern) => {
    const m = pattern.exec(text);
    return m ? m[1] : undefined;
  };
  let lanes;
  let skippedLanes;
  let problems;
  let gs1PatchProblems;
  try {
    const parsed = JSON.parse(text);
    lanes = Array.isArray(parsed.renderedAudioLanes) ? parsed.renderedAudioLanes.length : undefined;
    skippedLanes = Array.isArray(parsed.skippedLanes) ? parsed.skippedLanes : undefined;
    problems = Array.isArray(parsed.problems) ? parsed.problems : undefined;
    gs1PatchProblems = Array.isArray(parsed.gs1PatchProblems) ? parsed.gs1PatchProblems : undefined;
  } catch {
    /* not JSON: the regexes below still say what they can */
  }
  return {
    durationSec: parse(/"durationSec"\s*:\s*([\d.]+)/),
    totalSteps: parse(/"totalSteps"\s*:\s*(\d+)/),
    lufs: parse(/"integratedLufs"\s*:\s*(-?[\d.]+)/),
    truePeakDb: parse(/"truePeakDb"\s*:\s*(-?[\d.]+)/),
    lanes,
    skippedLanes,
    problems,
    gs1PatchProblems,
    timeoutMessage: /did not answer within/.test(text),
    browserClosed: /Target page, context or browser has been closed/.test(text),
  };
};
let peakRss = { mb: 0, count: 0 };
const rssTimer = setInterval(() => {
  const now = chromiumRssMb(child.pid);
  if (now.mb > peakRss.mb) peakRss = now;
}, 2000);
const log = (...parts) => console.log(`[${LABEL}]`, ...parts);
try {
  await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "scale-probe", version: "1" } });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  const firstKind = SAMPLERS > 0 ? "sampler" : INSTRUMENTS > 0 ? "instrument" : "drumkit";
  const created = await callTool("create_arrangement", { blankKind: firstKind });
  if (!created.ok) throw new Error(`create_arrangement failed: ${created.text}`);
  const arrangementId = /"arrangementId"\s*:\s*"([^"]+)"/.exec(created.text)?.[1];
  if (!arrangementId) throw new Error(`no arrangementId in reply: ${created.text.slice(0, 200)}`);
  const toAdd = [
    ...Array(Math.max(0, SAMPLERS - (firstKind === "sampler" ? 1 : 0))).fill("sampler"),
    ...Array(Math.max(0, INSTRUMENTS - (firstKind === "instrument" ? 1 : 0))).fill("instrument"),
    ...Array(Math.max(0, DRUMKITS - (firstKind === "drumkit" ? 1 : 0))).fill("drumkit"),
  ];
  for (const kind of toAdd) {
    const added = await callTool("add_arrangement_track", { arrangementId, kind });
    if (!added.ok) throw new Error(`add_arrangement_track(${kind}) failed: ${added.text}`);
  }
  const read = await callTool("get_arrangement", { arrangementId });
  if (!read.ok) throw new Error(`get_arrangement failed: ${read.text}`);
  const readBack = JSON.parse(read.text);
  const tracks = readBack.tracks ?? [];
  const samplerTracks = tracks.filter((track) => track.kind === "sampler");
  if (samplerTracks.length !== SAMPLERS) {
    throw new Error(`expected ${SAMPLERS} sampler tracks, model has ${samplerTracks.length}`);
  }
  for (let i = 0; i < samplerTracks.length; i += 1) {
    const set = await callTool("set_arrangement_track_asset", { arrangementId, trackId: samplerTracks[i].id, assetId: ASSETS[i % ASSETS.length] });
    if (!set.ok) throw new Error(`set_arrangement_track_asset failed: ${set.text}`);
  }
  const beatsTotal = BARS * 4;
  for (const track of tracks) {
    if (track.kind === "fx" || track.kind === "folder") continue;
    const notes = [];
    for (let n = 0; n < NOTES_PER_TRACK; n += 1) {
      const startBeats = (n / NOTES_PER_TRACK) * beatsTotal;
      notes.push({ pitch: track.kind === "drumkit" ? [36, 38, 42][n % 3] : 60 + (n % 12), startBeats, lengthBeats: Math.max(0.25, beatsTotal / NOTES_PER_TRACK / 2), velocity: 100 });
    }
    const added = await callTool("add_arrangement_notes", { arrangementId, trackId: track.id, notes });
    if (!added.ok) throw new Error(`add_arrangement_notes failed for ${track.id}: ${added.text}`);
  }
  const lengthSet = await callTool("set_arrangement_bars", { arrangementId, bars: BARS });
  if (!lengthSet.ok) throw new Error(`set_arrangement_bars failed: ${lengthSet.text}`);
  const before = JSON.parse((await callTool("get_arrangement", { arrangementId })).text);
  const noteCount = before.tracks.reduce((sum, track) => sum + (track.notes?.length ?? 0), 0);
  const assetList = samplerTracks.map((track, i) => ASSETS[i % ASSETS.length]).join(",");
  log(`fixture: ${tracks.length} track(s) [${SAMPLERS} sampler / ${INSTRUMENTS} instrument / ${DRUMKITS} drumkit], ${before.bars} bar(s), ${noteCount} note(s), steps=${before.steps}`);
  log(`assets: ${assetList}`);
  const started = Date.now();
  let killedPids = 0;
  let killTimer;
  const killChromium = (why) => {
    const pids = chromiumPids(child.pid);
    for (const pid of pids) {
      try {
        process.kill(pid, "SIGKILL");
        killedPids += 1;
      } catch {
        /* already gone */
      }
    }
    log(`✂ ${why}：杀掉本 server 的 Chromium ${killedPids}/${pids.length} 个进程`);
  };
  if (KILL_AFTER_SEC > 0) killTimer = setTimeout(() => killChromium(`渲染开始后 ${KILL_AFTER_SEC}s`), KILL_AFTER_SEC * 1000);
  if (KILL_AFTER_CHROMIUM_SEC > 0) {
    let seenAt;
    const watcher = setInterval(() => {
      if (seenAt === undefined) {
        if (chromiumPids(child.pid).length > 0) {
          seenAt = Date.now();
          log(`👀 浏览器已出现，${KILL_AFTER_CHROMIUM_SEC}s 后杀掉它`);
        }
        return;
      }
      if (Date.now() - seenAt >= KILL_AFTER_CHROMIUM_SEC * 1000) {
        clearInterval(watcher);
        killChromium(`浏览器出现后 ${KILL_AFTER_CHROMIUM_SEC}s`);
      }
    }, 500);
    killTimer = watcher;
  }
  const rendered = await Promise.race([
    callTool("render_arrangement", { arrangementId, sampleRate: SAMPLE_RATE, channels: CHANNELS }, { progressToken: 9001 }),
    new Promise((resolve) =>
      setTimeout(() => resolve({ ok: false, text: "(no reply)", timedOut: true }), WATCHDOG_SEC * 1000)
    ),
  ]);
  if (killTimer) {
    clearTimeout(killTimer);
    clearInterval(killTimer);
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const progress = progressByToken.get(9001) ?? 0;
  if (rendered.timedOut) {
    console.log("");
    log(`⇒ HANG ✗：${WATCHDOG_SEC} s 内没有任何回复，进度通知 ${progress} 条。`);
    log(`   chromium 峰值 RSS ${peakRss.mb} MB / ${peakRss.count} 进程。`);
    process.exitCode = 3;
  } else {
    const fields = summary(rendered.text);
    console.log("");
    log(`${rendered.ok ? "完成 ✓" : "失败（带原因）"}  墙钟 ${seconds} s，预算 900 s，进度通知 ${progress} 条`);
    log(`  durationSec=${fields.durationSec ?? "?"} totalSteps=${fields.totalSteps ?? "?"} LUFS=${fields.lufs ?? "?"} truePeak=${fields.truePeakDb ?? "?"}`);
    log(`  renderedAudioLanes=${fields.lanes ?? "?"} skippedLanes=${fields.skippedLanes ? fields.skippedLanes.length : "none"} problems=${fields.problems ? fields.problems.length : "none"} gs1PatchProblems=${fields.gs1PatchProblems ? fields.gs1PatchProblems.length : "none"}`);
    if (fields.skippedLanes?.length) log(`  跳过的轨道：${fields.skippedLanes.map((lane) => `${lane.track_id}: ${lane.reason}`).join(" ｜ ")}`);
    if (fields.timeoutMessage) log(`  ⏱ 这是服务器自己的超时句：${rendered.text.slice(0, 240)}`);
    if (fields.browserClosed) log(`  🧟 浏览器已关：${rendered.text.slice(0, 240)}`);
    if (!rendered.ok && !fields.timeoutMessage && !fields.browserClosed) log(`  失败文本：${rendered.text.slice(0, 300)}`);
    log(`  chromium 峰值 RSS ${peakRss.mb} MB / ${peakRss.count} 进程`);
    if (progressMessages.length) log(`  进度：${progressMessages.slice(0, 4).join(" ｜ ")}`);
    log(rendered.ok ? "⇒ 大 arrangement 完成了 ✓" : "⇒ 大 arrangement 没有静默挂起 ✓（返回了可读的失败）");
    if (RERENDER) {
      const rebuildStarted = Date.now();
      const again = await Promise.race([
        callTool("render_arrangement", { arrangementId, sampleRate: SAMPLE_RATE, channels: CHANNELS }, { progressToken: 9002 }),
        new Promise((resolve) => setTimeout(() => resolve({ ok: false, text: "(no reply)", timedOut: true }), WATCHDOG_SEC * 1000)),
      ]);
      const rebuildSeconds = ((Date.now() - rebuildStarted) / 1000).toFixed(1);
      if (again.timedOut) {
        log(`⇒ 重建后的第二次渲染 HANG ✗（${WATCHDOG_SEC} s 无回复）`);
        process.exitCode = 3;
      } else {
        const second = summary(again.text);
        log(`  第二次渲染（浏览器已死过）：${again.ok ? "完成 ✓" : "失败 ✗"} 墙钟 ${rebuildSeconds} s，durationSec=${second.durationSec ?? "?"}`);
        if (!again.ok) log(`  第二次失败文本：${again.text.slice(0, 300)}`);
        log(again.ok ? "⇒ 存活检查重建了浏览器，会话继续 ✓" : "⇒ 死页面之后不会自愈 ✗");
      }
    }
  }
} catch (error) {
  console.error(`[${LABEL}] fixture/render threw: ${error?.message ?? error}`);
  process.exitCode = 2;
} finally {
  clearInterval(rssTimer);
  const before = chromiumRssMb(child.pid);
  child.stdin.end();
  await new Promise((resolve) => setTimeout(resolve, 3000));
  child.kill("SIGKILL");
  await new Promise((resolve) => setTimeout(resolve, 500));
  const after = chromiumRssMb(child.pid);
  console.log(`[${LABEL}] chromium 进程：收尾前 ${before.count} → 收尾后 ${after.count}（收尾前共 ${before.mb} MB）`);
  child.stdout?.destroy();
  child.stderr?.destroy();
  child.stdin?.destroy();
  process.exit(process.exitCode ?? 0);
}
