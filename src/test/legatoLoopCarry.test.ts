import { describe, expect, it } from "vitest";
import { createLegatoVoiceLedger, type LegatoVoiceRequest } from "../audio/legatoVoices";
import { DEFAULT_SAMPLER_RELEASE_SECONDS, startSamplerNote, type SamplerVoice } from "../audio/samplerVoice";
import { FakeAudioBuffer, FakeBufferSourceNode, FakeGainNode, FakeOfflineAudioContext } from "./helpers/fakeAudio";
const RATE = 44100;
const RECORDING_SECONDS = 2;
const FRAMES = RECORDING_SECONDS * RATE;
function tone(): AudioBuffer {
  const fake = new FakeAudioBuffer(1, FRAMES, RATE);
  const data = fake.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / RATE);
  return fake as unknown as AudioBuffer;
}
const joinFrom = (fromPitch: number, fromSeconds: number) => ({ rank: 0, fromPitch, fromSeconds, overlapSeconds: 0.25, because: "the bow has not stopped" });
function chain(options: { loop: boolean; noteSeconds: number; notes: Array<{ pitch: number; atSeconds: number }> }) {
  const context = new FakeOfflineAudioContext(1, Math.round(8 * RATE), RATE);
  const ledger = createLegatoVoiceLedger();
  const voices: SamplerVoice[] = [];
  for (const [index, note] of options.notes.entries()) {
    const buffer = tone();
    const request: LegatoVoiceRequest = {
      trackIndex: 0,
      name: "bowed",
      rank: 0,
      pitch: note.pitch,
      atSeconds: note.atSeconds,
      seconds: options.noteSeconds,
      ratio: 1,
      recordingSeconds: RECORDING_SECONDS,
      ...(index === 0 ? {} : { join: joinFrom(options.notes[index - 1]!.pitch, options.notes[index - 1]!.atSeconds) }),
      start: () =>
        startSamplerNote({
          context: context as never,
          destination: context.createGain() as never,
          buffer,
          ratio: 1,
          whenSeconds: note.atSeconds,
          seconds: options.noteSeconds,
          ...(options.noteSeconds < RECORDING_SECONDS ? { releaseSeconds: DEFAULT_SAMPLER_RELEASE_SECONDS } : {}),
          ...(options.loop ? { loopMode: "loop_continuous" as const, loopStartFrames: 1000, loopEndFrames: 40000 } : {}),
        }),
    };
    voices.push(ledger.play(request));
  }
  return { ledger, voices, context };
}
describe("the ruling: a looping recording has no end to run out of", () => {
  it("⭐ carries a looping voice through a note longer than its recording, every time", () => {
    const { ledger, voices, context } = chain({ loop: true, noteSeconds: 4.25, notes: [{ pitch: 57, atSeconds: 0 }, { pitch: 58, atSeconds: 4 }, { pitch: 60, atSeconds: 8 }].slice(0, 2) });
    const reading = ledger.reading();
    expect(reading.joins).toBe(1);
    expect(reading.refusals).toEqual([]);
    expect(voices.every((voice) => voice.looping)).toBe(true);
    expect(context.createdBufferSources).toHaveLength(1);
  });
  it("⭐ and it is the voice's own looping flag doing it, not a wish", () => {
    const { ledger } = chain({ loop: true, noteSeconds: 0.5, notes: [{ pitch: 57, atSeconds: 0 }, { pitch: 58, atSeconds: 0.25 }] });
    expect(ledger.reading().joins).toBe(1);
  });
  it("still refuses a one-shot voice with the same reason, when the recording really would run out", () => {
    const { ledger } = chain({ loop: false, noteSeconds: 1.5, notes: [{ pitch: 57, atSeconds: 0 }, { pitch: 58, atSeconds: 1 }] });
    const reading = ledger.reading();
    expect(reading.joins).toBe(0);
    expect(reading.refusals).toHaveLength(1);
    expect(reading.refusals[0]!.reason).toBe("recording-would-run-out");
    expect(reading.refusals[0]!.because).toContain("would need 1.5 s");
    expect(reading.refusals[0]!.because).toContain("only 0.944 s is left");
  });
  it("carries a one-shot voice that does fit, so the refusal is about the recording and not about looping", () => {
    const { ledger } = chain({ loop: false, noteSeconds: 0.75, notes: [{ pitch: 57, atSeconds: 0 }, { pitch: 58, atSeconds: 0.5 }] });
    expect(ledger.reading().joins).toBe(1);
    expect(ledger.reading().refusals).toEqual([]);
  });
  it("gives the carried looping voice a release at its own end rather than a hard cut", () => {
    const { context } = chain({ loop: true, noteSeconds: 4.25, notes: [{ pitch: 57, atSeconds: 0 }, { pitch: 58, atSeconds: 4 }] });
    const source = context.createdBufferSources[0] as unknown as FakeBufferSourceNode;
    const gain = source.outgoing[0]!.node as unknown as FakeGainNode;
    expect(gain.gain.events.some((event) => event.type === "linearRampToValueAtTime" && event.value === 0)).toBe(true);
    expect(source.stopCalls).toContain(8.25 + 0.005);
  });
});
