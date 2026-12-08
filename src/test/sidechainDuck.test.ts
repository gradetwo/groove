import { describe, it, expect } from "vitest";
import { duckDipDb, duckGainAt, resolveKickDuckShape } from "../audio/sidechain";
describe("P0.3 · the authored duck's duration", () => {
  const holdMs = (genreId: string, db: number): number => {
    const shape = resolveKickDuckShape(genreId, 1);
    let held = 0;
    for (let t = 0; t < shape.releaseSec; t += 0.0005) {
      if (20 * Math.log10(Math.max(duckGainAt(shape, t), 1e-9)) <= db) held += 0.5;
    }
    return Math.round(held * 10) / 10;
  };
  it("holds its 3 dB for tens of milliseconds, not for a click", () => {
    expect(holdMs("chicago-house", -3)).toBeGreaterThan(50);
    expect(holdMs("chicago-house", -3)).toBeLessThan(90);
    expect(holdMs("chicago-house", -5.5)).toBeLessThan(15);
  });
  it("gives every category a duck a listener can hear", () => {
    for (const id of ["chicago-house", "boom-bap", "bebop", "reggaeton", "disco", "trap-rap"]) {
      const held = holdMs(id, -3);
      expect(held, `${id} holds 3 dB for ${held} ms`).toBeGreaterThan(30);
    }
  });
  it("keeps the depth the render claims to measure", () => {
    for (const id of ["chicago-house", "boom-bap", "bebop"]) {
      const shape = resolveKickDuckShape(id, 1);
      expect(duckDipDb(shape), `${id} dip in the 5 ms window`).toBeLessThan(-3);
    }
  });
});
