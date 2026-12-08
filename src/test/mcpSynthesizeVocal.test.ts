import { describe, it, expect, beforeEach } from "vitest";
import { VOCAL_TOOLS } from "../../mcp/registryVocals";
import { createMcpArrangement, getMcpTrack } from "../../mcp/arrangement";
import { decodeGs1PatchCode } from "../audio/gs1/gs1PatchCode";
import { FACTORY_VOCAL_PATCHES, vocalPatchById } from "../data/vocalPatches";
type Handler = (args: Record<string, unknown>) => unknown;
const tool = VOCAL_TOOLS.find((entry) => entry.name === "synthesize_vocal")!;
const run = (args: Record<string, unknown>) => tool.handler(args as never, undefined as never) as Handler extends never ? never : any;
let arrangementId: string;
let trackId: string;
beforeEach(() => {
  const created = createMcpArrangement({ template: "empty" } as never);
  arrangementId = created.arrangementId;
  trackId = created.tracks[0]!.id;
});
describe("synthesize_vocal", () => {
  it("⭐ binds the lane to the named patch, writing the share code the host loads", () => {
    const reply = run({ arrangementId, track: trackId, patch: "vocalee" });
    const written = getMcpTrack(arrangementId, trackId)!.gs1Patch;
    expect(written, "the lane now carries a voice").toBe(vocalPatchById("vocalee")!.shareCode);
    expect(decodeGs1PatchCode(written).ok).toBe(true);
    expect(reply.voice.patch).toBe("vocalee");
    expect(reply.trackId).toBe(trackId);
  });
  it("⭐ picks the patch by vowel too, so a caller can choose by the sound rather than by an id", () => {
    run({ arrangementId, track: trackId, vowel: "呜" });
    expect(getMcpTrack(arrangementId, trackId)!.gs1Patch).toBe(vocalPatchById("vocaloo")!.shareCode);
    const other = createMcpArrangement({ template: "empty" } as never);
    run({ arrangementId: other.arrangementId, track: other.tracks[0]!.id });
    expect(getMcpTrack(other.arrangementId, other.tracks[0]!.id)!.gs1Patch).toBe(FACTORY_VOCAL_PATCHES[0]!.shareCode);
  });
  it("⭐ refuses an unknown voice and an unknown lane, and writes nothing when it refuses", () => {
    const before = getMcpTrack(arrangementId, trackId)!.gs1Patch;
    const textOf = (reply: { content?: Array<{ text?: string }> }) => reply.content?.[0]?.text ?? "";
    const badVoice = run({ arrangementId, track: trackId, patch: "vocalsaxophone" });
    expect(textOf(badVoice), "an id the synth does not have is refused, listing the five").toMatch(/vocalah/);
    const badTrack = run({ arrangementId, track: "no-such-lane", patch: "vocalah" });
    expect(textOf(badTrack)).toMatch(/no track/);
    expect(getMcpTrack(arrangementId, trackId)!.gs1Patch).toBe(before);
  });
  it("⭐ says which half it did, and that it did not sing the lyric", () => {
    const reply = run({ arrangementId, track: trackId, patch: "vocalhum" });
    expect(reply.bound, "what it did").toMatch(/sound|voice/i);
    expect(reply.notDone, "what it did not do").toMatch(/singing synthesis/i);
    expect(reply.notDone, "and where the lyric actually goes").toMatch(/set_arrangement_vocal_melody/);
  });
});
