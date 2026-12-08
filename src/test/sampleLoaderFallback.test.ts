import { describe, expect, it } from "vitest";
import { createSampleLoader } from "../audio/sampleLoader";
import type { SampleAsset } from "../data/sampleCatalogue";
const SOURCE = "https://raw.githubusercontent.com/sfzinstruments/virtuosity_drums/9f04cf9a7345/kit/Programs/01-basic-kit.sfz";
const MIRROR = "https://mirror.example/virtuosity-drums/Programs/01-basic-kit.sfz";
const SFZ = "<region> sample=sample.wav key=38\n";
const asset: SampleAsset = { assetId: "kit", name: "Kit", kind: "one-shot", seconds: 1, sfz: { url: SOURCE, fallbackUrl: MIRROR } };
const decoder = async () => ({ duration: 1, length: 44100, numberOfChannels: 1, sampleRate: 44100 }) as unknown as AudioBuffer;
const sample: SampleAsset = { assetId: "sample.wav", name: "Sample", kind: "one-shot", seconds: 1, url: "https://mirror.example/virtuosity-drums/Samples/sample.wav" };
const loaderWith = (fetchSfzText: (url: string) => Promise<string>) =>
  createSampleLoader(decoder, [asset, sample], fetchSfzText, async () => {
    throw new TypeError("Failed to fetch");
  });
describe("the loader's source-first fallback", () => {
  it("uses the source and never asks the mirror when the source answers", async () => {
    const asked: string[] = [];
    const loader = loaderWith(async (url) => {
      asked.push(url);
      return SFZ;
    });
    await expect(loader.loadNote("kit", 38)).resolves.toBeDefined();
    expect(asked).toEqual([SOURCE]);
  });
  it("falls back to the mirror when the source fails, whatever the reason", async () => {
    const asked: string[] = [];
    const loader = loaderWith(async (url) => {
      asked.push(url);
      if (url === SOURCE) throw new Error("network down");
      return SFZ;
    });
    await expect(loader.loadNote("kit", 38)).resolves.toBeDefined();
    expect(asked).toEqual([SOURCE, MIRROR]);
  });
  it("names both addresses when neither answers", async () => {
    const loader = loaderWith(async (url) => {
      throw new Error(url === SOURCE ? "403 from source" : "timeout from mirror");
    });
    await expect(loader.loadNote("kit", 38)).rejects.toThrow(/neither address served the SFZ/);
    await expect(loader.loadNote("kit", 38)).rejects.toThrow(/403 from source/);
    await expect(loader.loadNote("kit", 38)).rejects.toThrow(/timeout from mirror/);
  });
});
describe("a transport failure is explained rather than named", () => {
  const transportFailure = (url: string) => Promise.reject(new TypeError(`Failed to fetch (${url})`));
  it("says the address does not answer cross-origin when the same URL serves bytes to a no-cors request", async () => {
    const probes: string[] = [];
    const loader = createSampleLoader(decoder, [asset, sample], transportFailure, async (url) => {
      probes.push(url);
      return { type: "opaque", status: 0 };
    });
    const error = await loader.loadNote("kit", 38).catch((reason: Error) => reason.message);
    expect(error).toMatch(/neither address served the SFZ/);
    expect(error).toMatch(/Failed to fetch/);
    expect(error).toMatch(/does not answer cross-origin/);
    expect(error).toMatch(/CORS header/);
    expect(probes).toEqual([SOURCE, MIRROR]);
  });
  it("adds no diagnosis when the address does not answer at all, because the message already says that", async () => {
    const loader = createSampleLoader(decoder, [asset, sample], transportFailure, async () => {
      throw new TypeError("Failed to fetch");
    });
    const error = await loader.loadNote("kit", 38).catch((reason: Error) => reason.message);
    expect(error).toMatch(/neither address served the SFZ/);
    expect(error).not.toMatch(/does not answer cross-origin/);
  });
  it("adds no diagnosis to a load that never fails, and never probes one", async () => {
    const probes: string[] = [];
    const loader = createSampleLoader(decoder, [asset, sample], async () => SFZ, async (url) => {
      probes.push(url);
      return { type: "opaque", status: 0 };
    });
    await expect(loader.loadNote("kit", 38)).resolves.toBeDefined();
    expect(probes).toEqual([]);
  });
});
