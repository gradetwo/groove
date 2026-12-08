import { afterEach, describe, expect, it, vi } from "vitest";
import { TOOLS } from "../../mcp/registry";
import { catalogueAssetById } from "../../mcp/instruments";
const SFZ = [
  "<control>",
  "default_path=Samples/",
  "<global>",
  "sw_default=36",
  "<group> sw_lokey=36 sw_hikey=38 sw_last=36 sw_label=Bowed",
  "<region> sample=a.wav note_polyphony=2",
  "<group> sw_last=37 sw_label=Hard Mallets",
  "<region> sample=b.wav",
].join("\n");
const asked: string[] = [];
function stubFetch() {
  asked.length = 0;
  vi.stubGlobal("fetch", async (url: unknown) => {
    asked.push(String(url));
    return { ok: true, status: 200, text: async () => SFZ };
  });
}
const tool = () => {
  const found = TOOLS.find((candidate) => candidate.name === "inspect_instrument_sfz");
  expect(found, "inspect_instrument_sfz is not declared").toBeTruthy();
  return found!;
};
const body = (reply: unknown): Record<string, unknown> => {
  const value = reply as { content?: Array<{ text?: string }> };
  if (Array.isArray(value?.content)) {
    const text = value.content[0]?.text ?? "";
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      return { raw: text };
    }
  }
  return (reply ?? {}) as Record<string, unknown>;
};
const message = (reply: unknown): string => {
  const parsed = body(reply);
  return String(parsed.raw ?? parsed.error ?? JSON.stringify(parsed));
};
afterEach(() => {
  vi.unstubAllGlobals();
});
describe("inspect_instrument_sfz's inputs", () => {
  it("reads an instrument by id, resolving its source address out of the catalogue", async () => {
    const assetId = "vcsl:Vibraphone-Keyswitch";
    const asset = catalogueAssetById(assetId);
    expect(asset?.sfz?.url, `${assetId} is not in the catalogue, so this criterion cannot judge the name path`).toBeTruthy();
    stubFetch();
    const reply = body(await tool().handler({ assetId }));
    expect(reply.regions, `the name path must read a program: ${JSON.stringify(reply)}`).toBe(2);
    expect(reply.servedFrom).toBe(asset!.sfz!.url);
    expect(asked[0]).toBe(asset!.sfz!.url);
    expect(String(asset!.sfz!.url)).toMatch(/^https:\/\/raw\.githubusercontent\.com\//);
  });
  it("reads a program by url when the caller already holds an address", async () => {
    const url = "https://example.test/programs/kit.sfz";
    stubFetch();
    const reply = body(await tool().handler({ url }));
    expect(reply.servedFrom).toBe(url);
    expect(reply.regions).toBe(2);
    expect(asked[0]).toBe(url);
  });
  it("reports every switch opcode, including the label and the power-on default", async () => {
    stubFetch();
    const reply = body(await tool().handler({ url: "https://example.test/programs/kit.sfz" }));
    const rows = (reply.rows ?? []) as Array<{ opcode: string; value: string }>;
    const written = new Set(rows.map((row) => `${row.opcode}=${row.value}`));
    expect(written.has("sw_label=Bowed")).toBe(true);
    expect(written.has("sw_label=Hard Mallets")).toBe(true);
    expect(written.has("sw_default=36")).toBe(true);
    expect(written.has("sw_last=36")).toBe(true);
    expect(written.has("sw_lokey=36")).toBe(true);
    expect(written.has("sw_hikey=38")).toBe(true);
    expect(written.has("note_polyphony=2")).toBe(true);
  });
  it("refuses both inputs rather than silently picking one", async () => {
    stubFetch();
    const text = message(await tool().handler({ assetId: "vcsl:Vibraphone-Keyswitch", url: "https://example.test/kit.sfz" }));
    expect(text).toContain("not both");
    expect(asked, "a refused call must not reach the network").toHaveLength(0);
  });
  it("refuses neither input by naming the tool that lists the ids", async () => {
    const text = message(await tool().handler({}));
    expect(text).toContain("list_arrangement_instruments");
    expect(text).toContain("assetId");
    expect(text).toContain("url");
  });
  it("names the argument an instrument name belongs in when a bare name is sent as a url", async () => {
    const text = message(await tool().handler({ url: "vsco2ce-violin" }));
    expect(text).toContain("not an http(s) address");
    expect(text).toContain("assetId");
  });
  it("names the near ids when an instrument id does not exist", async () => {
    const text = message(await tool().handler({ assetId: "vcsl:Vibraphone-Keywitch" }));
    expect(text).toContain("no instrument");
    expect(text).toContain("list_arrangement_instruments");
    expect(text, "a miss should point at what does exist").toContain("vcsl:Vibraphone-Keyswitch");
  });
  it("refuses a fallbackUrl that would have no effect, rather than accepting and ignoring it", async () => {
    const text = message(await tool().handler({ assetId: "vcsl:Vibraphone-Keyswitch", fallbackUrl: "https://example.test/mirror.sfz" }));
    expect(text).toContain("fallbackUrl");
  });
});
