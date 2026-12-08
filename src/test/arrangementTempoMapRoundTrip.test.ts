import { beforeEach, describe, expect, it } from "vitest";
import { clearMcpArrangements, createMcpArrangement, getMcpArrangement, setMcpArrangementTempoMap } from "../../mcp/arrangement";
const march = [{ atBar: 0, bpm: 66 }, { atBar: 32, bpm: 84 }, { atBar: 64, bpm: 66 }];
describe("an arrangement's tempo map, written through the tool", () => {
  beforeEach(() => {
    clearMcpArrangements();
  });
  it("keeps every point in order, so a movement's speeds survive the round trip", () => {
    const created = createMcpArrangement({ songId: "tempo-probe" });
    const written = getMcpArrangement(created.arrangementId)!;
    expect(written).toBeTruthy();
    const result = setMcpArrangementTempoMap(created.arrangementId, march);
    expect(result.summary.arrangementId).toBe(created.arrangementId);
    const read = getMcpArrangement(created.arrangementId)!;
    expect(read.tempoTrack).toEqual(march);
  });
  it("replaces the whole map rather than appending to it, which is what 'the map' means", () => {
    const created = createMcpArrangement({ songId: "tempo-probe" });
    setMcpArrangementTempoMap(created.arrangementId, march);
    setMcpArrangementTempoMap(created.arrangementId, [{ atBar: 0, bpm: 96, curve: "linear" }]);
    expect(getMcpArrangement(created.arrangementId)!.tempoTrack).toEqual([{ atBar: 0, bpm: 96, curve: "linear" }]);
  });
});
