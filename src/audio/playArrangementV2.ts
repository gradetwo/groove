import { DEFAULT_ARRANGEMENT_BPM, compileArrangementToLanes, compileArrangementToPattern, type NotesByTrack } from "../data/arrangementCompile";
import { sampledAssetForLane } from "../data/sampledInstruments";
import { deriveTrackStates } from "./trackStates";
import type { ArrangementV2 } from "../types/arrangementV2";
import type { SequencerPattern, SequencerTrack } from "../types/genre";
export interface ArrangementTransportState { step: number; playing: boolean; }
export interface ArrangementTransport { read(): ArrangementTransportState; subscribe(listener: (state: ArrangementTransportState) => void): () => void; }
export interface ArrangementPlayer {
  play(input: { pattern: SequencerPattern; samplerLanes: Array<{ sourceTrackId: string; lane: SequencerTrack }>; bpm: number; }): Promise<{ planned: number; problem?: string; reason?: string }>;
  audition?(input: { assetId: string; midi: number; trackId?: string; gainDb?: number }): Promise<
    { ok: true; ratio: number; samplePath: string; switchState?: number; switchLabel?: string } | { ok: false; reason: string }
  >;
  releaseNote?(input: { trackId?: string; midi: number }): number;
  stop?(): number;
  pause(): number;
  transport?: ArrangementTransport;
}
export interface PlayArrangementResult { planned: number; compiledLanes: number; reason?: string; problems?: string[]; }
export async function playArrangementV2(arrangement: ArrangementV2, notes: NotesByTrack, player: ArrangementPlayer): Promise<PlayArrangementResult> {
  const compiledLanes = compileArrangementToLanes(arrangement, notes);
  const states = deriveTrackStates({ tracks: compiledLanes.map((entry) => entry.track) });
  const anySolo = states.some((state) => state.solo);
  const audible = (index: number): boolean => {
    const state = states[index];
    return state !== undefined && !state.mute && !(anySolo && !state.solo);
  };
  const samplerLanes = compiledLanes
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry, index }) => sampledAssetForLane(entry.track) !== undefined && audible(index))
    .map(({ entry }) => ({ sourceTrackId: entry.sourceTrackId, lane: entry.track }));
  const played = await player.play({ pattern: compileArrangementToPattern(arrangement, compiledLanes), samplerLanes, bpm: arrangement.bpm ?? DEFAULT_ARRANGEMENT_BPM });
  return { planned: played.planned, compiledLanes: compiledLanes.length, ...(played.reason ? { reason: played.reason } : {}), ...(played.problem ? { problems: [played.problem] } : {}) };
}
