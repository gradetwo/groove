import { describe, expect, it } from "vitest";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import { parseSfz } from "../audio/sfz/parse";
import { playbackForNote } from "../audio/sfz/regionPlayback";
const instrument = (extra: Record<string, unknown> = {}) => ({ assetId: "piano", sfz: { url: "/samples/piano.sfz" }, ...extra });
const SFZ = `
<region> sample=low.wav lokey=0 hikey=47 pitch_keycenter=40
<region> sample=mid.wav lokey=48 hikey=71 pitch_keycenter=60
<region> sample=high.wav lokey=72 hikey=127 pitch_keycenter=84 tune=100
`;
describe("resolveInstrumentNote", () => {
  it("refuses an entry that is not an instrument, without touching anything else", () => {
    const plain = { assetId: "riser-01" };
    const result = resolveInstrumentNote(plain, SFZ, 60);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('sample "riser-01" is not an instrument (it has no sfz)');
    expect(result.regions).toEqual([]);
    expect(plain).toEqual({ assetId: "riser-01" });
  });
  it("returns exactly what playbackForNote returns — the arithmetic stays in one place", () => {
    const regions = parseSfz(SFZ);
    for (const note of [40, 52, 60, 72, 90]) {
      const expected = playbackForNote(regions, note)!;
      const resolved = resolveInstrumentNote(instrument(), SFZ, note);
      expect(resolved.ok, `note ${note} should resolve`).toBe(true);
      expect(resolved.note).toEqual({ samplePath: expected.sample, rootKey: expected.rootKey, ratio: expected.ratio, seqPosition: expected.seqPosition });
    }
    expect(resolveInstrumentNote(instrument(), SFZ, 52).note!.ratio).not.toBeCloseTo(1, 3);
    expect(resolveInstrumentNote(instrument(), SFZ, 72).note!.ratio).not.toBeCloseTo(1, 3);
  });
  it("explains an uncovered note instead of picking the nearest sample", () => {
    const narrow = "<region> sample=only.wav lokey=60 hikey=64 pitch_keycenter=60";
    const result = resolveInstrumentNote(instrument(), narrow, 70);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("note 70 has no playback: the file's regions cover keys 60–64");
    expect(result.note).toBeUndefined();
    expect(result.regions).toHaveLength(1);
  });
  it("cycles round robins in file order through the same picker", () => {
    const rr = `
<region> sample=rr1.wav pitch_keycenter=60 seq_length=2 seq_position=1
<region> sample=rr2.wav pitch_keycenter=60 seq_length=2 seq_position=2
`;
    const paths = [0, 1, 2, 3].map((nth) => resolveInstrumentNote(instrument(), rr, 60, { nth }).note!.samplePath);
    expect(paths).toEqual(["rr1.wav", "rr2.wav", "rr1.wav", "rr2.wav"]);
  });
  it("treats empty or region-less SFZ text as an error rather than as silence", () => {
    const empty = resolveInstrumentNote(instrument(), "   ", 60);
    expect(empty.ok).toBe(false);
    expect(empty.reason).toBe('instrument "piano" has empty SFZ text');
    const headerOnly = resolveInstrumentNote(instrument(), "<control> default_path=samples", 60);
    expect(headerOnly.ok).toBe(false);
    expect(headerOnly.reason).toBe('instrument "piano" defines no regions');
    const byVelocity = resolveInstrumentNote(instrument(), "<region> sample=x.wav lovel=100 hivel=127", 60, { velocity: 10 });
    expect(byVelocity.ok).toBe(false);
    expect(byVelocity.reason).toMatch(/no playback/);
  });
});
describe("sampleAssetForPath", () => {
  it("resolves the path against the program file, not the library root", async () => {
    const { sampleAssetForPath } = await import("../audio/sfz/instrument");
    const asset = sampleAssetForPath("../Samples/kickmic/snare/x.flac", {
      programUrl: "https://raw.githubusercontent.com/sfzinstruments/virtuosity_drums/9f04cf9a7345/Programs/01-basic-kit.sfz",
      programFallbackUrl: "https://r2mirror.groove.wangda.today/virtuosity-drums/Programs/01-basic-kit.sfz",
    });
    expect(asset.url).toBe("https://raw.githubusercontent.com/sfzinstruments/virtuosity_drums/9f04cf9a7345/Samples/kickmic/snare/x.flac");
    expect(asset.fallbackUrl).toBe("https://r2mirror.groove.wangda.today/virtuosity-drums/Samples/kickmic/snare/x.flac");
    expect(asset.assetId).toBe("../Samples/kickmic/snare/x.flac");
  });
  it("omits the fallback when there is no mirror address, rather than inventing one", async () => {
    const { sampleAssetForPath } = await import("../audio/sfz/instrument");
    const asset = sampleAssetForPath("Samples/a.flac", { programUrl: "https://host/lib/Programs/k.sfz" });
    expect(asset.url).toBe("https://host/lib/Programs/Samples/a.flac");
    expect(asset.fallbackUrl).toBeUndefined();
  });
  it("leaves out a region the file's own controller values gate off", () => {
    const gated = `
<control>
set_cc1=0
<region> sample=low.wav lokey=0 hikey=127 pitch_keycenter=60 locc1=64
`;
    const result = resolveInstrumentNote(instrument(), gated, 60);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/none of them sound at the controller values/);
  });
  it("plays that same region once the file's defaults turn the controller on", () => {
    const enabled = `
<control>
set_cc1=127
<region> sample=low.wav lokey=0 hikey=127 pitch_keycenter=60 locc1=64
`;
    const result = resolveInstrumentNote(instrument(), enabled, 60);
    expect(result.ok).toBe(true);
    expect(result.note?.samplePath).toBe("low.wav");
  });
  it("still reports the file's regions when every one of them is gated off, so the file can be inspected", () => {
    const gated = "<region> sample=a.wav pitch_keycenter=60 locc1=64\n<region> sample=b.wav pitch_keycenter=60 locc2=1\n";
    const result = resolveInstrumentNote(instrument(), gated, 60);
    expect(result.ok).toBe(false);
    expect(result.regions.map((region) => region.sample)).toEqual(["a.wav", "b.wav"]);
  });
});
