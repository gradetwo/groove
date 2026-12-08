import type { DecodedSample, SampleLoader } from "./sampleLoader";
import { createSampleLoader } from "./sampleLoader";
import type { SampleSink } from "./audioLaneScheduler";
import { samplerReleaseSeconds, startSamplerNote } from "./samplerVoice";
import { createLegatoVoiceLedger, type LegatoVoiceLedger } from "./legatoVoices";
import type { SampleAsset } from "../data/sampleCatalogue";
import { transportNote, type TransportProbe } from "./transportDiagnostic";
import { readWaveSustainLoop } from "./wavLoop";
export function browserSampleDecoder(context: BaseAudioContext, probe?: TransportProbe): (asset: SampleAsset) => Promise<DecodedSample> {
  const decodeAddress = async (url: string): Promise<DecodedSample> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    const waveLoop = readWaveSustainLoop(new Uint8Array(bytes));
    const buffer = await context.decodeAudioData(bytes);
    return waveLoop ? { buffer, waveLoop } : { buffer };
  };
  return async (asset: SampleAsset): Promise<DecodedSample> => {
    if (!asset.url) {
      throw new Error(`sample "${asset.assetId}" has no url, so there are no bytes to decode`);
    }
    const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
    let primaryError: unknown;
    try {
      return await decodeAddress(asset.url);
    } catch (error) {
      primaryError = error;
    }
    if (!asset.fallbackUrl) {
      throw new Error(`sample "${asset.assetId}" could not be fetched from ${asset.url} (${reason(primaryError)})`);
    }
    try {
      return await decodeAddress(asset.fallbackUrl);
    } catch (fallbackError) {
      const notes = [await transportNote(asset.url, probe), await transportNote(asset.fallbackUrl, probe)];
      throw new Error(
        `sample "${asset.assetId}": neither address served the bytes — source ${asset.url} (${reason(primaryError)})${notes[0] ?? ""}, ` +
          `mirror ${asset.fallbackUrl} (${reason(fallbackError)})${notes[1] ?? ""}`
      );
    }
  };
}
export function browserBytesDecoder(context: BaseAudioContext): (asset: SampleAsset, bytes: ArrayBuffer) => Promise<DecodedSample> {
  return async (asset: SampleAsset, bytes: ArrayBuffer): Promise<DecodedSample> => {
    const waveLoop = readWaveSustainLoop(new Uint8Array(bytes));
    const buffer = await context.decodeAudioData(bytes);
    void asset;
    return waveLoop ? { buffer, waveLoop } : { buffer };
  };
}
export function browserSampleSink(context: BaseAudioContext, destination: AudioNode, ledger?: LegatoVoiceLedger): SampleSink {
  const laneLedger = ledger ?? createLegatoVoiceLedger();
  return {
    start(buffer: AudioBuffer, whenSeconds: number, gainDb: number, event, note): void {
      if (typeof event.pitch === "number" && event.pitch > 0) {
        const ratio = note?.ratio ?? 1;
        const seconds = event.seconds;
        const recordingSeconds = buffer.duration / (Number.isFinite(ratio) && ratio > 0 ? ratio : 1);
        const startVoice = () =>
          startSamplerNote({
            context,
            destination,
            buffer,
            ratio,
            whenSeconds,
            ...(seconds === undefined ? {} : { seconds }),
            ...(samplerReleaseSeconds(seconds, recordingSeconds) === undefined
              ? {}
              : { releaseSeconds: samplerReleaseSeconds(seconds, recordingSeconds)! }),
            ...(note?.loopMode === undefined ? {} : { loopMode: note.loopMode }),
            ...(note?.loopStartFrames === undefined ? {} : { loopStartFrames: note.loopStartFrames }),
            ...(note?.loopEndFrames === undefined ? {} : { loopEndFrames: note.loopEndFrames }),
            ...(gainDb === 0 ? {} : { gainDb }),
            ...(event.pan === undefined ? {} : { pan: event.pan }),
          });
        laneLedger.play({
          trackIndex: event.trackIndex ?? 0,
          name: event.name,
          rank: event.voiceRank ?? 0,
          pitch: event.pitch,
          atSeconds: whenSeconds,
          ...(seconds === undefined ? {} : { seconds }),
          ratio,
          recordingSeconds: buffer.duration,
          ...(event.legato === undefined ? {} : { join: event.legato }),
          start: startVoice,
        });
        return;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      const gain = context.createGain();
      gain.gain.value = Math.pow(10, gainDb / 20);
      source.connect(gain).connect(destination);
      source.start(whenSeconds);
    },
  };
}
export function browserSampleLoader(
  context: BaseAudioContext,
  catalogue?: readonly SampleAsset[]
): SampleLoader {
  return createSampleLoader(browserSampleDecoder(context), catalogue);
}
