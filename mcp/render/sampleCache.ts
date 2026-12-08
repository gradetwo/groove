import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { sampleCacheKey, programCacheKey } from "../../src/audio/sampleCacheKey";
import type { SampleAsset } from "../../src/data/sampleCatalogue";
import type { DecodedSample } from "../../src/audio/sampleLoader";
export const DEFAULT_SAMPLE_CACHE_BYTES = 512 * 1024 * 1024;
const DISABLED = new Set(["off", "0", "false", "no"]);
function userCacheRoot(): string {
  const home = os.homedir();
  if (process.platform === "win32") return process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
  if (process.platform === "darwin") return path.join(home, "Library", "Caches");
  return process.env.XDG_CACHE_HOME ?? path.join(home, ".cache");
}
export function resolveSampleCacheDirectory(): string | null {
  const configured = process.env.GROOVE_SAMPLE_CACHE?.trim();
  if (configured && DISABLED.has(configured.toLowerCase())) return null;
  if (configured) return path.resolve(configured);
  return path.join(userCacheRoot(), "groove-samples");
}
export function resolveSampleCacheBytes(): number | null {
  if (resolveSampleCacheDirectory() === null) return null;
  const raw = process.env.GROOVE_SAMPLE_CACHE_BYTES?.trim();
  if (!raw) return DEFAULT_SAMPLE_CACHE_BYTES;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : DEFAULT_SAMPLE_CACHE_BYTES;
}
export interface SampleCacheStats {
  directory: string | null;
  limitBytes: number | null;
  diskHits: number;
  writes: number;
  failures: number;
  bytesWritten: number;
  evictions: number;
  evictedBytes: number;
  networkRequests: number;
  networkMs: number;
  decodeMs: number;
  decoded: number;
}
export interface SampleCacheUsage { entries: number; bytes: number; }
export interface ByteCacheOptions { directory?: string | null; limitBytes?: number | null; }
export class SampleByteCache {
  readonly directory: string | null;
  readonly limitBytes: number | null;
  readonly stats: SampleCacheStats;
  private ready = false;
  private static readonly SWEEP_MIN_INTERVAL_MS = 2_000;
  private lastSweepMs = -Infinity;
  private unsweptBytes = 0;
  private sweptTotalBytes = 0;
  constructor(options: ByteCacheOptions = {}) {
    this.directory = options.directory === undefined ? resolveSampleCacheDirectory() : options.directory;
    this.limitBytes = options.limitBytes === undefined ? resolveSampleCacheBytes() : options.limitBytes;
    this.stats = {
      directory: this.directory,
      limitBytes: this.limitBytes,
      diskHits: 0,
      writes: 0,
      failures: 0,
      bytesWritten: 0,
      evictions: 0,
      evictedBytes: 0,
      networkRequests: 0,
      networkMs: 0,
      decodeMs: 0,
      decoded: 0,
    };
  }
  read(asset: SampleAsset): ArrayBuffer | null {
    return this.readKeyed(sampleCacheKey(asset));
  }
  readProgram(url: string): ArrayBuffer | null {
    return this.readKeyed(programCacheKey(url));
  }
  write(asset: SampleAsset, bytes: ArrayBuffer): void {
    this.writeKeyed(sampleCacheKey(asset), bytes);
  }
  writeProgram(url: string, bytes: ArrayBuffer): void {
    this.writeKeyed(programCacheKey(url), bytes);
  }
  readKeyed(key: string): ArrayBuffer | null {
    const file = this.fileForKey(key);
    if (file === null) return null;
    let bytes: Buffer;
    try {
      bytes = readFileSync(file);
    } catch {
      return null;
    }
    try {
      const now = new Date();
      utimesSync(file, now, now);
    } catch {
      /* the hit counts anyway */
    }
    return new Uint8Array(bytes).buffer;
  }
  writeKeyed(key: string, bytes: ArrayBuffer): void {
    const file = this.fileForKey(key);
    if (file === null || bytes.byteLength === 0) return;
    if (!this.ensureDirectory()) return;
    const buffer = Buffer.from(bytes);
    const temporary = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, buffer);
      renameSync(temporary, file);
      this.sweepAfterWrite(bytes.byteLength);
    } catch {
      try {
        unlinkSync(temporary);
      } catch {
        /* nothing left to remove */
      }
    }
  }
  usage(): SampleCacheUsage {
    if (this.directory === null || !existsSync(this.directory)) return { entries: 0, bytes: 0 };
    let entries = 0;
    let bytes = 0;
    for (const name of readdirSync(this.directory)) {
      if (!name.endsWith(".bin")) continue;
      try {
        const info = statSync(path.join(this.directory, name));
        if (!info.isFile()) continue;
        entries += 1;
        bytes += info.size;
      } catch {
        /* a file that vanished between the listing and the stat is already gone */
      }
    }
    return { entries, bytes };
  }
  clear(): number {
    if (this.directory === null || !existsSync(this.directory)) return 0;
    let removed = 0;
    for (const name of readdirSync(this.directory)) {
      if (!name.endsWith(".bin")) continue;
      try {
        rmSync(path.join(this.directory, name));
        removed += 1;
      } catch {
        /* leave what cannot be removed */
      }
    }
    return removed;
  }
  fileFor(asset: SampleAsset): string | null {
    return this.fileForKey(sampleCacheKey(asset));
  }
  fileForKey(key: string): string | null {
    if (this.directory === null) return null;
    const digest = createHash("sha256").update(key).digest("hex");
    return path.join(this.directory, `${digest}.bin`);
  }
  keyFor(asset: SampleAsset): string {
    return sampleCacheKey(asset);
  }
  private ensureDirectory(): boolean {
    if (this.ready) return true;
    if (this.directory === null) return false;
    try {
      mkdirSync(this.directory, { recursive: true });
      this.ready = true;
      return true;
    } catch {
      return false;
    }
  }
  private sweepAfterWrite(bytesWritten: number): void {
    if (this.directory === null || this.limitBytes === null || this.limitBytes <= 0) return;
    this.unsweptBytes += bytesWritten;
    const nowMs = Date.now();
    const mayExceed = this.sweptTotalBytes + this.unsweptBytes > this.limitBytes;
    if (!mayExceed || nowMs - this.lastSweepMs < SampleByteCache.SWEEP_MIN_INTERVAL_MS) return;
    this.lastSweepMs = nowMs;
    this.sweep();
  }
  private sweep(): void {
    if (this.directory === null || this.limitBytes === null || this.limitBytes <= 0) return;
    const found: Array<{ file: string; bytes: number; mtimeMs: number }> = [];
    for (const name of readdirSync(this.directory)) {
      if (!name.endsWith(".bin")) continue;
      const file = path.join(this.directory, name);
      try {
        const info = statSync(file);
        if (info.isFile()) found.push({ file, bytes: info.size, mtimeMs: info.mtimeMs });
      } catch {
        /* gone already */
      }
    }
    let total = found.reduce((sum, entry) => sum + entry.bytes, 0);
    this.sweptTotalBytes = total;
    this.unsweptBytes = 0;
    if (total <= this.limitBytes) return;
    found.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const entry of found) {
      if (total <= this.limitBytes) break;
      try {
        unlinkSync(entry.file);
        total -= entry.bytes;
        this.stats.evictions += 1;
        this.stats.evictedBytes += entry.bytes;
      } catch {
        /* an entry that cannot be removed must not fail the render waiting on this write */
      }
    }
    this.sweptTotalBytes = total;
  }
}
export interface RenderSampleCacheWiring {
  store: SampleByteCache;
  stats(): SampleCacheStats;
  decoderFor(
    context: BaseAudioContext,
    decode: (asset: SampleAsset, bytes: ArrayBuffer) => Promise<DecodedSample>
  ): (asset: SampleAsset) => Promise<DecodedSample>;
  fetchSfzBytes(url: string): Promise<string>;
}
export function renderSampleCacheWiring(options: { fetchImpl?: typeof fetch; store?: SampleByteCache } = {}): RenderSampleCacheWiring {
  const store = options.store ?? processSampleStore();
  const stats = store.stats;
  const fetchImpl = options.fetchImpl ?? fetch;
  const download = async (url: string, key: string): Promise<ArrayBuffer> => {
    const networkStarted = performance.now();
    stats.networkRequests += 1;
    try {
      const response = await fetchImpl(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      stats.networkMs += performance.now() - networkStarted;
      if (bytes.byteLength > 0) {
        store.writeKeyed(key, bytes);
        stats.writes += 1;
        stats.bytesWritten += bytes.byteLength;
      }
      return bytes;
    } catch (error) {
      stats.failures += 1;
      stats.networkMs += performance.now() - networkStarted;
      throw error;
    }
  };
  return {
    store,
    stats: () => ({ ...stats }),
    decoderFor: (context, decode) => {
      void context;
      return async (asset: SampleAsset): Promise<DecodedSample> => {
        const key = sampleCacheKey(asset);
        const cached = store.readKeyed(key);
        if (cached !== null) {
          stats.diskHits += 1;
          const started = performance.now();
          const decoded = await decode(asset, cached);
          stats.decodeMs += performance.now() - started;
          stats.decoded += 1;
          return decoded;
        }
        if (!asset.url) throw new Error(`sample "${asset.assetId}" has no url, so there are no bytes to decode`);
        const bytes = await download(asset.url, key);
        const decodeStarted = performance.now();
        const decoded = await decode(asset, bytes);
        stats.decodeMs += performance.now() - decodeStarted;
        stats.decoded += 1;
        return decoded;
      };
    },
    fetchSfzBytes: async (url: string): Promise<string> => {
      const key = programCacheKey(url);
      const cached = store.readKeyed(key);
      if (cached !== null) {
        stats.diskHits += 1;
        return new TextDecoder().decode(cached);
      }
      return new TextDecoder().decode(await download(url, key));
    },
  };
}
const stores = new Map<string, SampleByteCache>();
export function processSampleStore(): SampleByteCache {
  const directory = resolveSampleCacheDirectory();
  const key = directory ?? "\u0000off";
  let store = stores.get(key);
  if (!store) {
    store = new SampleByteCache(directory === null ? { directory: null } : { directory, limitBytes: resolveSampleCacheBytes() });
    stores.set(key, store);
  }
  return store;
}
export function readUsage(directory: string): SampleCacheUsage {
  if (!existsSync(directory)) return { entries: 0, bytes: 0 };
  let entries = 0;
  let bytes = 0;
  for (const name of readdirSync(directory)) {
    if (!name.endsWith(".bin")) continue;
    try {
      const info = statSync(path.join(directory, name));
      if (!info.isFile()) continue;
      entries += 1;
      bytes += info.size;
    } catch {
      /* a file that vanished between the listing and the stat is already gone */
    }
  }
  return { entries, bytes };
}
export function sampleCacheStats(): SampleCacheStats {
  return { ...processSampleStore().stats };
}
function __resetSampleCacheStats(): void {
  const stats = processSampleStore().stats;
  stats.diskHits = 0;
  stats.writes = 0;
  stats.failures = 0;
  stats.bytesWritten = 0;
  stats.evictions = 0;
  stats.evictedBytes = 0;
  stats.networkRequests = 0;
  stats.networkMs = 0;
  stats.decodeMs = 0;
  stats.decoded = 0;
}
