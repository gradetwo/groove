import { describe, expect, it } from "vitest";
import { inspectSfzAt } from "../../mcp/sfzInspectRemote";
const PROGRAM = "https://source.test/kit.sfz";
const MIRROR = "https://mirror.test/kit.sfz";
function reader(files: Record<string, string>, failFor: string[] = []) {
  const asked: string[] = [];
  return {
    asked,
    fetchText: async (url: string) => {
      asked.push(url);
      if (failFor.includes(url)) throw new Error(`HTTP 404 from ${url}`);
      const text = files[url];
      if (text === undefined) throw new Error(`no file at ${url}`);
      return text;
    },
  };
}
describe("inspecting an instrument's SFZ over HTTP", () => {
  it("reads the program, follows its includes, and summarises what it says", async () => {
    const fake = reader({
      [PROGRAM]: '<group> note_polyphony=2\n#include "regions.sfz"',
      "https://source.test/regions.sfz": "<region> sample=a.wav one_shot=1 locc64=127",
    });
    const result = await inspectSfzAt({ assetId: "kit", sfz: { url: PROGRAM } }, fake);
    expect(result.servedFrom).toBe(PROGRAM);
    expect(result.regions).toBe(1);
    expect(result.missing).toEqual([]);
    const rows = new Map(result.rows.map((row) => [`${row.opcode}=${row.value}`, row.inherited]));
    expect(rows.get("note_polyphony=2")).toBe(false);
    expect(rows.get("one_shot=1")).toBe(false);
    expect(rows.get("locc64=127")).toBe(false);
  });
  it("falls back to the mirror when the source does not answer, and says which one served", async () => {
    const fake = reader({ [MIRROR]: "<region> sample=a.wav tune=12" }, [PROGRAM]);
    const result = await inspectSfzAt({ assetId: "kit", sfz: { url: PROGRAM, fallbackUrl: MIRROR } }, fake);
    expect(result.servedFrom).toBe(MIRROR);
    expect(fake.asked).toEqual([PROGRAM, MIRROR]);
    expect(result.rows[0]!.value).toBe("12");
  });
  it("names an include it could not read instead of dropping it in silence", async () => {
    const fake = reader({ [PROGRAM]: '<region> sample=a.wav\n#include "gone.sfz"' });
    const result = await inspectSfzAt({ assetId: "kit", sfz: { url: PROGRAM } }, fake);
    expect(result.missing.join(" ")).toContain("gone.sfz");
    expect(result.regions).toBe(1);
  });
  it("refuses an instrument with no address rather than reporting it as empty", async () => {
    await expect(inspectSfzAt({ assetId: "kit" }, reader({}))).rejects.toThrow(/no SFZ address/);
  });
  it("throws the source's own failure when there is no mirror to try", async () => {
    await expect(inspectSfzAt({ assetId: "kit", sfz: { url: PROGRAM } }, reader({}, [PROGRAM]))).rejects.toThrow(/HTTP 404/);
  });
});
