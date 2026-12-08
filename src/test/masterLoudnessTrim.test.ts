import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { AudioEngine } from "../audio/AudioEngine";
import { MASTER_BUS_COMP_RATIO, MASTER_BUS_COMP_ATTACK_SEC, MASTER_BUS_COMP_RELEASE_SEC } from "../audio/masterGraph";
import { GENRES_MAP } from "../data/genres";
import { GENRE_MIX, LOUDNESS_TRIM_MAX_DB, LOUDNESS_TRIM_MIN_DB } from "../data/genreMix";
import { FakeGainNode, installFakeAudioContext } from "./helpers/fakeAudio";
describe("master loudness trim", () => {
  let restoreContext: () => void;
  beforeEach(() => {
    localStorage.clear();
    restoreContext = installFakeAudioContext();
  });
  afterEach(() => {
    restoreContext();
    localStorage.clear();
  });
  it("keeps the trim as the last linear stage before the limiter", () => {
    const engine = new AudioEngine();
    const internals = (engine as unknown as { masterGraph: unknown }).masterGraph as { masterGain: any; loudnessTrimGain: any; fxRack: { inputNode: any; outputNode: any }; limiter: { input: { incoming: any[] } }; };
    expect(internals.loudnessTrimGain).toBeTruthy();
    expect(internals.fxRack.inputNode.incoming.length).toBe(1);
    expect(internals.fxRack.inputNode.incoming[0].type).toBe("highpass");
    expect(internals.loudnessTrimGain.incoming).toContain(internals.fxRack.outputNode);
    expect(internals.limiter.input.incoming.length).toBe(1);
    const beforeLimiter = internals.limiter.input.incoming[0];
    expect(beforeLimiter).not.toBe(internals.loudnessTrimGain);
    expect(beforeLimiter.threshold).toBeDefined();
    expect(beforeLimiter.ratio.value).toBe(MASTER_BUS_COMP_RATIO);
    expect(beforeLimiter.attack.value).toBe(MASTER_BUS_COMP_ATTACK_SEC);
    expect(beforeLimiter.release.value).toBe(MASTER_BUS_COMP_RELEASE_SEC);
    expect(internals.loudnessTrimGain).not.toBe(internals.masterGain);
  });
  it("derives the trim from the loaded pattern's genre", () => {
    const engine = new AudioEngine();
    expect(engine.getLoudnessTrimDb()).toBe(0);
    const genre = GENRES_MAP["chicago-house"];
    engine.setPattern(genre.sequencer_pattern);
    expect(engine.getLoudnessTrimDb()).toBe(GENRE_MIX["chicago-house"].loudnessTrimDb);
    expect(engine.getLoudnessTrimGain()).toBeCloseTo(Math.pow(10, GENRE_MIX["chicago-house"].loudnessTrimDb / 20), 10);
    const [loudGenreId, loudEntry] =
      Object.entries(GENRE_MIX).find(([, mix]) => Math.abs(mix.loudnessTrimDb) >= 0.5) ?? [];
    expect(loudGenreId, "no genre has a non-trivial trim — re-run the measurement").toBeTruthy();
    engine.setPattern(GENRES_MAP[loudGenreId!].sequencer_pattern);
    expect(engine.getLoudnessTrimDb()).toBe(loudEntry!.loudnessTrimDb);
    expect(Math.abs(engine.getLoudnessTrimDb())).toBeGreaterThanOrEqual(0.5);
    engine.setPattern(GENRES_MAP["punk-rock"].sequencer_pattern);
    expect(engine.getLoudnessTrimDb()).toBe(GENRE_MIX["punk-rock"].loudnessTrimDb);
  });
  it("uses 0 dB for custom and unknown genres", () => {
    const engine = new AudioEngine();
    const custom = { ...GENRES_MAP["chicago-house"].sequencer_pattern, genre_id: "custom-loudness" };
    engine.setPattern(custom);
    expect(engine.getLoudnessTrimDb()).toBe(0);
    engine.setPattern({ ...custom, genre_id: "sync_chicago-house_punk-rock" });
    expect(engine.getLoudnessTrimDb()).toBe(0);
  });
  it("accepts an explicit override and returns to automatic mode on null", () => {
    const engine = new AudioEngine();
    const genre = GENRES_MAP["chicago-house"];
    engine.setPattern(genre.sequencer_pattern);
    engine.setLoudnessTrimDb(-3.5);
    expect(engine.getLoudnessTrimDb()).toBe(-3.5);
    engine.setPattern(genre.sequencer_pattern);
    expect(engine.getLoudnessTrimDb()).toBe(-3.5);
    engine.setLoudnessTrimDb(null);
    expect(engine.getLoudnessTrimDb()).toBe(GENRE_MIX["chicago-house"].loudnessTrimDb);
  });
  it("clamps to the measured range", () => {
    const engine = new AudioEngine();
    engine.setLoudnessTrimDb(99);
    expect(engine.getLoudnessTrimDb()).toBe(LOUDNESS_TRIM_MAX_DB);
    engine.setLoudnessTrimDb(-99);
    expect(engine.getLoudnessTrimDb()).toBe(LOUDNESS_TRIM_MIN_DB);
  });
  it("never disturbs the master fader or the hearing-protection clamp", () => {
    const engine = new AudioEngine();
    const internals = (engine as unknown as { masterGraph: unknown }).masterGraph as { masterGain: FakeGainNode; loudnessTrimGain: FakeGainNode; };
    engine.setHearingProtection(true);
    engine.setMaxVolumeLimit(0.85);
    engine.setMasterVolume(0.8);
    engine.setLoudnessTrimDb(6);
    expect(engine.getMasterVolume()).toBe(0.8);
    expect(engine.getEffectiveMasterVolume()).toBe(0.8);
    expect(internals.masterGain.gain.value).toBeCloseTo(0.8, 6);
    expect(internals.loudnessTrimGain.gain.value).toBeCloseTo(Math.pow(10, 6 / 20), 6);
    engine.setMasterVolume(1.0);
    expect(engine.getEffectiveMasterVolume()).toBe(0.85);
    expect(engine.getLoudnessTrimDb()).toBe(6);
    expect(internals.masterGain.gain.value).toBeCloseTo(0.85, 6);
    expect(internals.loudnessTrimGain.gain.value).toBeCloseTo(Math.pow(10, 6 / 20), 6);
    engine.setHearingProtection(false);
    expect(engine.getEffectiveMasterVolume()).toBe(1.0);
    expect(engine.getLoudnessTrimDb()).toBe(6);
    expect(internals.masterGain.gain.value).toBeCloseTo(1.0, 6);
  });
});
