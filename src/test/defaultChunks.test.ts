import { describe, expect, it } from "vitest";
import { defaultChunksFor, DEFAULT_CHUNKS_MAX } from "../../mcp/render/spanHosts";
describe("the default span count", () => {
  it("⭐ leaves a short piece alone, and never asks for more spans than the machine has cores", () => {
    expect(defaultChunksFor(8, 8)).toBe(1);
    expect(defaultChunksFor(15, 8)).toBe(1);
    expect(defaultChunksFor(16, 8)).toBe(4);
    expect(defaultChunksFor(126, 8)).toBe(DEFAULT_CHUNKS_MAX);
    expect(defaultChunksFor(126, 4)).toBe(4);
    expect(defaultChunksFor(126, 3)).toBe(3);
    expect(defaultChunksFor(126, 2)).toBe(1);
    expect(defaultChunksFor(126, 1)).toBe(1);
  });
});
