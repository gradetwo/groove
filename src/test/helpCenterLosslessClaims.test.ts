import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DICTIONARY, type MessageKey } from "../i18n/locales";
import { decodeSharePayloadToGenre, encodeGenreToSharePayload } from "../features/customGenre/customGenreCodec";
import { encodeAudioBufferToWav } from "../audio/WavExporter";
import type { CustomGenre } from "../types/customGenre";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const HELP_CENTER = "src/components/help/HelpCenterModal.tsx";
const ONBOARDING = "src/components/help/NewUserOnboardingModal.tsx";
const TUTORIAL_COURSES = "src/data/tutorialCourses.ts";
const WAV_EXPORTER = "src/audio/WavExporter.ts";
const MP3_EXPORTER = "src/audio/Mp3Exporter.ts";
const MASTER_LIMITER = "src/audio/MasterLimiter.ts";
const MASTER_GRAPH = "src/audio/masterGraph.ts";
const SEQUENCER_SHARE = "src/audio/SequencerUrlShare.ts";
const AUDIO_LANE_OPTIONS = "src/features/sequencer/hooks/audioLaneExport.ts";
const ARRANGEMENT_FILES = "src/features/arrangement/arrangementFiles.ts";
const EXPORT_ACTIONS = "src/features/sequencer/hooks/useExportActions.ts";
const ARRANGEMENT_MENU = "src/components/arrangement/ArrangementFileEntriesV2.tsx";
const SCORE = "src/components/arrangement/ScoreV2.tsx";
function pair(key: MessageKey): { en: string; zh: string } {
  const entry = DICTIONARY[key] as unknown as { en: string; zh: string } | undefined;
  expect(entry, `${key} is referenced but not in the dictionary`).toBeTruthy();
  return entry!;
}
function inlinePairs(rel: string): Array<{ zh: string; en: string }> {
  return [...read(rel).matchAll(/isZh\s*\?\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map((match) => ({ zh: match[1]!, en: match[2]! }));
}
function inlinePair(rel: string, anchor: string): { zh: string; en: string } {
  const found = inlinePairs(rel).filter((p) => p.zh.includes(anchor) || p.en.includes(anchor));
  expect(
    found,
    `${rel} no longer carries exactly one isZh pair containing "${anchor}": re-derive this criterion rather than moving the anchor`
  ).toHaveLength(1);
  return found[0]!;
}
function tipPair(rel: string, anchor: string): { zh: string; en: string } {
  const pairs = [...read(rel).matchAll(/tipZh:\s*"((?:[^"\\]|\\.)*)",\s*tipEn:\s*"((?:[^"\\]|\\.)*)"/g)].map(
    (match) => ({ zh: match[1]!, en: match[2]! })
  );
  const found = pairs.filter((p) => p.zh.includes(anchor) || p.en.includes(anchor));
  expect(
    found,
    `${rel} no longer carries exactly one tipZh/tipEn pair containing "${anchor}": re-derive this criterion`
  ).toHaveLength(1);
  return found[0]!;
}
function shareSurfaces(): Array<{ where: string; pair: { zh: string; en: string } }> {
  return [
    { where: `${HELP_CENTER}:308`, pair: inlinePair(HELP_CENTER, "链接分享") },
    { where: `${TUTORIAL_COURSES}:199-200`, pair: tipPair(TUTORIAL_COURSES, "链接分享") },
  ];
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
function derivedRenderFormat(): { sampleRate: number; channels: number } {
  const source = read(WAV_EXPORTER);
  const rate = source.match(/const sampleRate = options\.sampleRate \|\| (\d+);/);
  const channels = source.match(/const channelCount = options\.channels === 1 \? 1 : (\d+);/);
  expect(rate, "the renderer's default sample rate moved: re-derive this criterion").not.toBeNull();
  expect(channels, "the renderer's default channel count moved: re-derive this criterion").not.toBeNull();
  return { sampleRate: Number(rate![1]), channels: Number(channels![1]) };
}
function derivedWriterBitDepth(): number {
  const match = read(WAV_EXPORTER).match(/const bitDepth = (\d+);/);
  expect(match, "encodeAudioBufferToWav's bitDepth moved: re-derive this criterion").not.toBeNull();
  return Number(match![1]);
}
function measuredWavHeader(): { riff: string; wave: string; audioFormat: number; channels: number; sampleRate: number; bitsPerSample: number; } {
  const samples = new Float32Array(64).fill(0.25);
  const fake = {
    numberOfChannels: derivedRenderFormat().channels,
    sampleRate: derivedRenderFormat().sampleRate,
    length: samples.length,
    getChannelData: () => samples,
  } as unknown as AudioBuffer;
  const view = new DataView(encodeAudioBufferToWav(fake));
  const tag = (offset: number) => String.fromCharCode(...new Uint8Array(view.buffer, offset, 4));
  return {
    riff: tag(0),
    wave: tag(8),
    audioFormat: view.getUint16(20, true),
    channels: view.getUint16(22, true),
    sampleRate: view.getUint32(24, true),
    bitsPerSample: view.getUint16(34, true),
  };
}
describe("the help surfaces' remaining lossless claims match the code that makes them", () => {
  it("runs the maker's share codec and finds the parameters it drops and the ones it invents", async () => {
    const encoded = await encodeGenreToSharePayload(genreWithRichLane());
    expect(encoded.slice(0, 2), "the maker's share prefix moved: re-derive this criterion").toMatch(/^[cu]\.$/);
    const decoded = await decodeSharePayloadToGenre(encoded);
    expect(decoded, "the maker's own share link no longer decodes: re-derive this criterion").not.toBeNull();
    const lane = decoded!.sequencer_pattern.tracks[0] as unknown as Record<string, unknown>;
    const whole = decoded as unknown as Record<string, unknown>;
    for (const field of ["velocity", "ratchet", "probability", "trackLength", "pan", "sendA", "sendB"]) {
      expect(lane[field], `the maker's share link now carries ${field}: the copy may say more`).toBeUndefined();
    }
    for (const invented of ["aliases", "common_chords", "structure", "sources"]) {
      expect(whole[invented], `the decoder no longer invents ${invented}: the copy may say more`).toBeDefined();
    }
    expect(read(SEQUENCER_SHARE), "the sequencer's share no longer has a degraded mode: re-read this ban").toMatch(/degraded: true/);
    expect(pair("export_share_copied_degraded").en, "the degraded share toast no longer admits what it dropped").toMatch(/pitch\/gate/i);
  });
  it("no longer claims the share link carries complete parameters, in either language, on either surface", () => {
    for (const { where, pair: share } of shareSurfaces()) {
      expect(share.zh, `${where} still claims the link carries complete parameters`).not.toContain("完整参数");
      expect(share.zh, `${where} still claims the link carries every parameter`).not.toContain("全部参数");
      expect(share.zh, `${where} still calls a payload that drops seven fields 无损`).not.toContain("无损");
      expect(share.en.toLowerCase(), `${where} still calls a payload that drops seven fields lossless`).not.toContain(
        "lossless"
      );
    }
  });
  it("calls the share a link, in the words the maker's own control uses", () => {
    const words = shippedLinkWords();
    for (const { where, pair: share } of shareSurfaces()) {
      expect(share.en.toLowerCase(), `${where} no longer calls it a ${words.en}`).toContain(words.en);
      expect(share.zh, `${where} no longer calls it a ${words.zh}`).toContain(words.zh);
    }
  });
  it("drops the losslessness claim the live path cannot support, and keeps the mastery it can", () => {
    const limiter = read(MASTER_LIMITER);
    expect(limiter, "the true-peak ceiling left the master limiter, which the paragraph's claim rests on").toMatch(/export const MASTER_LIMITER_CEILING_DB = -?\d/);
    expect(limiter, "the master limiter no longer describes itself as true-peak").toMatch(/[Tt]rue-peak/);
    expect(read(MASTER_GRAPH), "the glue bus compressor left the master graph").toMatch(/createBusCompressor/);
    const intro = inlinePair(HELP_CENTER, "Groove 是一款基于 W3C");
    expect(intro.zh, "the Quick Start paragraph claims losslessness for a path that declares no format").not.toContain("无损");
    expect(intro.en.toLowerCase(), "the Quick Start paragraph claims lossless audio").not.toContain("lossless");
    expect(intro.zh, "the paragraph dropped the mastery it also claimed, instead of the word over it").toContain("母带级");
    expect(intro.zh, "the paragraph dropped the latency it describes").toContain("延迟");
  });
  it("derives the master WAV's format from its own writer and the render defaults, not from the copy", () => {
    const format = derivedRenderFormat();
    const header = measuredWavHeader();
    expect(header, "the master WAV writer no longer writes what the card describes").toEqual({ riff: "RIFF", wave: "WAVE", audioFormat: 1, channels: format.channels, sampleRate: format.sampleRate, bitsPerSample: derivedWriterBitDepth() });
    const builder = read(ARRANGEMENT_FILES).match(/function renderOptionsFor[\s\S]*?\n}/);
    expect(builder, "renderOptionsFor moved: re-derive this criterion").not.toBeNull();
    expect(builder![0], "the arrangement's WAV export now overrides the render's rate or channels").not.toMatch(/sampleRate|channels/);
    const call = read(EXPORT_ACTIONS).match(/exportMasterWav\(\s*pattern,\s*currentGenre\.id,\s*\{[\s\S]*?\n\s*\}\);/);
    expect(call, "the workbench's WAV export call moved: re-derive this criterion").not.toBeNull();
    expect(call![0], "the workbench's WAV export now overrides the render's rate or channels").not.toMatch(/sampleRate|channels/);
    expect(read(AUDIO_LANE_OPTIONS), "AudioLaneRenderOptions now admits a rate or a channel count").toMatch(
      /AudioLaneRenderOptions = Pick<RenderWavOptions, "audioLaneCatalogue" \| "onAudioLanes">/
    );
  });
  it("states the measured rate and depth in the WAV card, in both languages", () => {
    const { sampleRate } = derivedRenderFormat();
    const bits = derivedWriterBitDepth();
    const kHz = `${sampleRate / 1000}kHz`;
    const card = inlinePair(HELP_CENTER, "OfflineAudioContext 高速离线精确渲染");
    expect(card.zh, `the WAV card's zh no longer states ${kHz}`).toContain(kHz);
    expect(card.en, `the WAV card's en no longer states ${kHz}`).toContain(kHz);
    expect(card.zh, `the WAV card's zh no longer states ${bits}-bit`).toContain(`${bits}-bit`);
    expect(card.en, `the WAV card's en no longer states ${bits}-bit`).toContain(`${bits}-bit`);
    expect(card.zh, "the WAV card still states a rate and a depth no writer produces").not.toMatch(/48kHz|24-bit/);
    expect(card.en, "the WAV card still states a rate and a depth no writer produces").not.toMatch(/48kHz|24-bit/);
    expect(measuredWavHeader().channels, "the render is no longer stereo: the card's 立体声 is now wrong").toBe(2);
    expect(card.zh, "the WAV card's channel claim no longer matches the render").toContain("立体声");
  });
  it("keeps the lossless claims that are true of the formats they name, and no others", () => {
    expect(measuredWavHeader().audioFormat, "the WAV writer stopped writing uncompressed PCM").toBe(1);
    const mixStep = inlinePair(HELP_CENTER, "在独立调音台塑形声道平衡");
    const exportIntro = inlinePair(HELP_CENTER, "Ableton Live 原生工程导出");
    expect(mixStep.zh, "the Mix & Export step dropped a claim that is true of the formats it names").toContain("无损");
    expect(exportIntro.zh, "the export section dropped a claim that is true of WAV").toContain("无损");
    expect(exportIntro.en.toLowerCase(), "the export section dropped a claim that is true of WAV").toContain("lossless");
    const mp3 = pair("toolbar_export_mp3");
    const mp3Word = mp3.en.match(/MP3/i)?.[0];
    expect(mp3Word, `the menu's MP3 label ("${mp3.en}") no longer names MP3: re-derive this criterion`).toBeTruthy();
    for (const [name, text] of [["the Mix & Export step (zh)", mixStep.zh], ["the export section (zh)", exportIntro.zh], ["the export section (en)", exportIntro.en]] as const) {
      expect(text, `${name} now claims losslessness over a surface that holds ${mp3Word}`).not.toMatch(
        new RegExp(mp3Word!, "i")
      );
    }
    expect(read(MP3_EXPORTER), "the MP3 export left this repo; re-read whether the scope ban still applies").toMatch(/bitrateKbps/);
  });
  it("states, on the last tour card, the measured export count rather than a losslessness claim", () => {
    const containers = ["arrangement-export-menu", "arrangement-export-items", "arrangement-export-progress", "arrangement-export-cancel"];
    const menuIds = [...read(ARRANGEMENT_MENU).matchAll(/data-testid="(arrangement-export-[a-z0-9]+)"/g)]
      .map((match) => match[1]!)
      .filter((id) => !containers.includes(id));
    const scoreIds = [...read(SCORE).matchAll(/data-testid="(score-export-[a-z0-9]+)"/g)].map((match) => match[1]!);
    const count = new Set([...menuIds, ...scoreIds]).size;
    expect(count, "the export surface could not be read: re-derive this criterion").toBeGreaterThan(1);
    const chip = inlinePair(ONBOARDING, "随时按 ?");
    expect(chip.zh, "the last tour card still claims a lossless export over a surface that holds MP3").not.toContain("无损");
    expect(chip.en.toLowerCase(), "the last tour card still claims a lossless export").not.toContain("lossless");
    expect(chip.zh, `the last tour card no longer states the measured export count (${count})`).toContain(String(count));
    expect(chip.en, `the last tour card no longer states the measured export count (${count})`).toContain(String(count));
  });
  it("carries the old wording verbatim, so a revert names itself", () => {
    const oldShare = { zh: "生成包含完整参数的无损压缩 URL 链接分享", en: "Share lossless compressed URLs or export an Ableton project" };
    const oldLive = "提供母带级低延迟无损音质";
    const oldCard = "48kHz / 24-bit";
    const oldChip = { zh: "一键无损导出", en: "Lossless Export" };
    for (const { where, pair: share } of shareSurfaces()) {
      expect(share.zh, `${where} reverted to "${oldShare.zh}"`).not.toContain(oldShare.zh);
      expect(share.en, `${where} reverted to "${oldShare.en}"`).not.toContain(oldShare.en);
    }
    const intro = inlinePair(HELP_CENTER, "Groove 是一款基于 W3C");
    expect(intro.zh, `the Quick Start paragraph reverted to "${oldLive}"`).not.toContain(oldLive);
    const card = inlinePair(HELP_CENTER, "OfflineAudioContext 高速离线精确渲染");
    expect(card.zh, `the WAV card reverted to "${oldCard}"`).not.toContain(oldCard);
    expect(card.en, `the WAV card reverted to "${oldCard}"`).not.toContain(oldCard);
    const chip = inlinePair(ONBOARDING, "随时按 ?");
    expect(chip.zh, `the last tour card reverted to "${oldChip.zh}"`).not.toContain(oldChip.zh);
    expect(chip.en, `the last tour card reverted to "${oldChip.en}"`).not.toContain(oldChip.en);
  });
  it("reads the maker's shipped label and the menu's MP3 label from the locale, not from the copy", () => {
    expect(read("src/i18n/locales/maker.ts"), "the maker's share control moved out of maker.ts").toContain("maker_share_url_copy");
    expect(read("src/i18n/locales/studio.ts"), "the MP3 menu label moved out of studio.ts").toContain("toolbar_export_mp3");
  });
});
