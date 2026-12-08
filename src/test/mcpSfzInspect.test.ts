import { describe, expect, it } from "vitest";
import { summariseSfzParameters } from "../../mcp/sfzInspect";
const region = (opcodes: Record<string, string>, inherited?: Record<string, string>) => ({ opcodes, ...(inherited ? { inherited } : {}) });
describe("summarising an instrument's parameters", () => {
  it("reports the parameters that were written, with the values as written", () => {
    const rows = summariseSfzParameters([region({ sample: "a.wav", note_polyphony: "2", amplitude_oncc7: "100" })]);
    expect(rows.map((row) => `${row.opcode}=${row.value}`)).toEqual(["amplitude_oncc7=100", "note_polyphony=2"]);
  });
  it("marks a value that came from a parent group", () => {
    const rows = summariseSfzParameters([region({ sample: "a.wav" }, { note_polyphony: "1" }), region({ sample: "b.wav", note_polyphony: "2" })]);
    const fromGroup = rows.find((row) => row.value === "1")!;
    const own = rows.find((row) => row.value === "2")!;
    expect(fromGroup.inherited, "a value only the group carried").toBe(true);
    expect(own.inherited, "a value the region wrote itself").toBe(false);
  });
  it("counts how many regions carry each value", () => {
    const rows = summariseSfzParameters([region({ tune: "0" }), region({ tune: "0" }), region({ tune: "12" })]);
    expect(rows.find((row) => row.value === "0")!.regions).toBe(2);
    expect(rows.find((row) => row.value === "12")!.regions).toBe(1);
    expect(rows[0]!.value).toBe("0");
  });
  it("finds the counted opcodes, which is how a library writes a layer", () => {
    const rows = summariseSfzParameters([region({ locc64: "127", amplitude_oncc20: "200", irrelevant: "1" })]);
    expect(rows.map((row) => row.opcode).sort()).toEqual(["amplitude_oncc20", "locc64"]);
  });
  it("says nothing rather than guessing when an instrument has no interesting parameters", () => {
    expect(summariseSfzParameters([region({ sample: "a.wav", lokey: "0" })])).toEqual([]);
  });
});
