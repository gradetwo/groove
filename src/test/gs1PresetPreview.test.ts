import { describe, it, expect, beforeEach, vi } from "vitest";
import { Gs1PresetPreview } from "../audio/gs1/Gs1PresetPreview";
import { setGs1RoutingEnabled, DEFAULT_GS1_ROUTING_ENABLED } from "../audio/gs1/gs1Tracks";
import { synthPresetById } from "../data/synthPresets.generated";
const makeHost = () => {
  const host = {
    ready: Promise.resolve(true),
    output: { connect: vi.fn(), disconnect: vi.fn() },
    dispose: vi.fn(),
    onAnalysis: vi.fn(),
    scheduledNoteLatencyFrames: 0,
    noteOnAt: vi.fn(),
    noteOffAt: vi.fn(),
    allNotesOff: vi.fn(),
    importSample: vi.fn(),
    setPatch: vi.fn(),
    setParam: vi.fn(),
    setModRoute: vi.fn(),
    setSample: vi.fn(),
  };
  return host;
};
const fakeContext = () => ({ sampleRate: 48000, currentTime: 0 }) as unknown as BaseAudioContext;
const fakeDest = () => ({ connect: vi.fn(), disconnect: vi.fn() }) as unknown as AudioNode;
const CODE = synthPresetById("catlead")!.shareCode;
beforeEach(() => {
  setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED);
});
describe("Gs1PresetPreview", () => {
  it("⭐ sounds the patch on a pool of its own, holding exactly one slot", async () => {
    const hosts: ReturnType<typeof makeHost>[] = [];
    const preview = new Gs1PresetPreview({
      context: fakeContext(),
      dest: fakeDest(),
      createHost: (() => {
        const host = makeHost();
        hosts.push(host);
        return host;
      }) as never,
    });
    const outcome = await preview.play(CODE);
    expect(outcome.sounded, outcome.problem ?? "it should have sounded").toBe(true);
    expect(hosts, "one preview host").toHaveLength(1);
    const status = (preview as unknown as { pool: { status: () => Array<{ trackIdx: number }> } }).pool.status();
    expect(status.map((row) => row.trackIdx), "only the preview slot, never a lane's").toEqual([-1]);
    preview.dispose();
  });
  it("⚠️ refuses a string that is not a share code, and says so rather than going silent", async () => {
    const preview = new Gs1PresetPreview({ context: fakeContext(), dest: fakeDest(), createHost: (() => makeHost()) as never });
    const outcome = await preview.play("hello");
    expect(outcome.sounded).toBe(false);
    expect(outcome.problem).toMatch(/gs1\.1\./);
    preview.dispose();
  });
  it("⭐ reports that nothing sounded when GS-1 routing is off, instead of faking a success", async () => {
    setGs1RoutingEnabled(false);
    const preview = new Gs1PresetPreview({ context: fakeContext(), dest: fakeDest(), createHost: (() => makeHost()) as never });
    const outcome = await preview.play(CODE);
    expect(outcome.sounded).toBe(false);
    expect(outcome.problem, "the reason is a sentence a UI can show").toBeTruthy();
    preview.dispose();
    setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED);
  });
  it("⭐ releases the previous note before the next, so auditioning fast cannot stack a chord", async () => {
    const hosts: ReturnType<typeof makeHost>[] = [];
    const preview = new Gs1PresetPreview({
      context: fakeContext(),
      dest: fakeDest(),
      createHost: (() => {
        const host = makeHost();
        hosts.push(host);
        return host;
      }) as never,
    });
    await preview.play(CODE);
    const releasesAfterFirst = hosts[0]!.allNotesOff.mock.calls.length;
    await preview.play(synthPresetById("dxepiano")!.shareCode);
    expect(hosts[0]!.allNotesOff.mock.calls.length).toBeGreaterThan(releasesAfterFirst);
    preview.stop();
    const hostsBefore = hosts.length;
    await preview.play(CODE);
    expect(hosts.length, "the yard is reused, not rebuilt per press").toBe(hostsBefore);
    preview.dispose();
  });
  it("⭐ is disposed once, and refuses to play afterwards rather than resurrecting a host", async () => {
    const host = makeHost();
    const preview = new Gs1PresetPreview({ context: fakeContext(), dest: fakeDest(), createHost: (() => host) as never });
    await preview.play(CODE);
    preview.dispose();
    expect(host.dispose, "the voice is torn down").toHaveBeenCalled();
    expect(() => preview.dispose()).not.toThrow();
    const after = await preview.play(CODE);
    expect(after.sounded, "a closed preview does not play").toBe(false);
  });
});
