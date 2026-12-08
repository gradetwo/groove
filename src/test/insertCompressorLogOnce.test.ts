import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { ensureInsertCompressorWorklet } from "../audio/InsertCompressor";
const context = (error: Error): BaseAudioContext =>
  ({ audioWorklet: { addModule: () => Promise.reject(error) } }) as unknown as BaseAudioContext;
describe("the insert compressor's fallback message", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    (globalThis as unknown as { AudioWorkletNode?: unknown }).AudioWorkletNode = class {};
  });
  afterEach(() => {
    delete (globalThis as unknown as { AudioWorkletNode?: unknown }).AudioWorkletNode;
    vi.restoreAllMocks();
  });
  it("⭐ speaks once for repeated contexts with the same reason", async () => {
    const warn = console.warn as unknown as ReturnType<typeof vi.fn>;
    warn.mockClear();
    for (let index = 0; index < 3; index += 1) {
      // eslint-disable-next-line no-await-in-loop
      await ensureInsertCompressorWorklet(context(new Error("the same failure")));
    }
    expect(warn.mock.calls.length, "one line for one known reason").toBe(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("keeps the host compressor");
  });
  it("⭐ and still speaks when the reason is new", async () => {
    const warn = console.warn as unknown as ReturnType<typeof vi.fn>;
    warn.mockClear();
    await ensureInsertCompressorWorklet(context(new Error("a second, different failure")));
    expect(warn.mock.calls.length, "a new failure is not silenced by the old one").toBe(1);
  });
});
