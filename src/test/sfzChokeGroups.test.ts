import { describe, expect, it } from "vitest";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import { createArrangementPlayer } from "../audio/playerFromEngine";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
import type { SampleAsset } from "../data/sampleCatalogue";
const HATS_SFZ = `
<region> sample=open.wav lokey=46 hikey=46 pitch_keycenter=46 off_by=1
<region> sample=closed.wav lokey=42 hikey=42 pitch_keycenter=42 group=1
`;
const HATS_WITH_UNUSED_GROUP = `
<region> sample=open.wav lokey=46 hikey=46 pitch_keycenter=46 off_by=9
<region> sample=closed.wav lokey=42 hikey=42 pitch_keycenter=42 group=1
`;
const SUSTAINING_ONLY = `<region> sample=pad.wav lokey=48 hikey=48 pitch_keycenter=48`;
const asset: Pick<SampleAsset, "assetId" | "sfz"> = {
  assetId: "hats",
  sfz: { url: "https://example.test/hats.sfz", path: "hats.sfz" },
};
function playerFor(sfz: string) {
  const context = new FakeAudioContext();
  const player = createArrangementPlayer({
    engine: { audioContext: context as never, musicDestination: context.createGain() as never },
    loadCatalogue: async () => ({ assets: [asset as SampleAsset] }),
    decode: async () => new FakeAudioBuffer(1, 48000, 48000) as unknown as AudioBuffer,
    fetchSfzText: async () => sfz,
  });
  return { player, sources: context.createdBufferSources, gains: context.createdGains };
}
const stops = (source: { stopCalls: unknown[] }) => source.stopCalls.length;
describe("SFZ choke groups", () => {
  it("reads the group and what silences the note off the region that answered", () => {
    const open = resolveInstrumentNote(asset, HATS_SFZ, 46);
    expect(open.ok).toBe(true);
    expect(open.note?.offBy).toBe(1);
    expect(open.note?.group).toBeUndefined();
    const closed = resolveInstrumentNote(asset, HATS_SFZ, 42);
    expect(closed.note?.group).toBe(1);
    expect(closed.note?.offBy).toBeUndefined();
  });
  it("stops an open hi-hat when the group it named is played", async () => {
    const { player, sources } = playerFor(HATS_SFZ);
    const open = await player.audition!({ assetId: "hats", midi: 46 });
    expect(open.ok).toBe(true);
    expect(stops(sources[0]!)).toBe(0);
    await player.audition!({ assetId: "hats", midi: 42 });
    expect(stops(sources[0]!)).toBe(1);
    expect(stops(sources[1]!)).toBe(0);
  });
  it("leaves a voice alone when the group it named never sounds", async () => {
    const { player, sources } = playerFor(HATS_WITH_UNUSED_GROUP);
    await player.audition!({ assetId: "hats", midi: 46 });
    await player.audition!({ assetId: "hats", midi: 42 });
    expect(stops(sources[0]!)).toBe(0);
  });
  it("does not stop a voice that declared nothing", async () => {
    const sfz = `<region> sample=plain.wav lokey=48 hikey=48 pitch_keycenter=48\n<region> sample=closed.wav lokey=42 hikey=42 pitch_keycenter=42 group=1`;
    const { player, sources } = playerFor(sfz);
    await player.audition!({ assetId: "hats", midi: 48 });
    await player.audition!({ assetId: "hats", midi: 42 });
    expect(stops(sources[0]!)).toBe(0);
  });
  it("stops the group once, however many voices asked to be silenced by it", async () => {
    const { player, sources } = playerFor(HATS_SFZ);
    await player.audition!({ assetId: "hats", midi: 46 });
    await player.audition!({ assetId: "hats", midi: 46 });
    await player.audition!({ assetId: "hats", midi: 42 });
    expect(stops(sources[0]!)).toBe(1);
    expect(stops(sources[1]!)).toBe(1);
    expect(stops(sources[2]!)).toBe(0);
  });
  it("treats a group written as something other than a number as no group", () => {
    const nonsense = `<region> sample=a.wav lokey=60 hikey=60 pitch_keycenter=60 group=hat off_by=`;
    const resolved = resolveInstrumentNote(asset, nonsense, 60);
    expect(resolved.note?.group).toBeUndefined();
    expect(resolved.note?.offBy).toBeUndefined();
  });
});
describe("a choke and a key release are different rules", () => {
  it("still stops a one-shot voice, because `one_shot` answers the release and `off_by` answers the choke", async () => {
    const oneShotOpen = `<region> sample=open.wav lokey=46 hikey=46 pitch_keycenter=46 off_by=1 loop_mode=one_shot\n<region> sample=closed.wav lokey=42 hikey=42 pitch_keycenter=42 group=1`;
    const { player, sources } = playerFor(oneShotOpen);
    await player.audition!({ assetId: "hats", midi: 46 });
    expect(player.releaseNote!({ midi: 46 })).toBe(0);
    expect(stops(sources[0]!)).toBe(0);
    await player.audition!({ assetId: "hats", midi: 42 });
    expect(stops(sources[0]!)).toBe(1);
  });
  it("lets the new note sound even if stopping the old one throws", async () => {
    const { player, sources } = playerFor(HATS_SFZ);
    await player.audition!({ assetId: "hats", midi: 46 });
    sources[0]!.stop = () => {
      throw new Error("already ended");
    };
    const closed = await player.audition!({ assetId: "hats", midi: 42 });
    expect(closed.ok).toBe(true);
  });
});
describe("a choke is a fade and not a cut", () => {
  const rampsIn = (gains: { gain: { events: { type: string; value?: number; time?: number }[] } }[]) =>
    gains.flatMap((node) => node.gain.events.filter((event) => event.type === "linearRampToValueAtTime"));
  it("ramps a gain to zero when a voice is choked", async () => {
    const { player, gains } = playerFor(HATS_SFZ);
    await player.audition!({ assetId: "hats", midi: 46 });
    expect(rampsIn(gains), "the open hat was ramped before anything choked it").toHaveLength(0);
    await player.audition!({ assetId: "hats", midi: 42 });
    const ramps = rampsIn(gains);
    expect(ramps.map((event) => event.value), "the choked voice was stopped without a ramp, which is the click").toContain(0);
  });
  it("schedules the stop after the ramp, not through it", async () => {
    const { player, gains, sources } = playerFor(HATS_SFZ);
    await player.audition!({ assetId: "hats", midi: 46 });
    await player.audition!({ assetId: "hats", midi: 42 });
    const ramp = rampsIn(gains).filter((event) => event.value === 0).pop()!;
    const stops = sources[0]!.stopCalls;
    expect(stops.length).toBeGreaterThan(0);
    const scheduled = stops[stops.length - 1];
    expect(typeof scheduled, "the choke did not schedule a stop time").toBe("number");
    expect(scheduled!).toBeGreaterThan(ramp.time!);
  });
  it("does not fade a voice the file asked to release, because those are two rules", async () => {
    const { player, gains } = playerFor(SUSTAINING_ONLY);
    await player.audition!({ assetId: "hats", midi: 48 });
    player.releaseNote!({ midi: 48 });
    expect(rampsIn(gains), "a released voice was faded, so a key release is being treated as a choke").toHaveLength(0);
  });
});
