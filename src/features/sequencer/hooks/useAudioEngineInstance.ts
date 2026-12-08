import { useEffect, useRef } from "react";
import { AudioEngine } from "../../../audio/AudioEngine";
import type { StepCallbackInfo } from "../../../audio/AudioEngine";
import type { SamplerLanePlayback } from "../../../audio/samplerLanePlayback";
import type { SampleLoader } from "../../../audio/sampleLoader";
import type { SampleAsset } from "../../../data/sampleCatalogue";
import { useRecordedLanes } from "../../../hooks/useRecordedLanes";
import type { SequencerPattern } from "../../../types/genre";
export interface AudioEngineCallbacks {
  onStep?: (info: StepCallbackInfo) => void;
  onPlay?: () => void;
  onStop?: () => void;
  onTrackTrigger?: (trackIndices: number[]) => void;
  onDroppedSteps?: (count: number) => void;
}
export interface UseAudioEngineInstanceResult {
  engineRef: React.MutableRefObject<AudioEngine | null>;
  getEngine: () => AudioEngine;
  startRecordedLanes: (pattern: SequencerPattern) => Promise<SamplerLanePlayback | null>;
  stopRecordedLanes: () => number;
  catalogue: readonly SampleAsset[] | null;
  loaderFor: ((catalogue: readonly SampleAsset[], context: BaseAudioContext) => SampleLoader) | null;
}
export interface UseAudioEngineInstanceOptions { loaderFor?: (catalogue: readonly SampleAsset[], context: BaseAudioContext) => SampleLoader; }
export function useAudioEngineInstance(
  callbacks: AudioEngineCallbacks = {},
  options: UseAudioEngineInstanceOptions = {}
): UseAudioEngineInstanceResult {
  const engineRef = useRef<AudioEngine | null>(null);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  useEffect(() => {
    const engine = new AudioEngine({
      onStep: (info) => callbacksRef.current.onStep?.(info),
      onPlay: () => callbacksRef.current.onPlay?.(),
      onStop: () => callbacksRef.current.onStop?.(),
      onTrackTrigger: (tracks) => callbacksRef.current.onTrackTrigger?.(tracks),
      onDroppedSteps: (count) => callbacksRef.current.onDroppedSteps?.(count),
    });
    engineRef.current = engine;
    return () => {
      engine.stop();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);
  const { startRecordedLanes, stopRecordedLanes, catalogue, loaderFor } = useRecordedLanes(
    () => engineRef.current,
    options
  );
  const getEngine = () => {
    const engine = engineRef.current;
    if (!engine) {
      throw new Error("useAudioEngineInstance: the engine is not available yet (read it inside an effect or after mount)");
    }
    return engine;
  };
  return { engineRef, getEngine, startRecordedLanes, stopRecordedLanes, catalogue, loaderFor };
}
