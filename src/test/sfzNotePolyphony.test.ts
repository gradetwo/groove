import { describe, expect, it } from "vitest";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import { createArrangementPlayer } from "../audio/playerFromEngine";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
import type { SampleAsset } from "../data/sampleCatalogue";
const asset: Pick<SampleAsset, "assetId" | "sfz"> = {
  assetId: "kit",
  sfz: { url: "https://example.test/kit.sfz", path: "kit.sfz" },
};
const regionWith = (opcode?: number) =>
  `<region> sample=kick.wav lokey=36 hikey=36 pitch_keycenter=36 loop_mode=one_shot${opcode === undefined ? "" : ` note_polyphony=${opcode}`}`;
function playerFor(sfz: string) {
  const context = new FakeAudioContext();
  const player = createArrangementPlayer({
    engine: { audioContext: context as never, musicDestination: context.createGain() as never },
    loadCatalogue: async () => ({ assets: [asset as SampleAsset] }),
    decode: async () => new FakeAudioBuffer(1, 48000, 48000) as unknown as AudioBuffer,
    fetchSfzText: async () => sfz,
  });
  return { player, sources: context.createdBufferSources };
}
describe("note_polyphony", () => {
  it("is read from the file, and a nonsense value is no cap rather than a cap of zero", () => {
    expect(resolveInstrumentNote(asset, regionWith(3), 36).note?.notePolyphony).toBe(3);
    expect(resolveInstrumentNote(asset, regionWith(), 36).note?.notePolyphony).toBeUndefined();
    expect(resolveInstrumentNote(asset, regionWith(0), 36).note?.notePolyphony).toBeUndefined();
  });
  it("refuses the note that arrives while the cap is reached, and starts nothing", async () => {
    const { player, sources } = playerFor(regionWith(1));
    const first = await player.audition!({ assetId: "kit", midi: 36 });
    expect(first.ok).toBe(true);
    const second = await player.audition!({ assetId: "kit", midi: 36 });
    expect(second.ok).toBe(false);
    expect(second.ok === false && second.reason).toContain("note_polyphony");
    expect(sources).toHaveLength(1);
  });
  it("allows exactly the number the file asks for", async () => {
    const { player, sources } = playerFor(regionWith(3));
    for (let i = 0; i < 3; i += 1) expect((await player.audition!({ assetId: "kit", midi: 36 })).ok).toBe(true);
    expect((await player.audition!({ assetId: "kit", midi: 36 })).ok).toBe(false);
    expect(sources).toHaveLength(3);
  });
  it("lets a new note through once a voice has finished, because a hit that ended is not polyphony", async () => {
    const { player, sources } = playerFor(regionWith(1));
    expect((await player.audition!({ assetId: "kit", midi: 36 })).ok).toBe(true);
    expect((await player.audition!({ assetId: "kit", midi: 36 })).ok).toBe(false);
    sources[0]!.finish();
    expect((await player.audition!({ assetId: "kit", midi: 36 })).ok).toBe(true);
    expect(sources).toHaveLength(2);
  });
  it("still caps at eight when the file says nothing", async () => {
    const { player, sources } = playerFor(regionWith());
    for (let i = 0; i < 8; i += 1) expect((await player.audition!({ assetId: "kit", midi: 36 })).ok).toBe(true);
    expect((await player.audition!({ assetId: "kit", midi: 36 })).ok).toBe(false);
    expect(sources).toHaveLength(8);
  });
  it("counts each note separately, so a cap on one note cannot silence another", async () => {
    const twoNotes = `<region> sample=kick.wav lokey=36 hikey=36 pitch_keycenter=36 loop_mode=one_shot note_polyphony=1\n<region> sample=snare.wav lokey=38 hikey=38 pitch_keycenter=38 loop_mode=one_shot note_polyphony=1`;
    const { player } = playerFor(twoNotes);
    expect((await player.audition!({ assetId: "kit", midi: 36 })).ok).toBe(true);
    expect((await player.audition!({ assetId: "kit", midi: 38 })).ok).toBe(true);
  });
});
