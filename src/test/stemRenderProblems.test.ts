import { describe, expect, it } from "vitest";
import { mergeRenderProblems } from "../../mcp/render/worker";
describe("mergeRenderProblems", () => {
  it("keeps the order the problems arrived in", () => {
    expect(mergeRenderProblems(["a", "b"], ["c"])).toEqual(["a", "b", "c"]);
  });
  it("does not repeat a sentence that four stems each reported", () => {
    const recovered = "the host returned a silent buffer and the retry recovered it";
    const merged = mergeRenderProblems(mergeRenderProblems(mergeRenderProblems([], [recovered]), [recovered]), [recovered]);
    expect(merged).toEqual([recovered]);
    expect(merged).toHaveLength(1);
  });
  it("keeps two different problems apart", () => {
    expect(mergeRenderProblems(["silent retry"], ["no worklets", "silent retry"])).toEqual(["silent retry", "no worklets"]);
  });
  it("returns a new array, so a caller's accumulator is not aliased", () => {
    const existing = ["a"];
    const merged = mergeRenderProblems(existing, ["b"]);
    expect(merged).not.toBe(existing);
    expect(existing).toEqual(["a"]);
  });
});
