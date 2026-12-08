import { describe, expect, it } from "vitest";
import { planSamplerSteps, scheduleSamplerSteps, type SamplerStepInput } from "../audio/samplerSteps";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
import type { SampleLoader } from "../audio/sampleLoader";
import type { SequencerTrack } from "../types/genre";
const SAMPLE_RATE = 44100;
function sampleBuffer(frames = 44100): FakeAudioBuffer {
  const buffer = new FakeAudioBuffer(1, frames, SAMPLE_RATE);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.cos((2 * Math.PI * i) / 64);
  return buffer;
}
function fakeLoader(): { loader: SampleLoader; notes: Array<{ assetId: string; pitch: number }> } {
  const notes: Array<{ assetId: string; pitch: number }> = [];
  const loader = {
    async loadNote(assetId: string, pitch: number) {
      notes.push({ assetId, pitch });
      return { buffer: sampleBuffer() as unknown as AudioBuffer, ratio: 1, samplePath: `${assetId}/${pitch}.wav` };
    },
  } as unknown as SampleLoader;
  return { loader, notes };
}
function samplerLane(notes: Array<{ step: number; pitch: number; gate?: number }>, length = 16): SequencerTrack {
  const steps = new Array<number>(length).fill(0);
  const pitch = new Array<number | null>(length).fill(null);
  const gate = new Array<number>(length).fill(0);
  for (const note of notes) {
    steps[note.step] = 1;
    pitch[note.step] = note.pitch;
    if (note.gate !== undefined) gate[note.step] = note.gate;
  }
  return { track_id: "audio", laneId: "sampler-1", name: "Bassoon", instrument: "sampler", steps, pitch, gate, sample: { assetId: "vsco2ce:BassoonStac" } } as unknown as SequencerTrack;
}
async function schedule(lane: SequencerTrack): Promise<{ context: FakeAudioContext; started: Array<{ when: number; offset: number; duration?: number }> }> {
  const context = new FakeAudioContext();
  const { loader } = fakeLoader();
  const input: SamplerStepInput = { context: context as unknown as BaseAudioContext, destination: context.createGain() as unknown as AudioNode, loader, bpm: 120 };
  const events = planSamplerSteps([{ sourceTrackId: "t1", lane }]);
  await scheduleSamplerSteps(events, input);
  return { context, started: context.createdBufferSources.map((source) => source.started[0]!) };
}
describe("scheduling a sampler lane's steps in the browser", () => {
  it("ends each note at the lane's own gate, so a played note does not ring until the tab closes", async () => {
    const { started } = await schedule(samplerLane([{ step: 0, pitch: 60, gate: 4 }]));
    expect(started).toEqual([{ when: 0, offset: 0 }]);
  });
  it("falls back to the engine's own 0.8-step length when the lane states no gate", async () => {
    const events = planSamplerSteps([{ sourceTrackId: "t1", lane: samplerLane([{ step: 0, pitch: 60 }]) }]);
    expect(events[0]!.gateSteps).toBeCloseTo(0.8, 6);
    const { started } = await schedule(samplerLane([{ step: 0, pitch: 60 }]));
    expect(started[0]!.when).toBeCloseTo(0, 6);
    expect(started[0]!.duration, "released, so no scheduled stop").toBeUndefined();
  });
  it("keeps repeated notes on consecutive steps separate, because a step grid cannot tie a note", async () => {
    const lane = samplerLane([{ step: 0, pitch: 60, gate: 1 }, { step: 1, pitch: 60, gate: 1 }, { step: 2, pitch: 60, gate: 1 }]);
    const events = planSamplerSteps([{ sourceTrackId: "t1", lane }]);
    expect(events.map((event) => event.step)).toEqual([0, 1, 2]);
    const { context, started } = await schedule(lane);
    expect(context.createdBufferSources).toHaveLength(3);
    expect(started.map((entry) => entry.when)).toEqual([0, 0.125, 0.25]);
    expect(started.map((entry) => entry.duration)).toEqual([undefined, undefined, undefined]);
  });
});
