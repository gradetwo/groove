import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createWaveLoopReader, inspectWaveLoop, parseSmplLoop, readWaveSustainLoop, readWaveSustainLoopOverHttp, type WaveRangeFetch } from "../audio/wavLoop";
import { ascii, bytesOf, dataBody, fmtBody, smplBody, u32, wave } from "./helpers/waveSmplFixture";
const BIGCAT_LIKE = wave([["fmt ", fmtBody()], ["data", dataBody(312579)], ["smpl", smplBody([{ start: 54405, end: 208385 }])]]);
describe("the smpl chunk, read", () => {
  it("⭐ reads the loop points out of the first forward loop", () => {
    const loop = readWaveSustainLoop(BIGCAT_LIKE);
    expect(loop).toEqual({ startFrame: 54405, endFrame: 208385 });
  });
  it("reads a 60-byte chunk the way the measured libraries write it, and ignores samplePeriod", () => {
    const withPeriod = wave([["fmt ", fmtBody()], ["data", dataBody(100)], ["smpl", smplBody([{ start: 10, end: 90 }], 22675)]]);
    const zeroPeriod = wave([["fmt ", fmtBody()], ["data", dataBody(100)], ["smpl", smplBody([{ start: 10, end: 90 }], 0)]]);
    expect(readWaveSustainLoop(withPeriod)).toEqual({ startFrame: 10, endFrame: 90 });
    expect(readWaveSustainLoop(zeroPeriod)).toEqual({ startFrame: 10, endFrame: 90 });
    expect(smplBody([{ start: 1, end: 2 }]).length).toBe(60);
  });
  it("reads the whole-sample loop a cyborgs file writes, last frame included", () => {
    const file = wave([["fmt ", fmtBody()], ["data", dataBody(205294)], ["smpl", smplBody([{ start: 0, end: 205294 }])]]);
    expect(readWaveSustainLoop(file)).toEqual({ startFrame: 0, endFrame: 205294 });
  });
  it("finds the chunk when it comes before the data, as the freepats organ writes it", () => {
    const file = wave([["fmt ", fmtBody()], ["smpl", smplBody([{ start: 51767, end: 194072 }])], ["data", dataBody(194081)]]);
    expect(readWaveSustainLoop(file)).toEqual({ startFrame: 51767, endFrame: 194072 });
  });
  it("answers 'no loop' for the VSCO sustained strings — the files the owner's project plays", () => {
    const file = wave([["fmt ", fmtBody(2)], ["data", dataBody(200000, 2)]]);
    expect(readWaveSustainLoop(file)).toBeUndefined();
    expect(inspectWaveLoop(file).reason).toBe("the chunk list ends without a smpl chunk");
  });
  it("takes the first loop only, which is what the specification says to play", () => {
    const file = wave([["fmt ", fmtBody()], ["smpl", smplBody([{ start: 100, end: 200 }, { start: 300, end: 400 }])]]);
    expect(readWaveSustainLoop(file)).toEqual({ startFrame: 100, endFrame: 200 });
  });
});
describe("the smpl chunk, refused — a malformed file must never throw and never invent a loop", () => {
  const malformed: Array<[string, Uint8Array]> = [
    ["an empty file", new Uint8Array(0)],
    ["a file shorter than a RIFF header", ascii("RIFF")],
    ["a file that is not RIFF", bytesOf(ascii("OggS"), new Uint8Array(64))],
    ["a RIFF that is not WAVE", bytesOf(ascii("RIFF"), u32(40), ascii("AVI "), new Uint8Array(40))],
    ["a chunk size running past the end of the file", bytesOf(ascii("RIFF"), u32(40), ascii("WAVE"), ascii("smpl"), u32(0xfffffff0), new Uint8Array(8))],
    ["a smpl chunk shorter than its own header", wave([["smpl", new Uint8Array(12)]])],
    ["a smpl chunk that declares a loop but is truncated to 40 bytes", wave([["smpl", bytesOf(smplBody([{ start: 1, end: 9 }]).subarray(0, 40))]])],
    ["a smpl chunk whose loop count is absurd", wave([["smpl", bytesOf(smplBody([{ start: 1, end: 9 }]).subarray(0, 32), u32(0xfffffff0))]])],
    ["a data chunk with no declared size, so nothing after it can be found", bytesOf(ascii("RIFF"), u32(40), ascii("WAVE"), ascii("data"), u32(0), new Uint8Array(8))],
  ];
  for (const [what, file] of malformed) {
    it(`does not throw and answers no loop for ${what}`, () => {
      expect(() => readWaveSustainLoop(file)).not.toThrow();
      const inspection = inspectWaveLoop(file);
      expect(inspection.loop).toBeUndefined();
      expect(typeof inspection.reason).toBe("string");
      expect(inspection.reason!.length).toBeGreaterThan(0);
    });
  }
  it("refuses a one-sample loop rather than buzzing, naming the file's own numbers", () => {
    const file = wave([["fmt ", fmtBody()], ["smpl", smplBody([{ start: 210600, end: 210600 }])]]);
    expect(readWaveSustainLoop(file)).toBeUndefined();
    expect(inspectWaveLoop(file).reason).toContain("210600…210600");
    expect(inspectWaveLoop(file).reason).toContain("not a span");
  });
  it("refuses a loop that runs backwards", () => {
    const file = wave([["fmt ", fmtBody()], ["smpl", smplBody([{ start: 900, end: 100 }])]]);
    expect(readWaveSustainLoop(file)).toBeUndefined();
  });
  it("refuses a ping-pong or backward first loop instead of looping it the wrong way round", () => {
    for (const type of [1, 2]) {
      const file = wave([["fmt ", fmtBody()], ["smpl", smplBody([{ type, start: 100, end: 200 }])]]);
      expect(readWaveSustainLoop(file)).toBeUndefined();
      expect(inspectWaveLoop(file).reason).toContain(`type ${type}`);
    }
  });
  it("says a chunk with no loops is empty rather than calling it malformed", () => {
    expect(parseSmplLoop(smplBody([]))).toEqual({ reason: "the smpl chunk declares no loops" });
  });
});
describe("the smpl chunk, read over HTTP Range — without downloading the audio", () => {
  function rangedServer(file: Uint8Array) {
    const asked: Array<[number, number]> = [];
    let served = 0;
    const fetchRange: WaveRangeFetch = async (start, endInclusive) => {
      asked.push([start, endInclusive]);
      if (start >= file.length) return new Uint8Array(0);
      const slice = file.subarray(start, Math.min(endInclusive + 1, file.length));
      served += slice.length;
      return slice;
    };
    const nulling: WaveRangeFetch = async (start, endInclusive) => {
      asked.push([start, endInclusive]);
      return null;
    };
    return { fetchRange, nulling, asked, served: () => served };
  }
  it("⭐ finds a loop that sits after a 625 KB data body, and pulls a fraction of the file", () => {
    const server = rangedServer(BIGCAT_LIKE);
    return readWaveSustainLoopOverHttp(server.fetchRange).then((loop) => {
      expect(loop).toEqual({ startFrame: 54405, endFrame: 208385 });
      expect(server.served()).toBeLessThan(BIGCAT_LIKE.length / 8);
      expect(server.asked[0]).toEqual([0, 65535]);
      expect(server.asked[1]![0]!).toBeGreaterThan(312579 * 2);
    });
  });
  it("finds a loop that comes before the data, in one request", async () => {
    const file = wave([["fmt ", fmtBody()], ["smpl", smplBody([{ start: 51767, end: 194072 }])], ["data", dataBody(194081)]]);
    const server = rangedServer(file);
    expect(await readWaveSustainLoopOverHttp(server.fetchRange)).toEqual({ startFrame: 51767, endFrame: 194072 });
    expect(server.asked).toHaveLength(1);
  });
  it("answers no loop when the server will not serve a range", async () => {
    const server = rangedServer(BIGCAT_LIKE);
    expect(await readWaveSustainLoopOverHttp(server.nulling)).toBeUndefined();
  });
  it("answers no loop when a truncated tail hides the chunk's body", async () => {
    let calls = 0;
    const shortening: WaveRangeFetch = async (start, endInclusive) => {
      calls += 1;
      if (calls === 1) return BIGCAT_LIKE.subarray(0, 65536);
      if (start < 312579 * 2) return new Uint8Array(0);
      return BIGCAT_LIKE.subarray(start, Math.min(endInclusive + 1, start + 20));
    };
    expect(await readWaveSustainLoopOverHttp(shortening)).toBeUndefined();
  });
});
describe("the asset reader the loader is handed", () => {
  it("reads the source address, and does not cancel the body when the range was honoured", async () => {
    const requested: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      requested.push({ url: String(input), ...(init ?? {}) });
      const range = String((init as { headers?: Record<string, string> })?.headers?.Range ?? "");
      const match = /bytes=(\d+)-(\d+)/.exec(range)!;
      const start = Number(match[1]);
      const end = Number(match[2]);
      const slice = start >= BIGCAT_LIKE.length ? new Uint8Array(0) : BIGCAT_LIKE.subarray(start, Math.min(end + 1, BIGCAT_LIKE.length));
      return new Response(slice.slice(), { status: 206 });
    };
    const reader = createWaveLoopReader(fetchImpl);
    expect(await reader({ url: "https://example.test/a.wav" })).toEqual({ startFrame: 54405, endFrame: 208385 });
    expect(requested.length).toBe(2);
    expect(String((requested[0] as { headers: { Range: string } }).headers.Range)).toBe("bytes=0-65535");
  });
  it("refuses to read a whole file from a server that ignores the range", async () => {
    let cancelled = false;
    const fetchImpl: typeof fetch = async () => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(BIGCAT_LIKE);
          controller.close();
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(body, { status: 200 });
    };
    expect(await createWaveLoopReader(fetchImpl)({ url: "https://example.test/a.wav" })).toBeUndefined();
    expect(cancelled).toBe(true);
  });
  it("tries the mirror when the source address fails, and answers no loop when both do", async () => {
    const asked: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      asked.push(url);
      if (url.includes("source")) throw new Error("no route to host");
      return new Response(new Uint8Array(0), { status: 404 });
    };
    expect(await createWaveLoopReader(fetchImpl)({ url: "https://source.test/a.wav", fallbackUrl: "https://mirror.test/a.wav" })).toBeUndefined();
    expect(asked).toEqual(["https://source.test/a.wav", "https://mirror.test/a.wav"]);
  });
  it("has no address to read and answers no loop", async () => {
    expect(await createWaveLoopReader()({})).toBeUndefined();
  });
});
const VSCO_DIR = process.env.GROOVE_VSCO_DIR ?? "/tmp/vsco";
describe("the real recordings the owner's project plays", () => {
  it("carry no smpl chunk, so the fallback is a no-op for them", () => {
    const path = join(VSCO_DIR, "strings", "VlnEns_susVib_D3_v1.wav");
    if (!existsSync(path)) return;
    const bytes = new Uint8Array(readFileSync(path));
    expect(inspectWaveLoop(bytes)).toEqual({ reason: "the chunk list ends without a smpl chunk" });
    expect(readWaveSustainLoop(bytes)).toBeUndefined();
  });
});
