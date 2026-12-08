import type { SamplerVoice } from "./samplerVoice";
import { DEFAULT_SAMPLER_RELEASE_SECONDS } from "./samplerVoice";
import { shiftedRatio } from "./sfz/regionPlayback";
import type { LegatoJoinMark } from "./legatoJoin";
export type LegatoVoiceRefusal = "recording-would-run-out" | "voice-cannot-be-extended" | "no-sounding-voice";
export interface LegatoVoiceRefusalEntry {
  reason: LegatoVoiceRefusal;
  trackIndex: number;
  name: string;
  atSeconds: number;
  pitch: number;
  fromPitch?: number;
  because: string;
}
export interface LegatoVoiceReading { joins: number; refusals: LegatoVoiceRefusalEntry[]; }
export interface LegatoVoiceRequest {
  trackIndex: number;
  name: string;
  rank: number;
  pitch: number;
  atSeconds: number;
  seconds?: number;
  ratio: number;
  recordingSeconds: number;
  join?: LegatoJoinMark;
  start: () => SamplerVoice;
}
export interface LegatoVoiceLedger { play(request: LegatoVoiceRequest): SamplerVoice; reading(): LegatoVoiceReading; }
interface HeldVoice { voice: SamplerVoice; pitch: number; ratio: number; sinceSeconds: number; consumedSeconds: number; }
const CARRY_EPSILON_SECONDS = 1e-6;
export interface LegatoVoiceLedgerOptions { releaseSeconds?: number; }
export function createLegatoVoiceLedger(options: LegatoVoiceLedgerOptions = {}): LegatoVoiceLedger {
  const releaseSeconds = options.releaseSeconds ?? DEFAULT_SAMPLER_RELEASE_SECONDS;
  const held = new Map<string, HeldVoice>();
  const reading: LegatoVoiceReading = { joins: 0, refusals: [] };
  const keyOf = (request: Pick<LegatoVoiceRequest, "trackIndex" | "rank">) => `${request.trackIndex}:${request.rank}`;
  const refuse = (
    request: LegatoVoiceRequest,
    reason: LegatoVoiceRefusal,
    because: string,
    sounding: HeldVoice | undefined
  ): void => {
    reading.refusals.push({ reason, trackIndex: request.trackIndex, name: request.name, atSeconds: request.atSeconds, pitch: request.pitch, ...(sounding ? { fromPitch: sounding.pitch } : {}), because });
  };
  return {
    play(request) {
      const key = keyOf(request);
      const sounding = held.get(key);
      const join = request.join;
      if (join !== undefined) {
        if (!sounding || sounding.voice.ended) {
          refuse(request, "no-sounding-voice", "the voice this note would have been handed is not sounding", sounding);
        } else if (sounding.pitch !== join.fromPitch) {
          refuse(
            request,
            "no-sounding-voice",
            `the voice on this line is sounding ${sounding.pitch}, not ${join.fromPitch}, so the handover would carry the wrong note`,
            sounding
          );
        } else {
          const consumed = sounding.consumedSeconds + (request.atSeconds - sounding.sinceSeconds) * sounding.ratio;
          const ratio = shiftedRatio(sounding.ratio, request.pitch - sounding.pitch);
          const remainingWallSeconds = sounding.voice.looping
            ? Number.POSITIVE_INFINITY
            : Math.max(0, (request.recordingSeconds - consumed) / ratio);
          const rawRemaining = Math.max(0, (request.recordingSeconds - consumed) / ratio);
          const length = Number.isFinite(request.seconds) ? (request.seconds as number) : rawRemaining;
          if (length > remainingWallSeconds + CARRY_EPSILON_SECONDS) {
            refuse(
              request,
              "recording-would-run-out",
              `carrying this voice to ${request.pitch} would need ${round3(length)} s of "${request.name}"'s recording and only ${round3(remainingWallSeconds)} s is left, so the note would go silent instead of joining`,
              sounding
            );
          } else {
            const carried = sounding.voice.takeOver({ ratio, atSeconds: request.atSeconds, endsAtSeconds: request.atSeconds + length, releaseSeconds: length < remainingWallSeconds ? releaseSeconds : undefined });
            if (carried) {
              reading.joins += 1;
              held.set(key, { voice: sounding.voice, pitch: request.pitch, ratio, sinceSeconds: request.atSeconds, consumedSeconds: consumed });
              return sounding.voice;
            }
            refuse(request, "voice-cannot-be-extended", "the sounding voice's end is fixed inside its node (it was started with a scheduled length), so it cannot be carried on", sounding);
          }
        }
      }
      const voice = request.start();
      held.set(key, { voice, pitch: request.pitch, ratio: Number.isFinite(request.ratio) && request.ratio > 0 ? request.ratio : 1, sinceSeconds: request.atSeconds, consumedSeconds: 0 });
      return voice;
    },
    reading() {
      return { joins: reading.joins, refusals: [...reading.refusals] };
    },
  };
}
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
