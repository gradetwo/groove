export interface WaveLoopPoints { startFrame: number; endFrame: number; }
export interface WaveLoopInspection { loop?: WaveLoopPoints; reason?: string; }
export interface WaveLoopSource { url?: string; fallbackUrl?: string; }
const RIFF_HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;
const SMPL_HEADER_BYTES = 36;
const SMPL_LOOP_BYTES = 24;
const MAX_CHUNKS = 512;
const MAX_LOOPS = 4096;
const RANGE_WINDOW_BYTES = 65536;
function fourCC(bytes: Uint8Array, offset: number): string {
  if (offset + 4 > bytes.length) return "";
  return String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
}
function uint32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0);
}
function isRiffWave(bytes: Uint8Array): boolean {
  return bytes.length >= RIFF_HEADER_BYTES && fourCC(bytes, 0) === "RIFF" && fourCC(bytes, 8) === "WAVE";
}
export function parseSmplLoop(body: Uint8Array): WaveLoopInspection {
  if (body.length < SMPL_HEADER_BYTES) {
    return { reason: `the smpl chunk is ${body.length} byte(s), short of its own ${SMPL_HEADER_BYTES}-byte header` };
  }
  const count = uint32(body, 28);
  if (count === 0) return { reason: "the smpl chunk declares no loops" };
  if (count > MAX_LOOPS) return { reason: `the smpl chunk declares ${count} loops, which is a malformed count rather than a claim to read` };
  if (SMPL_HEADER_BYTES + SMPL_LOOP_BYTES > body.length) {
    return { reason: `the smpl chunk declares ${count} loop(s) but is only ${body.length} byte(s), so the first record is truncated` };
  }
  const type = uint32(body, SMPL_HEADER_BYTES + 4);
  if (type !== 0) {
    return {
      reason: `the first loop is type ${type}, which is not forward; a ping-pong or backward loop has no forward equivalent, so the recording is left unlooped rather than looped the wrong way round`,
    };
  }
  const startFrame = uint32(body, SMPL_HEADER_BYTES + 8);
  const endFrame = uint32(body, SMPL_HEADER_BYTES + 12);
  if (endFrame <= startFrame) {
    return { reason: `the first loop is ${startFrame}…${endFrame} frames, which is not a span` };
  }
  return { loop: { startFrame, endFrame } };
}
export function inspectWaveLoop(bytes: Uint8Array): WaveLoopInspection {
  if (bytes.length < RIFF_HEADER_BYTES) return { reason: `only ${bytes.length} byte(s) were available, fewer than a RIFF header` };
  if (!isRiffWave(bytes)) return { reason: "the file is not RIFF/WAVE" };
  let offset = RIFF_HEADER_BYTES;
  for (let seen = 0; seen < MAX_CHUNKS; seen += 1) {
    if (offset + CHUNK_HEADER_BYTES > bytes.length) return { reason: "the chunk list ends without a smpl chunk" };
    const id = fourCC(bytes, offset);
    const size = uint32(bytes, offset + 4);
    if (id === "smpl") {
      const from = offset + CHUNK_HEADER_BYTES;
      if (from + size > bytes.length) {
        return { reason: `the smpl chunk declares ${size} byte(s) and only ${bytes.length - from} were available` };
      }
      return parseSmplLoop(bytes.subarray(from, from + size));
    }
    if (id === "data" && size === 0) return { reason: "the data chunk declares no size, so nothing after it can be located" };
    offset += CHUNK_HEADER_BYTES + size + (size % 2);
  }
  return { reason: `the chunk list is longer than ${MAX_CHUNKS} chunks without a smpl chunk` };
}
export function readWaveSustainLoop(bytes: Uint8Array): WaveLoopPoints | undefined {
  return inspectWaveLoop(bytes).loop;
}
export type WaveRangeFetch = (start: number, endInclusive: number) => Promise<Uint8Array | null>;
export async function readWaveSustainLoopOverHttp(fetchRange: WaveRangeFetch): Promise<WaveLoopPoints | undefined> {
  let window = await fetchRange(0, RANGE_WINDOW_BYTES - 1);
  if (!window || window.length < RIFF_HEADER_BYTES) return undefined;
  if (!isRiffWave(window)) return undefined;
  let base = 0;
  let offset = RIFF_HEADER_BYTES;
  for (let seen = 0; seen < MAX_CHUNKS; seen += 1) {
    if (offset + CHUNK_HEADER_BYTES > base + window.length) {
      const next = await fetchRange(offset, offset + RANGE_WINDOW_BYTES - 1);
      if (!next || next.length === 0) return undefined;
      window = next;
      base = offset;
    }
    const at = offset - base;
    if (at + CHUNK_HEADER_BYTES > window.length) return undefined;
    const id = fourCC(window, at);
    const size = uint32(window, at + 4);
    if (id === "smpl") {
      const from = at + CHUNK_HEADER_BYTES;
      if (from + size > window.length) {
        const body = await fetchRange(offset + CHUNK_HEADER_BYTES, offset + CHUNK_HEADER_BYTES + size - 1);
        if (!body || body.length < size) return undefined;
        return parseSmplLoop(body.subarray(0, size)).loop;
      }
      return parseSmplLoop(window.subarray(from, from + size)).loop;
    }
    if (id === "data" && size === 0) return undefined;
    offset += CHUNK_HEADER_BYTES + size + (size % 2);
  }
  return undefined;
}
export function createWaveLoopReader(fetchImpl: typeof fetch = fetch): (source: WaveLoopSource) => Promise<WaveLoopPoints | undefined> {
  const fromUrl = async (url: string): Promise<WaveLoopPoints | undefined> => {
    const fetchRange: WaveRangeFetch = async (start, endInclusive) => {
      const response = await fetchImpl(url, { headers: { Range: `bytes=${start}-${endInclusive}` } });
      if (response.status !== 206) {
        try {
          await response.body?.cancel();
        } catch {
          // A body that cannot be cancelled is still a body nobody is going to read.
        }
        return null;
      }
      return new Uint8Array(await response.arrayBuffer());
    };
    return readWaveSustainLoopOverHttp(fetchRange);
  };
  return async (source) => {
    for (const url of [source.url, source.fallbackUrl]) {
      if (!url) continue;
      try {
        const loop = await fromUrl(url);
        if (loop) return loop;
      } catch {
        // The next address, or no loop. A recording whose header cannot be read is a one-shot, which is the old behaviour.
      }
    }
    return undefined;
  };
}
