import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { EffectsRack } from "../audio/EffectsRack";
import { FakeAudioContext, FakeChannelMergerNode, FakeGainNode, FakeNode, installFakeAudioContext } from "./helpers/fakeAudio";
interface ChorusInternals {
  chorusStereo: FakeGainNode;
  chorusSplitter: FakeNode | null;
  chorusDelayL: FakeNode;
  chorusDelayR: FakeNode;
  chorusWet: FakeGainNode;
  chorusLfoGainL: FakeGainNode | null;
  chorusLfoGainR: FakeGainNode | null;
}
describe("stereo chorus · wet branch", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
  });
  function rack(chorus = true): { ctx: FakeAudioContext; r: EffectsRack; inner: ChorusInternals } {
    const ctx = new FakeAudioContext();
    const r = new EffectsRack(ctx as unknown as BaseAudioContext);
    if (chorus) r.setChorus(true, 0.5, 0.8);
    const inner = r as unknown as ChorusInternals;
    return { ctx, r, inner };
  }
  it("gives each tap its own channel instead of the mono sum", () => {
    const { ctx, r, inner } = rack();
    const splitter = ctx.createdChannelSplitters[0] as FakeNode & { numberOfOutputs: number };
    expect(splitter, "the wet branch was not split").toBeTruthy();
    expect(splitter.numberOfOutputs).toBe(2);
    expect(inner.chorusSplitter).toBe(splitter);
    expect(inner.chorusSplitter!.outgoing).toContainEqual({ node: inner.chorusDelayL, outputIndex: 0, inputIndex: 0 });
    expect(inner.chorusSplitter!.outgoing).toContainEqual({ node: inner.chorusDelayR, outputIndex: 1, inputIndex: 0 });
    expect(inner.chorusDelayR.incoming).not.toContain(inner.chorusStereo.incoming[0]);
    r.destroy();
  });
  it("forces the wet branch to two channels so a mono mix keeps both taps", () => {
    const { r, inner } = rack();
    expect(inner.chorusStereo.channelCount).toBe(2);
    expect(inner.chorusStereo.channelCountMode).toBe("explicit");
    expect(inner.chorusStereo.channelInterpretation).toBe("speakers");
    r.destroy();
  });
  it("merges the taps back on separate inputs", () => {
    const { ctx, r, inner } = rack();
    const merger = ctx.createdChannelMergers.find(
      (m) => (m as unknown as FakeChannelMergerNode).numberOfInputs === 2
    ) as FakeNode | undefined;
    expect(merger).toBeTruthy();
    expect(inner.chorusDelayL.outgoing).toContainEqual({ node: merger!, outputIndex: 0, inputIndex: 0 });
    expect(inner.chorusDelayR.outgoing).toContainEqual({ node: merger!, outputIndex: 0, inputIndex: 1 });
    r.destroy();
  });
  it("modulates the two taps in anti-phase, not together", () => {
    const { r, inner } = rack();
    expect(inner.chorusLfoGainL, "no left modulation depth").toBeTruthy();
    expect(inner.chorusLfoGainR, "no right modulation depth").toBeTruthy();
    const depthL = inner.chorusLfoGainL!.gain.value;
    const depthR = inner.chorusLfoGainR!.gain.value;
    expect(depthL).toBeGreaterThan(0);
    expect(depthR).toBeCloseTo(-depthL, 10);
    r.destroy();
  });
  it("releases both modulation depths when the chorus is switched off", () => {
    const { r, inner } = rack();
    expect(inner.chorusLfoGainL).toBeTruthy();
    r.setChorus(false, 0.5, 0.8);
    expect(inner.chorusLfoGainL).toBeNull();
    expect(inner.chorusLfoGainR).toBeNull();
    r.destroy();
  });
  it("contributes nothing while the chorus is off, so a bypassed rack still renders as before", () => {
    const { r, inner } = rack(false);
    expect(inner.chorusWet.gain.value).toBe(0);
    expect(inner.chorusLfoGainL).toBeNull();
    expect(inner.chorusLfoGainR).toBeNull();
    r.destroy();
  });
});
