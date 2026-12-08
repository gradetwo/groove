import { samplerReleaseSeconds, startSamplerNote } from "./samplerVoice";
import { createLegatoVoiceLedger, type LegatoVoiceLedger, type LegatoVoiceReading } from "./legatoVoices";
import type { OfflineAudioLaneEvent, OfflineAudioLaneSink } from "./offlineAudioLanes";
export interface OfflineSamplerSinkInput { context: BaseAudioContext; destination: AudioNode; ledger?: LegatoVoiceLedger; }
export interface OfflineSamplerSink extends OfflineAudioLaneSink { legatoReading(): LegatoVoiceReading; }
export function createOfflineSamplerSink(input: OfflineSamplerSinkInput): OfflineSamplerSink {
  const { context: ctx, destination } = input;
  const laneLedger = input.ledger ?? createLegatoVoiceLedger();
  return {
    start(buffer: AudioBuffer, event: OfflineAudioLaneEvent, ratio: number, note): void {
      const seconds = event.seconds ?? buffer.duration;
      const recordingSeconds = buffer.duration / (Number.isFinite(ratio) && ratio > 0 ? ratio : 1);
      const startVoice = () =>
        startSamplerNote({
          context: ctx,
          destination,
          buffer,
          ratio,
          whenSeconds: Math.max(0, event.atSeconds),
          seconds,
          ...(samplerReleaseSeconds(seconds, recordingSeconds) === undefined
            ? {}
            : { releaseSeconds: samplerReleaseSeconds(seconds, recordingSeconds)! }),
          ...(note?.loopMode === undefined ? {} : { loopMode: note.loopMode }),
          ...(note?.loopStartFrames === undefined ? {} : { loopStartFrames: note.loopStartFrames }),
          ...(note?.loopEndFrames === undefined ? {} : { loopEndFrames: note.loopEndFrames }),
          ...(event.gainDb === 0 ? {} : { gainDb: event.gainDb }),
          ...(event.pan === undefined ? {} : { pan: event.pan }),
        });
      if (event.pitch === undefined) {
        startVoice();
        return;
      }
      laneLedger.play({
        trackIndex: event.trackIndex,
        name: event.name,
        rank: event.voiceRank ?? 0,
        pitch: event.pitch,
        atSeconds: Math.max(0, event.atSeconds),
        ...(event.seconds === undefined ? {} : { seconds: event.seconds }),
        ratio,
        recordingSeconds: buffer.duration,
        ...(event.legato === undefined ? {} : { join: event.legato }),
        start: startVoice,
      });
    },
    legatoReading: () => laneLedger.reading(),
  };
}
