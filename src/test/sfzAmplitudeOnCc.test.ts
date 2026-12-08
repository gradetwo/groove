import { describe, expect, it } from "vitest";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import { createArrangementPlayer } from "../audio/playerFromEngine";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
import type { SampleAsset } from "../data/sampleCatalogue";
const asset: Pick<SampleAsset, "assetId" | "sfz"> = {
  assetId: "kit",
  sfz: { url: "https://example.test/kit.sfz", path: "kit.sfz" },
};
const region = (opcode?: string, ccSet?: number) =>
  `${ccSet === undefined ? "" : `<control>\nset_cc1=${ccSet}\n`}<region> sample=kick.wav lokey=36 hikey=36 pitch_keycenter=36 loop_mode=one_shot${opcode ? ` ${opcode}` : ""}`;
function playerFor(sfz: string) {
  const context = new FakeAudioContext();
  const player = createArrangementPlayer({
    engine: { audioContext: context as never, musicDestination: context.createGain() as never },
    loadCatalogue: async () => ({ assets: [asset as SampleAsset] }),
    decode: async () => new FakeAudioBuffer(1, 48000, 48000) as unknown as AudioBuffer,
    fetchSfzText: async () => sfz,
  });
  return { player, gains: context.createdGains };
}
describe("amplitude_onccN", () => {
  it("scales linearly with the controller, as the measurement says", () => {
    const identity = resolveInstrumentNote(asset, region("amplitude_oncc1=100", 127), 36).note?.gainScale;
    expect(identity === undefined || Math.abs(identity - 1) < 1e-9).toBe(true);
    expect(resolveInstrumentNote(asset, region("amplitude_oncc1=100", 64), 36).note?.gainScale).toBeCloseTo(64 / 127, 6);
    expect(resolveInstrumentNote(asset, region("amplitude_oncc1=100", 32), 36).note?.gainScale).toBeCloseTo(32 / 127, 6);
  });
  it("treats the opcode's number as a percentage of the controller's own scale", () => {
    expect(resolveInstrumentNote(asset, region("amplitude_oncc1=50", 127), 36).note?.gainScale).toBeCloseTo(0.5, 6);
    expect(resolveInstrumentNote(asset, region("amplitude_oncc1=200", 127), 36).note?.gainScale).toBeCloseTo(2, 6);
  });
  it("is silence when the controller was never set, which is what zero means", () => {
    expect(resolveInstrumentNote(asset, region("amplitude_oncc1=100"), 36).note?.gainScale).toBe(0);
  });
  it("multiplies several controllers rather than taking the last one", () => {
    const many = `<control>\nset_cc101=127\nset_cc103=64\n<region> sample=kick.wav lokey=36 hikey=36 pitch_keycenter=36 amplitude_oncc101=50 amplitude_oncc103=100`;
    expect(resolveInstrumentNote(asset, many, 36).note?.gainScale).toBeCloseTo(0.5 * (64 / 127), 6);
  });
  it("leaves a note with no such opcode exactly as it was", () => {
    expect(resolveInstrumentNote(asset, region(undefined, 64), 36).note?.gainScale).toBeUndefined();
  });
  it("turns the scale into the decibels the voice actually gets", async () => {
    const { player, gains } = playerFor(region("amplitude_oncc1=100", 64));
    await player.audition!({ assetId: "kit", midi: 36, gainDb: -3 });
    const voiceGain = gains[gains.length - 1]!;
    expect(voiceGain.gain.value).toBeCloseTo(Math.pow(10, (-3 - 5.95) / 20), 3);
  });
  it("starts an unaffected note at exactly the track's own gain", async () => {
    const { player, gains } = playerFor(region(undefined, 127));
    await player.audition!({ assetId: "kit", midi: 36, gainDb: -3 });
    expect(gains[gains.length - 1]!.gain.value).toBeCloseTo(Math.pow(10, -3 / 20), 6);
  });
});
