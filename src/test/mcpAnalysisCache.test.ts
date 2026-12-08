import { mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyseWavFile } from "../../mcp/render/worker";
function wavBytes(samples: number, sampleRate = 8000): Buffer {
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i += 1) data.writeInt16LE((i % 64) * 64, i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
describe("analyseWavFile", () => {
  it("⭐ hands back what it already analysed, and re-analyses a file that changed", () => {
    const dir = mkdtempSync(join(tmpdir(), "groove-analysis-"));
    const file = join(dir, "one.wav");
    writeFileSync(file, wavBytes(1600));
    const when = new Date("2026-01-01T00:00:00Z");
    utimesSync(file, when, when);
    const first = analyseWavFile(file);
    const second = analyseWavFile(file);
    expect({ first: first.cache, second: second.cache }).toEqual({ first: "miss", second: "hit" });
    expect(second).toEqual({ ...first, cache: "hit" });
    writeFileSync(file, wavBytes(3200));
    const later = new Date("2026-01-01T00:10:00Z");
    utimesSync(file, later, later);
    const third = analyseWavFile(file);
    expect({ durationSec: third.durationSec }).toEqual({ durationSec: 3200 / 8000 });
    expect({ changed: third.cache }).toEqual({ changed: "miss" });
  });
});
