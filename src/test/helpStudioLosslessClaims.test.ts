import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DICTIONARY, type MessageKey } from "../i18n/locales";
import { decodeSharePayloadToGenre, encodeGenreToSharePayload } from "../features/customGenre/customGenreCodec";
import type { CustomGenre } from "../types/customGenre";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const KICK_ENGINE = "src/audio/AnatomyKickEngine.ts";
const WAV_EXPORTER = "src/audio/WavExporter.ts";
const MP3_EXPORTER = "src/audio/Mp3Exporter.ts";
const MASTER_LIMITER = "src/audio/MasterLimiter.ts";
const MASTER_GRAPH = "src/audio/masterGraph.ts";
const MAKER_LOCALE = "src/i18n/locales/maker.ts";
function pair(key: MessageKey): { en: string; zh: string } {
  const entry = DICTIONARY[key] as unknown as { en: string; zh: string } | undefined;
  expect(entry, `${key} is referenced but not in the dictionary`).toBeTruthy();
  return entry!;
}
function derivedKickWavFormat(): { bitsPerSample: number; channels: number; sampleRate: number } {
  const source = read(KICK_ENGINE);
  const bits = source.match(/setUint16\(numOfChan \* 2\);\s*setUint16\((\d+)\);/);
  const context = source.match(/new OfflineAudioContext\((\d+),\s*length,\s*sampleRate\)/);
  const rate = source.match(/const sampleRate = (\d+);/);
  expect(bits, "the kick WAV writer's 'bits per sample' field moved: re-derive this criterion").not.toBeNull();
  expect(context, "the kick WAV export's OfflineAudioContext moved: re-derive this criterion").not.toBeNull();
  expect(rate, "the kick WAV export's sample rate moved: re-derive this criterion").not.toBeNull();
  return { bitsPerSample: Number(bits![1]), channels: Number(context![1]), sampleRate: Number(rate![1]) };
}
function derivedMasterWavBitDepth(): number {
  const match = read(WAV_EXPORTER).match(/const bitDepth = (\d+);/);
  expect(match, "encodeAudioBufferToWav's bitDepth moved: re-derive this criterion").not.toBeNull();
  return Number(match![1]);
}
function genreWithRichLane(): CustomGenre {
  const steps = Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? 1 : 0));
  return {
    isCustom: true,
    id: "criterion-genre",
    name: "Criterion Genre",
    category: "Electronic",
    default_bpm: 124,
    time_signature: "4/4",
    origin_year: "2026",
    origin_place: { en: "Place", zh: "地点" },
    cultural_context: { en: "ctx", zh: "背景" },
    representative_artists: ["Someone"],
    authorName: "Author",
    forkedFromId: "deep-house",
    forkedFromName: "Deep House",
    radar_metrics: { groove: 7, brightness: 3, harmonicComplexity: 9, rhythmDensity: 5, bassEnergy: 8, melodicFocus: 4 },
    sequencer_pattern: {
      genre_id: "criterion-genre",
      bpm: 124,
      scale: "C Minor",
      tracks: [
        {
          track_id: "bass",
          name: "Acid Bass 303",
          instrument: "bass",
          steps,
          velocity: Array.from({ length: 16 }, (_, i) => 40 + i),
          pitch: Array.from({ length: 16 }, (_, i) => 36 + i),
          gate: Array.from({ length: 16 }, () => 0.75),
          ratchet: Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 3 : 1)),
          probability: Array.from({ length: 16 }, (_, i) => 100 - i),
          trackLength: 12,
          volume: 0.66,
          pan: -0.4,
          sendA: 0.3,
          sendB: 0.15,
        },
      ],
    },
  } as unknown as CustomGenre;
}
function shippedLinkWords(): { en: string; zh: string } {
  const label = pair("maker_share_url_copy");
  const en = (label.en.toLowerCase().match(/[a-z]+/g) ?? []).find((word) => word === "link");
  expect(en, `"${label.en}" no longer names a link: this criterion's word moved with the control`).toBeTruthy();
  const zh = label.zh.slice(-2);
  expect(zh, `"${label.zh}" is too short to carry a noun: this criterion's word moved with the control`).toHaveLength(2);
  return { en: en!, zh };
}
describe("the help and studio copy's audio-format claims match the code that makes them", () => {
  it("derives the kick WAV format from its own header writer", () => {
    const format = derivedKickWavFormat();
    expect(format, "the kick workbench's WAV export is no longer what the tip describes").toEqual({ bitsPerSample: 16, channels: 1, sampleRate: 44100 });
    expect(derivedMasterWavBitDepth(), "the master WAV's depth disagrees with the kick's").toBe(format.bitsPerSample);
  });
  it("states the measured bit depth in the workbench tip, in both languages", () => {
    const { bitsPerSample } = derivedKickWavFormat();
    const tip = pair("kick_dossier_ch4_tip");
    expect(tip.en, "the workbench tip no longer states the depth its exporter writes").toContain(`${bitsPerSample}-bit`);
    expect(tip.zh, "the workbench tip no longer states the depth its exporter writes").toContain(`${bitsPerSample}-bit`);
  });
  it("runs the maker's share codec and finds the pattern it does not carry", async () => {
    const encoded = await encodeGenreToSharePayload(genreWithRichLane());
    const decoded = await decodeSharePayloadToGenre(encoded);
    expect(decoded, "the maker's own share link no longer decodes: re-derive this criterion").not.toBeNull();
    const lane = decoded!.sequencer_pattern.tracks[0];
    expect(lane.velocity, "the maker's share link now carries per-step velocity: the copy may say more").toBeUndefined();
    expect(lane.ratchet, "the maker's share link now carries per-step ratchet: the copy may say more").toBeUndefined();
    expect(lane.probability, "the maker's share link now carries per-step probability: the copy may say more").toBeUndefined();
    expect(lane.trackLength, "the maker's share link now carries trackLength: the copy may say more").toBeUndefined();
    expect(lane.pan, "the maker's share link now carries mixer pan: the copy may say more").toBeUndefined();
    expect(lane.sendA, "the maker's share link now carries the reverb send: the copy may say more").toBeUndefined();
    expect(lane.sendB, "the maker's share link now carries the delay send: the copy may say more").toBeUndefined();
  });
  it("describes the maker's share as a link, in the words the maker's own control uses", () => {
    const words = shippedLinkWords();
    const desc = pair("tut_maker_desc");
    expect(desc.en.toLowerCase(), `the Lesson 5 line no longer calls it a ${words.en}`).toContain(words.en);
    expect(desc.zh, `the Lesson 5 line no longer calls it a ${words.zh}`).toContain(words.zh);
  });
  it("pins the kept mastery claim to the mastering bus that supports it", () => {
    const limiter = read(MASTER_LIMITER);
    expect(limiter, "the true-peak ceiling left the master limiter, which the tour card's claim rests on").toMatch(/export const MASTER_LIMITER_CEILING_DB = -?\d/);
    expect(limiter, "the master limiter no longer describes itself as true-peak").toMatch(/[Tt]rue-peak/);
    expect(read(MASTER_GRAPH), "the glue bus compressor left the master graph").toMatch(/createBusCompressor/);
    const tip = pair("onboarding_s1_tip");
    expect(tip.en, "the tour card no longer names the master it claims").toContain("master");
    expect(tip.zh, "the tour card no longer names the master it claims").toContain("母带");
  });
  it("has dropped every losslessness claim from the three lines", () => {
    const mp3 = read(MP3_EXPORTER);
    expect(mp3, "the MP3 export left this repo; re-read whether the losslessness ban still applies").toMatch(/bitrateKbps/);
    const maker = pair("tut_maker_desc");
    expect(maker.en.toLowerCase(), "Lesson 5 still claims a lossless link").not.toContain("lossless");
    expect(maker.zh, "Lesson 5 still claims a lossless link").not.toContain("无损");
    const onboarding = pair("onboarding_s1_tip");
    expect(onboarding.en.toLowerCase(), "the tour card claims lossless audio").not.toContain("lossless");
    expect(onboarding.zh, "the tour card claims lossless audio").not.toContain("无损");
  });
  it("carries the old wording verbatim, so a revert names itself", () => {
    const oldMaker = { en: "share lossless URLs", zh: "通过无损轻量 URL 自由分享" };
    const oldOnboardingZh = "输出无损母带级音频";
    const oldKick = { en: "24-bit PCM WAV", zh: "24-bit 无损采样" };
    const maker = pair("tut_maker_desc");
    expect(maker.en, `Lesson 5 reverted to "${oldMaker.en}"`).not.toContain(oldMaker.en);
    expect(maker.zh, `Lesson 5 reverted to "${oldMaker.zh}"`).not.toContain(oldMaker.zh);
    const onboarding = pair("onboarding_s1_tip");
    expect(onboarding.zh, `the tour card reverted to "${oldOnboardingZh}"`).not.toContain(oldOnboardingZh);
    const kick = pair("kick_dossier_ch4_tip");
    expect(kick.en, `the workbench tip reverted to "${oldKick.en}"`).not.toContain(oldKick.en);
    expect(kick.zh, `the workbench tip reverted to "${oldKick.zh}"`).not.toContain(oldKick.zh);
  });
  it("reads the maker's shipped label from the locale rather than the copy", () => {
    expect(read(MAKER_LOCALE), "the maker's share control moved out of maker.ts").toContain("maker_share_url_copy");
  });
});
