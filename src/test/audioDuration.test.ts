import { describe, expect, it } from "vitest";
import { DurationError, audioDurationSeconds, longestDuration } from "../../scripts/lib/audio_duration.mjs";
const runner = (seconds: string) => ({
  run: (command: string, args: string[]) => {
    if (command !== "ffprobe") throw new Error(`unexpected command ${command}`);
    return seconds;
  },
});
describe("audioDurationSeconds", () => {
  it("reads the duration the tool reports, for the two real files and a WAV", () => {
    expect(audioDurationSeconds("snare.flac", runner("1.934000\n")).seconds).toBeCloseTo(1.934, 4);
    expect(audioDurationSeconds("kick.flac", runner("3.085700\n")).seconds).toBeCloseTo(3.0857, 4);
    expect(audioDurationSeconds("agogo.wav", runner("0.410000")).seconds).toBeCloseTo(0.41, 4);
  });
  it("refuses a duration that is not positive, whether it arrives as zero, NaN or nonsense", () => {
    for (const bad of ["0", "0.0", "N/A", "-1"]) {
      expect(() => audioDurationSeconds("x.flac", runner(bad)), `"${bad}" must be refused`).toThrow(DurationError);
    }
    expect(() => audioDurationSeconds("x.flac", runner("0"))).toThrow(/duration of 0/);
  });
  it("reports a tool that could not run, rather than a duration of zero", () => {
    const failing = {
      run: () => {
        throw new Error("ffprobe: command not found");
      },
    };
    expect(() => audioDurationSeconds("x.flac", failing)).toThrow(/could not read x\.flac/);
  });
  it("takes the longest of several samples, which is what a catalogue entry states", () => {
    const perPath = (path: string) => (path.includes("long") ? runner("3.085700") : runner("1.934000"));
    const longest = longestDuration(["a.flac", "long.flac", "b.flac"], { run: (c: string, a: string[]) => perPath(a[a.length - 1]!).run(c, a) });
    expect(longest!.path).toBe("long.flac");
    expect(longest!.seconds).toBeCloseTo(3.0857, 4);
    expect(longestDuration([], runner("1"))).toBeNull();
  });
});
