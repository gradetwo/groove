import { performance } from "node:perf_hooks";
import { resolveInstrumentNote } from "../src/audio/sfz/instrument";
import { parseSfz } from "../src/audio/sfz/parse";
import { clickAnalysis } from "../src/audio/analysisMetrics";
import { detectChordName, visiblePitchRange } from "../src/features/sequencer/rollModel";
import { quantizePitchToScale } from "../src/utils/scaleTheory";
import { romanToChord } from "../src/utils/chordTheory";

// 1. Realistic 616-region Salamander-style SFZ (88 keys x 7 velocity layers)
const sfzLines: string[] = ["<global>", "ampeg_release=0.5"];
for (let k = 21; k <= 108; k++) {
  for (let v = 0; v < 7; v++) {
    const lovel = v * 18;
    const hivel = v === 6 ? 127 : (v + 1) * 18 - 1;
    sfzLines.push(
      `<region> lokey=${k} hikey=${k} pitch_keycenter=${k} lovel=${lovel} hivel=${hivel} sample=samples/piano_${k}_v${v + 1}.wav`
    );
  }
}
const sfzText = sfzLines.join("\n");
const asset = { assetId: "salamander-grand", sfz: "salamander.sfz" };

// Warm program parse once
resolveInstrumentNote(asset, sfzText, 60, { velocity: 100, nth: 0 });

// Benchmark 1a: SFZ note resolution (2,371 notes, like 敢当.mid)
const noteSeq = Array.from({ length: 2371 }, (_, i) => ({
  note: 36 + ((i * 7) % 60),
  vel: 40 + ((i * 13) % 85),
  nth: i % 4,
}));
// Warm once for steady-state playback benchmark
for (let w = 0; w < 10; w++) for (const ev of noteSeq) resolveInstrumentNote(asset, sfzText, ev.note, { velocity: ev.vel, nth: ev.nth });

let t0 = performance.now();
let okCount = 0;
const SFZ_RUNS = 100;
for (let r = 0; r < SFZ_RUNS; r++) {
  for (const ev of noteSeq) {
    const res = resolveInstrumentNote(asset, sfzText, ev.note, { velocity: ev.vel, nth: ev.nth });
    if (res.ok) okCount++;
  }
}
const sfzResolveMs = (performance.now() - t0) / SFZ_RUNS;

// Benchmark 1b: parseSfz cold parse
t0 = performance.now();
for (let r = 0; r < 10; r++) parseSfz(sfzText);
const sfzParseMs = (performance.now() - t0) / 10;

// Benchmark 2: detectChordName (50,000 calls)
const chords = [
  [60, 64, 67],
  [60, 63, 67, 70],
  [62, 66, 69, 73, 76],
  [57, 60, 64, 67, 71],
  [65, 68, 71, 74],
  [67, 71, 74, 77],
];
t0 = performance.now();
let chLen = 0;
for (let i = 0; i < 50000; i++) chLen += detectChordName(chords[i % chords.length]).length;
const chordMs = performance.now() - t0;

// Benchmark 3: quantizePitchToScale (200,000 calls)
t0 = performance.now();
let qSum = 0;
for (let i = 0; i < 200000; i++) qSum += quantizePitchToScale(36 + (i % 60), "C#", "minor");
const scaleMs = performance.now() - t0;

// Benchmark 4: romanToChord (50,000 calls)
const romans = ["I", "ii", "iii", "IV", "V7", "vi", "vii°", "bVII", "bVI", "iv", "i", "V"];
t0 = performance.now();
let rLen = 0;
for (let i = 0; i < 50000; i++) rLen += romanToChord(romans[i % romans.length], "F#", i % 2 === 0).displayName.length;
const romanMs = performance.now() - t0;

// Benchmark 5: clickAnalysis (5s stereo @ 44.1kHz = 441,000 samples)
const n = 44100 * 5;
const chL = new Float32Array(n);
const chR = new Float32Array(n);
for (let i = 0; i < n; i++) {
  const s = Math.sin(i * 0.05) * 0.3;
  chL[i] = s;
  chR[i] = s * 0.9;
}
chL[50000] = 0.95;
chL[120000] = -0.95;
t0 = performance.now();
const clicks = clickAnalysis([chL, chR], 44100);
const clickMs = performance.now() - t0;

// Benchmark 6: visiblePitchRange (20,000 notes x 50 calls)
const rollNotes = Array.from({ length: 20000 }, (_, i) => ({
  stepIdx: i,
  midi: 24 + (i % 72),
  gate: 1,
  velocity: 100,
}));
t0 = performance.now();
let prSum = 0;
for (let i = 0; i < 50; i++) {
  const [lo, hi] = visiblePitchRange(rollNotes);
  prSum += lo + hi;
}
const pitchRangeMs = performance.now() - t0;

console.log(
  JSON.stringify(
    {
      sfzResolveMs: +sfzResolveMs.toFixed(4),
      sfzParseMs: +sfzParseMs.toFixed(3),
      chordMs: +chordMs.toFixed(3),
      scaleMs: +scaleMs.toFixed(3),
      romanMs: +romanMs.toFixed(3),
      clickMs: +clickMs.toFixed(3),
      clicks,
      pitchRangeMs: +pitchRangeMs.toFixed(3),
      checksums: { okCount, chLen, qSum, rLen, prSum },
    },
    null,
    2
  )
);
