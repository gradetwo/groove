import { findSampleAsset, sampleAssetIds } from "../data/sampleCatalogue";
import type { SampleAsset } from "../data/sampleCatalogue";
import { resolveInstrumentNote } from "./sfz/instrument";
import type { KeyswitchState } from "./sfz/keyswitch";
import { expandRemoteIncludes } from "./sfz/remoteIncludes";
import { sampleAssetForPath } from "./sfz/instrument";
import { parseSfz } from "./sfz/parse";
import { resolveSamplePath } from "./sfz/defaultPath";
import { noCorsProbe, transportNote } from "./transportDiagnostic";
import { createWaveLoopReader, type WaveLoopPoints } from "./wavLoop";
export interface DecodedSample { buffer: AudioBuffer; waveLoop?: WaveLoopPoints; }
export type SampleDecoder = (asset: SampleAsset) => Promise<AudioBuffer | DecodedSample>;
export type SampleWaveLoopReader = (asset: SampleAsset) => Promise<WaveLoopPoints | undefined>;
function isDecodedSample(value: AudioBuffer | DecodedSample): value is DecodedSample {
  return typeof value === "object" && value !== null && "buffer" in value && (value as DecodedSample).buffer !== undefined;
}
export interface SampleLoader {
  load(assetId: string): Promise<AudioBuffer>;
  loadNote(
    assetId: string,
    note: number,
    options?: { velocity?: number; nth?: number; technique?: string; keyswitch?: KeyswitchState }
  ): Promise<LoadedNote>;
  decodes(): number;
}
export interface LoadedNote {
  buffer: AudioBuffer;
  ratio: number;
  samplePath: string;
  switchState?: number;
  switchLabel?: string;
  rootKey?: number;
  group?: number;
  offBy?: number;
  oneShot?: boolean;
  loopMode?: "loop_continuous" | "loop_sustain";
  loopStartFrames?: number;
  loopEndFrames?: number;
  loopSource?: "sfz" | "recording";
  notePolyphony?: number;
  gainScale?: number;
}
export function createSampleLoader(
  decode: SampleDecoder,
  catalogue: readonly SampleAsset[] = [],
  fetchSfzText: (url: string) => Promise<string> = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`SFZ "${url}" could not be fetched (${response.status})`);
    return response.text();
  },
  probeTransport: (url: string) => Promise<unknown> = noCorsProbe,
  readWaveLoop?: SampleWaveLoopReader,
  fetchSfzBytes?: (url: string) => Promise<string>
): SampleLoader {
  const cache = new Map<string, Promise<DecodedSample>>();
  let decodes = 0;
  const sfzText = new Map<string, Promise<string>>();
  const fetchSfz = (url: string): Promise<string> => {
    const cached = sfzText.get(url);
    if (cached) return cached;
    const pending = (fetchSfzBytes ?? fetchSfzText)(url);
    pending.catch(() => sfzText.delete(url));
    sfzText.set(url, pending);
    return pending;
  };
  const decodeAsset = (asset: SampleAsset): Promise<DecodedSample> => {
    const cached = cache.get(asset.assetId);
    if (cached) return cached;
    decodes += 1;
    const pending = decode(asset)
      .then((result) => (isDecodedSample(result) ? result : { buffer: result }))
      .catch((error: unknown) => {
        cache.delete(asset.assetId);
        throw error;
      });
    cache.set(asset.assetId, pending);
    return pending;
  };
  const waveLoops = new Map<string, Promise<WaveLoopPoints | undefined>>();
  const waveLoopFor = (asset: SampleAsset): Promise<WaveLoopPoints | undefined> => {
    if (!readWaveLoop || !asset.url) return Promise.resolve(undefined);
    const cached = waveLoops.get(asset.assetId);
    if (cached) return cached;
    const pending = readWaveLoop(asset).catch(() => {
      waveLoops.delete(asset.assetId);
      return undefined;
    });
    waveLoops.set(asset.assetId, pending);
    return pending;
  };
  const loopDeclarations = new Map<string, Set<string>>();
  const declaredSamples = (assetId: string, text: string): Set<string> => {
    const cached = loopDeclarations.get(assetId);
    if (cached) return cached;
    const declared = new Set<string>();
    for (const region of parseSfz(text)) {
      if (region.opcodes.loop_mode === undefined && region.opcodes.loop_start === undefined && region.opcodes.loop_end === undefined) continue;
      declared.add(region.sample);
    }
    loopDeclarations.set(assetId, declared);
    return declared;
  };
  const programs = new Map<string, Promise<{ text: string }>>();
  const expandedProgram = (asset: SampleAsset & { sfz: NonNullable<SampleAsset["sfz"]> }): Promise<{ text: string }> => {
    const cached = programs.get(asset.assetId);
    if (cached) return cached;
    const pending = (async () => {
      let programText: string;
      try {
        programText = await fetchSfz(asset.sfz.url);
      } catch (primaryError) {
        const fallback = asset.sfz.fallbackUrl;
        if (!fallback) throw primaryError;
        try {
          programText = await fetchSfz(fallback);
        } catch (fallbackError) {
          const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
          const notes = [await transportNote(asset.sfz.url, probeTransport), await transportNote(fallback, probeTransport)];
          throw new Error(
            `${asset.assetId}: neither address served the SFZ — source ${asset.sfz.url}: ${reason(primaryError)}${notes[0] ?? ""}; ` +
              `mirror ${fallback}: ${reason(fallbackError)}${notes[1] ?? ""}`
          );
        }
      }
      const programPath = asset.sfz.path;
      const baseUrl = programPath ? asset.sfz.url.slice(0, asset.sfz.url.length - programPath.length) : asset.sfz.url;
      return expandRemoteIncludes(programText, { fetchText: fetchSfz, programUrl: programPath || asset.sfz.url, baseUrl });
    })();
    pending.catch(() => programs.delete(asset.assetId));
    programs.set(asset.assetId, pending);
    return pending;
  };
  const api: SampleLoader = {
    load(assetId: string): Promise<AudioBuffer> {
      const cached = cache.get(assetId);
      if (cached) return cached.then((decoded) => decoded.buffer);
      const asset = findSampleAsset(assetId, catalogue);
      if (!asset) {
        const known = sampleAssetIds(catalogue);
        return Promise.reject(
          new Error(
            known.length
              ? `no sample "${assetId}" — the catalogue holds ${known.join(", ")}`
              : `no sample "${assetId}" — no samples ship with the app yet, so every sample reference is an error until they do`
          )
        );
      }
      return decodeAsset(asset).then((decoded) => decoded.buffer);
    },
    async loadNote(assetId, note, options = {}) {
      const asset = findSampleAsset(assetId, catalogue);
      if (!asset) {
        const known = sampleAssetIds(catalogue);
        throw new Error(known.length ? `no sample "${assetId}" — the catalogue holds ${known.join(", ")}` : `no sample "${assetId}" — no samples ship with the app yet`);
      }
      if (!asset.sfz) throw new Error(`sample "${assetId}" is not an instrument (it has no sfz), so a note cannot select a sample from it`);
      const expanded = await expandedProgram(asset as SampleAsset & { sfz: NonNullable<SampleAsset["sfz"]> });
      const resolution = resolveInstrumentNote(asset, expanded.text, note, options);
      if (!resolution.ok || !resolution.note) throw new Error(resolution.reason ?? `note ${note} could not be resolved for "${assetId}"`);
      if (resolution.note.defaultPathProblem) throw new Error(`${asset.assetId}: ${resolution.note.defaultPathProblem}`);
      const samplePath = resolveSamplePath(resolution.note.samplePath, resolution.note.defaultPath);
      const knownAsset = findSampleAsset(samplePath, catalogue);
      const sampleAsset = knownAsset ?? sampleAssetForPath(samplePath, { programUrl: asset.sfz.url, programFallbackUrl: asset.sfz.fallbackUrl });
      const decoded = await decodeAsset(sampleAsset);
      const buffer = decoded.buffer;
      const sfzSpokeAboutLoops =
        resolution.note.loopMode !== undefined ||
        resolution.note.loopStartFrames !== undefined ||
        resolution.note.loopEndFrames !== undefined ||
        resolution.note.oneShot === true ||
        declaredSamples(asset.assetId, expanded.text).has(resolution.note.samplePath);
      const recordingLoop = sfzSpokeAboutLoops ? undefined : decoded.waveLoop ?? (await waveLoopFor(sampleAsset));
      const loopMode = sfzSpokeAboutLoops ? resolution.note.loopMode : recordingLoop ? "loop_continuous" : undefined;
      const loopStartFrames = resolution.note.loopStartFrames ?? recordingLoop?.startFrame;
      const loopEndFrames = resolution.note.loopEndFrames ?? recordingLoop?.endFrame;
      const loopSource =
        loopMode === undefined ? undefined : resolution.note.loopMode !== undefined ? ("sfz" as const) : ("recording" as const);
      const noteInfo = {
        ratio: resolution.note.ratio,
        samplePath,
        ...(resolution.note.switchState === undefined ? {} : { switchState: resolution.note.switchState }),
        ...(resolution.note.switchLabel === undefined ? {} : { switchLabel: resolution.note.switchLabel }),
        ...(resolution.note.rootKey === undefined ? {} : { rootKey: resolution.note.rootKey }),
        ...(resolution.note.group === undefined ? {} : { group: resolution.note.group }),
        ...(resolution.note.offBy === undefined ? {} : { offBy: resolution.note.offBy }),
        ...(resolution.note.oneShot === undefined ? {} : { oneShot: resolution.note.oneShot }),
        ...(loopMode === undefined ? {} : { loopMode }),
        ...(loopStartFrames === undefined ? {} : { loopStartFrames }),
        ...(loopEndFrames === undefined ? {} : { loopEndFrames }),
        ...(loopSource === undefined ? {} : { loopSource }),
        ...(resolution.note.notePolyphony === undefined ? {} : { notePolyphony: resolution.note.notePolyphony }),
        ...(resolution.note.gainScale === undefined ? {} : { gainScale: resolution.note.gainScale }),
      };
      return { buffer, ...noteInfo };
    },
    decodes: () => decodes,
  };
  return api;
}
