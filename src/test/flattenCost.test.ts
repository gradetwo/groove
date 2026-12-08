import { describe, expect, it } from "vitest";
import { flattenSong } from "../data/songFlatten";
import { CLIP_SLOTS } from "../types/song";
import type { SequencerTrack } from "../types/genre";
const LANES_AND_BARS: ReadonlyArray<readonly [number, number]> = [[1, 64], [4, 64], [16, 64], [64, 64], [8, 512], [100, 256]];
const track = (index: number): SequencerTrack =>
  ({
    track_id: "lead",
    name: `Lane ${index}`,
    laneId: `lane-${index}`,
    steps: Array.from({ length: 16 }, (_, step) => ({ step, pitch: 60 + (step % 8), velocity: 100, gate: 0.5 })),
  }) as unknown as SequencerTrack;
const songWith = (lanes: number, bars: number) => ({
  bpm: 120,
  clips: Object.fromEntries(CLIP_SLOTS.map((slot) => [slot, { slot, tracks: Array.from({ length: lanes }, (_, index) => track(index)) }])),
  sections: Array.from({ length: bars }, (_, index) => ({ id: `s${index}`, slot: CLIP_SLOTS[index % CLIP_SLOTS.length] as (typeof CLIP_SLOTS)[number], bars: 1 })),
  boundaries: [0],
});
describe("the flatten's cost curve", () => {
  it("measures with a warm-up, counts work explicitly, and reports what it measured", () => {
    for (let pass = 0; pass < 2; pass += 1) flattenSong(songWith(16, 64) as never);
    const rows = LANES_AND_BARS.map(([lanes, bars]) => {
      const song = songWith(lanes, bars);
      const started = performance.now();
      const flattened = flattenSong(song as never);
      const ms = performance.now() - started;
      const steps = lanes * bars * 16;
      const megabytes = JSON.stringify(flattened).length / 1_000_000;
      return { lanes, bars, steps, ms, usPerStep: (ms * 1000) / steps, megabytes, flattenedBars: flattened.totalBars };
    });
    for (const row of rows) {
      console.log(
        `   flatten cost : ${String(row.lanes).padStart(3)} lanes × ${String(row.bars).padStart(3)} bars = ${String(row.steps).padStart(7)} steps → ${row.ms.toFixed(2).padStart(8)} ms (${row.usPerStep.toFixed(3)} µs/step), data ${row.megabytes.toFixed(2)} MB (JSON proxy)`
      );
      expect(row.flattenedBars).toBe(row.bars);
      expect(row.usPerStep).toBeGreaterThan(0);
    }
    const largest = rows[rows.length - 1]!;
    const projected = (largest.usPerStep * 2048 * 100 * 16) / 1_000_000;
    console.log(`   projection   : ${largest.usPerStep.toFixed(3)} µs/step × 2048 bars × 100 lanes × 16 steps ≈ ${projected.toFixed(1)} s of flattening before any audio is rendered`);
    const bytesPerStep = (largest.megabytes * 1_000_000) / largest.steps;
    console.log(`   budget       : ${bytesPerStep.toFixed(1)} bytes/step of flattened data (limit 120)`);
    expect(bytesPerStep).toBeLessThan(120);
    const perStepMb = largest.megabytes / largest.steps;
    console.log(`   projection   : data ${(perStepMb * 2048 * 100 * 16).toFixed(0)} MB of flattened steps at 2048 bars × 100 lanes (JSON proxy), against about 1.1 GB for the audio buffer of a six-minute eight-lane song`);
    console.log("   note         : the JSON figure is a proxy for the data handed to the renderer, not an allocator measurement; the audio buffer is measured in the browser.");
  });
});
describe("the flatten: lanes against steps, controlled", () => {
  it("holds steps constant and varies only the lane count", () => {
    const STEPS = 65536;
    for (let pass = 0; pass < 2; pass += 1) flattenSong(songWith(16, 256) as never);
    const rows = [4, 8, 16, 32, 64, 128].map((lanes) => {
      const bars = STEPS / (lanes * 16);
      expect(Number.isInteger(bars), `${lanes} lanes must divide ${STEPS} steps into whole bars`).toBe(true);
      const song = songWith(lanes, bars);
      const started = performance.now();
      flattenSong(song as never);
      const ms = performance.now() - started;
      return { lanes, bars, ms };
    });
    for (const row of rows) console.log(`   fixed steps  : ${String(row.lanes).padStart(4)} lanes × ${String(row.bars).padStart(5)} bars = 65536 steps → ${row.ms.toFixed(2).padStart(8)} ms`);
    const first = rows[0]!.ms;
    const last = rows[rows.length - 1]!.ms;
    console.log(`   ratio        : 128 lanes took ${(last / first).toFixed(2)}× what 4 lanes took, at identical step counts`);
    console.log("   reading      : a ratio near 1 says steps dominate and the earlier pair was noise; a ratio well above 1 says lanes dominate at fixed work.");
    expect(rows.every((row) => row.ms > 0)).toBe(true);
  });
});
