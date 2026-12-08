import fs from "node:fs";
import os from "node:os";
import path from "node:path";
export const DEFAULT_SCRATCH_ROOT = "/var/tmp";
export const TMPFS_MAGIC = 0x01021994;
export const RAMFS_MAGIC = 0x858458f6;
const RAM_BACKED_MAGIC = new Set([TMPFS_MAGIC, RAMFS_MAGIC]);
const RAM_BACKED_FS = new Set(["tmpfs", "ramfs", "devtmpfs"]);
export function flagValue(argv, name) {
  const withEquals = argv.find((a) => a.startsWith(`--${name}=`));
  if (withEquals !== undefined) return withEquals.slice(name.length + 3);
  const at = argv.indexOf(`--${name}`);
  if (at !== -1 && argv[at + 1] !== undefined && !argv[at + 1].startsWith("--")) return argv[at + 1];
  return undefined;
}
export function scratchRootFrom({ argv = process.argv.slice(2), env = process.env, platform = process.platform } = {}) {
  const flag = flagValue(argv, "scratch");
  if (flag !== undefined && flag !== "") {
    return { root: path.resolve(flag), source: "--scratch", detail: `--scratch ${flag}` };
  }
  if (env.TMPDIR) {
    return { root: path.resolve(env.TMPDIR), source: "TMPDIR", detail: `TMPDIR=${env.TMPDIR}` };
  }
  const fallback = platform === "win32" ? os.tmpdir() : DEFAULT_SCRATCH_ROOT;
  return { root: path.resolve(fallback), source: "default", detail: `the built-in default (${DEFAULT_SCRATCH_ROOT})` };
}
function unescapeMountField(field) {
  return field.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(Number.parseInt(octal, 8)));
}
export function parseMounts(text) {
  const mounts = [];
  for (const line of String(text).split("\n")) {
    if (line.trim() === "") continue;
    const fields = line.split(" ");
    if (fields.length < 3) continue;
    mounts.push({ mountPoint: unescapeMountField(fields[1]), fsType: fields[2] });
  }
  return mounts;
}
export function mountPointFor(target, mounts) {
  const abs = path.resolve(target);
  let best = null;
  for (const mount of mounts) {
    const point = mount.mountPoint;
    const holds = abs === point || abs.startsWith(point === "/" ? "/" : `${point}/`);
    if (holds && (best === null || point.length > best.mountPoint.length)) best = mount;
  }
  return best;
}
export function isRamBackedFsType(fsType) {
  return typeof fsType === "string" && RAM_BACKED_FS.has(fsType);
}
export function fsTypeFromMagic(magic) {
  if (magic === TMPFS_MAGIC) return "tmpfs";
  if (magic === RAMFS_MAGIC) return "ramfs";
  return `magic:0x${(Number(magic) >>> 0).toString(16)}`;
}
function readMountsText() {
  for (const file of ["/proc/self/mounts", "/proc/mounts"]) {
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      // No /proc (macOS, a jail): fall through to statfs.
    }
  }
  return null;
}
export function filesystemFor(target, { mountsText = null } = {}) {
  const abs = path.resolve(target);
  const mounts = mountsText === null ? [] : parseMounts(mountsText);
  const mount = mountPointFor(abs, mounts);
  if (mount) return { mountPoint: mount.mountPoint, fsType: mount.fsType, ramBacked: isRamBackedFsType(mount.fsType) };
  return { mountPoint: abs, fsType: null, ramBacked: false };
}
export function describeScratch(root) {
  const abs = path.resolve(root);
  const facts = filesystemFor(abs, { mountsText: readMountsText() });
  let statfs = null;
  if (typeof fs.statfsSync === "function") {
    try {
      statfs = fs.statfsSync(abs);
    } catch {
      statfs = null;
    }
  }
  if (facts.fsType === null && statfs) facts.fsType = fsTypeFromMagic(statfs.type);
  facts.root = abs;
  facts.ramBacked = isRamBackedFsType(facts.fsType);
  facts.freeBytes = statfs ? Number(statfs.bavail) * Number(statfs.bsize) : null;
  return facts;
}
export function formatBytes(bytes) {
  const GB = 1024 ** 3;
  const MB = 1024 ** 2;
  if (bytes === null || bytes === undefined) return "unknown";
  return bytes >= GB ? `${(bytes / GB).toFixed(2)} GB` : `${(bytes / MB).toFixed(1)} MB`;
}
export function ramBackedWarning(facts) {
  if (!facts.ramBacked) return null;
  const free = facts.freeBytes === null || facts.freeBytes === undefined ? "free space unknown" : `${formatBytes(facts.freeBytes)} free`;
  return [
    `⚠️  SCRATCH IS ON A RAM-BACKED FILESYSTEM (${facts.fsType}) — this run writes GB-scale work there`,
    `    scratch root : ${facts.root}`,
    `    mounted from : ${facts.mountPoint} (${facts.fsType}), ${free}`,
    "    A tmpfs lives in RAM. Filling it does not only fail this run: every process on the",
    "    machine starts failing with ENOSPC, which is how four workflows stopped at once on 2026-10-03.",
    "    Point the scratch root at a disk instead:",
    "      node scripts/upload_samples.mjs <entry> --scratch /var/tmp",
    "      TMPDIR=/var/tmp node scripts/upload_samples.mjs <entry>",
  ].join("\n");
}
export function freeSpaceWarning(facts, plannedBytes) {
  if (facts.freeBytes === null || facts.freeBytes === undefined) return null;
  if (!Number.isFinite(plannedBytes) || plannedBytes <= 0) return null;
  if (facts.freeBytes >= plannedBytes) return null;
  return [
    `⚠️  only ${formatBytes(facts.freeBytes)} free on ${facts.mountPoint} (${facts.fsType ?? "unknown"}) — this run plans ~${formatBytes(plannedBytes)}`,
    "    expect ENOSPC; move the scratch root with --scratch <path> or TMPDIR=<path>",
  ].join("\n");
}
export function makeScratchDir(root, prefix) {
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, prefix));
}
export function removeScratchDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
