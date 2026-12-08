import { useCallback, useEffect, useRef, useState } from "react";
import { appCatalogueRuntime } from "../data/sampleCatalogueRuntime";
import { createSamplerLanePlayback, type SamplerLaneEngine, type SamplerLanePlayback } from "../audio/samplerLanePlayback";
import { reportSampledLaneProblems } from "../audio/sampledLanes";
import type { SampleLoader } from "../audio/sampleLoader";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { SequencerPattern } from "../types/genre";
export interface RecordedLaneEngine extends SamplerLaneEngine { getBpm: () => number; }
export interface UseRecordedLanesResult {
  startRecordedLanes: (pattern: SequencerPattern) => Promise<SamplerLanePlayback | null>;
  stopRecordedLanes: () => number;
  catalogue: readonly SampleAsset[] | null;
  loaderFor: ((catalogue: readonly SampleAsset[], context: BaseAudioContext) => SampleLoader) | null;
}
export interface UseRecordedLanesOptions { loaderFor?: (catalogue: readonly SampleAsset[], context: BaseAudioContext) => SampleLoader; }
export function useRecordedLanes(
  getEngine: () => RecordedLaneEngine | null,
  options: UseRecordedLanesOptions = {}
): UseRecordedLanesResult {
  const catalogueRef = useRef<readonly SampleAsset[] | null>(null);
  const [catalogue, setCatalogue] = useState<readonly SampleAsset[] | null>(null);
  const lanesRef = useRef<SamplerLanePlayback | null>(null);
  const loaderForRef = useRef(options.loaderFor);
  loaderForRef.current = options.loaderFor;
  useEffect(() => {
    let cancelled = false;
    void appCatalogueRuntime .load()
      .then(({ assets }) => {
        if (cancelled) return;
        catalogueRef.current = assets;
        setCatalogue(assets);
      })
      .catch((error: unknown) => {
        // eslint-disable-next-line no-console -- a catalogue that cannot be read leaves every recorded lane on its synthesiser, and that must not be silent
        console.warn("[sampled-instrument] the sample catalogue could not be loaded, so recorded lanes keep their synthesised voices", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const stopRecordedLanes = useCallback((): number => {
    const stopped = lanesRef.current?.stop() ?? 0;
    lanesRef.current = null;
    return stopped;
  }, []);
  useEffect(
    () => () => {
      stopRecordedLanes();
    },
    [stopRecordedLanes]
  );
  const startRecordedLanes = useCallback(
    async (pattern: SequencerPattern): Promise<SamplerLanePlayback | null> => {
      const engine = getEngine();
      if (!engine) return null;
      const catalogue = catalogueRef.current ?? [];
      const prepared = engine.prepareSampledLanes?.(catalogue);
      if (prepared) reportSampledLaneProblems(prepared.problems);
      stopRecordedLanes();
      const playback = createSamplerLanePlayback({
        engine,
        pattern,
        catalogue,
        bpm: engine.getBpm(),
        ...(loaderForRef.current === undefined || typeof engine.audioContext !== "object" || engine.audioContext === null
          ? {}
          : { loaderFor: loaderForRef.current }),
        speak: (assets) => {
          engine.prepareSampledLanes?.(assets);
        },
        warn: (message) => {
          // eslint-disable-next-line no-console -- the same prefix and shape `useTransportControls` reports lane problems with
          console.warn(message);
        },
      });
      lanesRef.current = playback;
      await playback.play(engine.getBpm());
      if (lanesRef.current !== playback) {
        playback.stop();
        return playback;
      }
      return playback;
    },
    [getEngine, stopRecordedLanes]
  );
  return { startRecordedLanes, stopRecordedLanes, catalogue, loaderFor: options.loaderFor ?? null };
}
