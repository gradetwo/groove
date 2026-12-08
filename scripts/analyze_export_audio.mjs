#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const value = (name, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  return index !== -1 && argv[index + 1] ? argv[index + 1] : fallback;
};
const JSON_OUT = flag("--json");
const STEM_TRACKS = value("--stem-tracks", "kick,hihat,lead,chords") .split(",")
  .map((track) => track.trim())
  .filter(Boolean);
const ONLY = value("--only", "") .split(",")
  .map((id) => id.trim())
  .filter(Boolean);
const BUS_COMP_RELEASE = Number(value("--bus-comp-release", "0")) || 0;
const NO_NOTE_VARIATION = process.argv.includes("--no-note-variation");
const BUS_COMP_THRESHOLD = value("--bus-comp-threshold", "");
const BUS_COMP_RATIO = value("--bus-comp-ratio", "");
const BARS = Number(value("--bars", "1"));
const PORT = Number(value("--port", "5321"));
const OUT_JSON = value("--out", "scratch/export-audio-audit.json");
function startDevServer() {
  return new Promise((resolve, reject) => {
    const viteBin = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
    const child = spawn(process.execPath, [viteBin, "--port", String(PORT), "--strictPort"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const onData = (chunk) => {
      output += chunk.toString();
      if (/Local:\s+http/.test(output) || /ready in/.test(output)) resolve(child);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", reject);
    child.on("exit", (code) => reject(new Error(`vite exited early (${code}):\n${output}`)));
    setTimeout(() => reject(new Error(`vite did not become ready in 60s:\n${output}`)), 60000);
  });
}
async function measureGenre(page, genreId, bars, soloTracks) {
  return page.evaluate(
    async ({ id, bars: barsArg, soloTracks, busCompRelease, busCompThreshold, busCompRatio, noNoteVariation }) => {
      const [wav, genresModule, mixModule, loudness, timbre, metrics, trackUtils, noteEvents, sidechain] = await Promise.all([
        import("/src/audio/WavExporter.ts"),
        import("/src/data/genres/index.ts"),
        import("/src/data/genreMix.ts"),
        import("/src/test/helpers/loudness.ts"),
        import("/src/test/helpers/timbre.ts"),
        import("/src/audio/analysisMetrics.ts"),
        import("/src/utils/trackUtils.ts"),
        import("/src/audio/noteEvents.ts"),
        import("/src/audio/sidechain.ts"),
      ]);
      const genre = genresModule.ALL_GENRES.find((g) => g.id === id);
      if (!genre) throw new Error(`unknown genre: ${id}`);
      const pattern = mixModule.patternFromGenre(genre);
      const drumKit = trackUtils.getDefaultDrumKitForGenre(genre);
      const renderMaster = async () => {
        let kind = "fallback";
        const rendered = await wav.renderPatternOffline(pattern, {
        ...(noNoteVariation ? { noteVariation: false } : {}),
          bars: barsArg,
          drumKit,
          onLimiterKind: (value) => {
            kind = value;
          },
        });
        const renderedChannels = [];
        for (let c = 0; c < rendered.numberOfChannels; c += 1) renderedChannels.push(rendered.getChannelData(c));
        return { rendered, renderedChannels, kind };
      };
      const TAIL_CLAIM_DB = -60;
      let tailRenders = 1;
      await renderMaster();
      const first = await renderMaster();
      let buffer = first.rendered;
      let channels = first.renderedChannels;
      let limiterKind = first.kind;
      const rate = buffer.sampleRate;
      let tailRmsDb = metrics.tailRmsDb(channels, rate, 50);
      if (tailRmsDb > TAIL_CLAIM_DB) {
        const confirmation = await renderMaster();
        tailRenders = 2;
        const confirmed = metrics.tailRmsDb(confirmation.renderedChannels, confirmation.rendered.sampleRate, 50);
        tailRmsDb = Math.max(tailRmsDb, confirmed);
      }
      const shape = timbre.fingerprintChannels(channels, rate);
      const integratedLufs = loudness.measureLoudness(channels, rate).integratedLufs;
      const bands = shape.bandDb;
      const topShareDb = bands.slice(-3).reduce((acc, db) => acc + 10 ** (db / 10), 0);
      const velocities = pattern.tracks.flatMap((track) => (track.velocity ?? []).filter((_, i) => track.steps[i]));
      const uniqueVelocities = new Set(velocities);
      const mix = mixModule.resolveGenreMix(id);
      const stepSec = 60 / (pattern.bpm || 120) / 4;
      const measureSwing = (stemChannels, rate) => {
        const onsets = metrics.onsetTimesMs(stemChannels, rate);
        const offsets = [];
        for (const ms of onsets) {
          const steps = ms / 1000 / stepSec;
          const nearest = Math.round(steps);
          if (nearest % 4 !== 0 && Math.abs(steps - nearest) < 0.35) {
            offsets.push((steps - nearest) * stepSec * 1000);
          }
        }
        if (!offsets.length) return null;
        const mean = offsets.reduce((a, b) => a + b, 0) / offsets.length;
        return { samples: offsets.length, meanOffsetMs: Math.round(mean * 100) / 100 };
      };
      const stems = {};
      const stemIds = soloTracks && soloTracks.length ? soloTracks : pattern.tracks.map((t) => t.track_id);
      for (const trackId of stemIds) {
        const solo = {
          ...pattern,
          tracks: pattern.tracks.map((track) =>
            track.track_id === trackId
              ? track
              : {
                  ...track,
                  steps: track.steps.map(() => 0),
                  velocity: track.velocity ? track.velocity.map(() => 0) : undefined,
                  gate: track.gate ? track.gate.map(() => 0) : undefined,
                }
          ),
        };
        let stemBuffer;
        try {
          stemBuffer = await wav.renderPatternOffline(solo, { bars: barsArg, drumKit });
        } catch {
          continue;
        }
        const stemChannels = [];
        for (let c = 0; c < stemBuffer.numberOfChannels; c += 1) stemChannels.push(stemBuffer.getChannelData(c));
        const stemsTrackId = trackId;
        const stemShape = timbre.fingerprintChannels(stemChannels, stemBuffer.sampleRate);
        const stemTop = stemShape.bandDb.slice(-3).reduce((acc, db) => acc + 10 ** (db / 10), 0);
        const onsets = metrics.onsetTimesMs(stemChannels, stemBuffer.sampleRate);
        const stabMove = await (async () => {
          const track = pattern.tracks.find((t) => (t.track_id || "").toLowerCase() === stemsTrackId);
          if (!track) return null;
          const trackIndex = pattern.tracks.indexOf(track);
          const trackLength = track.trackLength > 0 ? track.trackLength : track.steps.length;
          const patternSteps = pattern.totalSteps > 0 ? pattern.totalSteps : trackLength || 16;
          const stepDurSec = 60 / Math.max(20, Math.min(300, pattern.bpm || 120)) / 4;
          const rawSwing = pattern.swing ? (pattern.swing > 1 ? pattern.swing / 100 : pattern.swing) : 0;
          const swingAmount = Math.max(0, Math.min(0.75, rawSwing + (track.swing ?? 0) / 100));
          const stabSeed = noteEvents.patternSeed(pattern);
          const gridAt = (sampleRate) => {
            const byKey = new Map();
            for (let step = 0; step < patternSteps * barsArg; step += 1) {
              const idx = trackLength > 0 ? step % trackLength : step;
              if (!(track.steps[idx] > 0)) continue;
              if (!noteEvents.probabilityPasses(track.probability?.[idx], stabSeed, trackIndex, idx)) continue;
              const swingOffset = step % 2 === 1 && swingAmount > 0 ? swingAmount * 0.5 * stepDurSec : 0;
              const at = Math.round((step * stepDurSec + swingOffset) * sampleRate);
              const voicing = track.pitches?.[idx];
              const velocity = track.velocity?.[idx] ?? 0;
              const key = `${
                voicing && voicing.length ? `v:${voicing.join("-")}` : `p:${track.pitch?.[idx] ?? 0}`
              }@${Math.round(velocity)}`;
              if (!byKey.has(key)) byKey.set(key, []);
              byKey.get(key).push(at);
            }
            return byKey;
          };
          const settledMedian = (channels, sampleRate) => {
            const byKey = gridAt(sampleRate);
            const start = Math.round(sampleRate * 0.09);
            const windowSamples = Math.round(sampleRate * 0.03);
            const moves = [];
            const distances = [];
            let hits = 0;
            for (const positions of byKey.values()) {
              const shapes = [];
              for (const at of positions) {
                const from = at + start;
                if (from <= 0 || from + windowSamples > (channels[0]?.length ?? 0)) continue;
                const window = channels.map((channel) => channel.subarray(from, from + windowSamples));
                const shape = timbre.fingerprintChannels(window, sampleRate);
                if (shape.centroidHz > 0) shapes.push(shape);
              }
              hits += shapes.length;
              for (let i = 1; i < shapes.length; i += 1) {
                if (!(shapes[i - 1].centroidHz > 0)) continue;
                moves.push(((Math.abs(shapes[i].centroidHz - shapes[i - 1].centroidHz) / shapes[i - 1].centroidHz) * 100));
                distances.push(timbre.fingerprintDistance(shapes[i - 1], shapes[i]));
              }
            }
            if (moves.length < 3) return null;
            const sorted = [...moves].sort((a, b) => a - b);
            const at = (q) =>
              Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] * 100) / 100;
            const sortedDistances = [...distances].sort((a, b) => a - b);
            const atDistance = (q) =>
              Math.round((sortedDistances[Math.min(sortedDistances.length - 1, Math.floor(q * sortedDistances.length))] ?? 0) * 1000) / 1000;
            return {
              hits,
              comparisons: moves.length,
              medianPct: at(0.5),
              p25Pct: at(0.25),
              maxPct: Math.round(sorted[sorted.length - 1] * 100) / 100,
              medianDistanceDb: sortedDistances.length ? atDistance(0.5) : null,
            };
          };
          const shippingOn = settledMedian(stemChannels, stemBuffer.sampleRate);
          if (!shippingOn) return null;
          const renderSettled = async (options) => {
            try {
              const buffer = await wav.renderPatternOffline(solo, { bars: barsArg, drumKit, ...options });
              const channels = [];
              for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c));
              return settledMedian(channels, buffer.sampleRate);
            } catch {
              return null;
            }
          };
          const shippingOff = await renderSettled({ noteVariation: false });
          let nativeOn = null;
          let nativeOff = null;
          try {
            const gs1 = await import("/src/audio/gs1/gs1Tracks.ts");
            gs1.setGs1RoutingEnabled(false);
            nativeOn = await renderSettled({});
            nativeOff = await renderSettled({ noteVariation: false });
            gs1.setGs1RoutingEnabled(true);
          } catch {
            nativeOn = null;
            nativeOff = null;
          }
          const delta = (a, b) =>
            a && b && Number.isFinite(a.medianPct) && Number.isFinite(b.medianPct)
              ? Math.round((a.medianPct - b.medianPct) * 100) / 100
              : null;
          return {
            ...shippingOn,
            shippingMedianPct: shippingOn.medianPct,
            shippingControlPct: shippingOff?.medianPct ?? null,
            shippingDeltaPct: delta(shippingOn, shippingOff),
            nativeMedianPct: nativeOn?.medianPct ?? null,
            nativeControlPct: nativeOff?.medianPct ?? null,
            nativeDeltaPct: delta(nativeOn, nativeOff),
            nativeDistanceDb: nativeOn?.medianDistanceDb ?? null,
            nativeControlDistanceDb: nativeOff?.medianDistanceDb ?? null,
          };
        })();
        const intervals = onsets.slice(1).map((ms, i) => ms - onsets[i]).filter((ms) => ms > 20);
        const even = intervals.filter((_, i) => i % 2 === 0);
        const odd = intervals.filter((_, i) => i % 2 === 1);
        const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
        const meanEven = mean(even);
        const meanOdd = mean(odd);
        stems[trackId] = {
          truePeakDb: loudness.truePeakDbChannels(stemChannels),
          samplePeakDb: metrics.samplePeakDb(stemChannels),
          clippedSamples: metrics.clippedSampleCount(stemChannels),
          centroidHz: stemShape.centroidHz,
          topBandShareDb: 10 * Math.log10(Math.max(stemTop, 1e-12)),
          clicks: metrics.clickAnalysis(stemChannels, stemBuffer.sampleRate, { factor: 6 }),
          onsetCount: onsets.length,
          stabMove,
          swingRatio: meanEven && meanOdd ? meanEven / meanOdd : null,
          swingOffsetMs: measureSwing(stemChannels, stemBuffer.sampleRate)?.meanOffsetMs ?? null,
          swingSamples: measureSwing(stemChannels, stemBuffer.sampleRate)?.samples ?? 0,
          correlation: stemChannels.length > 1 ? metrics.channelCorrelation(stemChannels[0], stemChannels[1]) : 1,
          sideToMidDb: metrics.sideToMidDb(stemChannels),
        };
      }
      const velocityByTrack = Object.fromEntries(
        pattern.tracks.map((track) => {
          const on = track.steps.map((step, index) => (step ? track.velocity?.[index] ?? 100 : null)).filter((v) => v !== null);
          return [track.track_id, on.length ? { min: Math.min(...on), max: Math.max(...on), distinct: new Set(on).size, onsets: on.length } : null];
        })
      );
      const pitchByTrack = Object.fromEntries(
        pattern.tracks
          .filter((track) => track.pitch?.some((p) => p !== null))
          .map((track) => {
            const notes = track.pitch.filter((p) => p !== null);
            return [
              track.track_id,
              { distinct: new Set(notes).size, min: Math.min(...notes), max: Math.max(...notes), changes: notes.filter((p, i) => i > 0 && p !== notes[i - 1]).length },
            ];
          })
      );
      const measureDuck = async () => {
        const bassTrack = pattern.tracks.find((t) => t.track_id === "bass");
        const kickTrack = pattern.tracks.find((t) => t.track_id === "kick");
        if (!bassTrack || !kickTrack) return null;
        const kickIdx = pattern.tracks.indexOf(kickTrack);
        const only = (keep) => ({
          ...pattern,
          tracks: pattern.tracks.map((t) =>
            keep.includes(t.track_id)
              ? t
              : { ...t, steps: t.steps.map(() => 0), gate: t.gate ? t.gate.map(() => 0) : undefined }
          ),
        });
        const kickSilentStates = () =>
          pattern.tracks.map((t) => ({
            mute: false,
            solo: false,
            volume: t.track_id === "kick" ? 0 : Number.isFinite(t.volume) ? t.volume : 0.8,
            pan: Number.isFinite(t.pan) ? t.pan : 0,
            sendA: t.track_id === "kick" ? 0 : Number.isFinite(t.sendA) ? t.sendA : 0,
            sendB: t.track_id === "kick" ? 0 : Number.isFinite(t.sendB) ? t.sendB : 0,
          }));
        const compRelease = {
          ...(busCompRelease > 0 ? { masterBusCompReleaseSec: busCompRelease } : {}),
          ...(busCompThreshold !== "" ? { masterBusCompThresholdDb: Number(busCompThreshold) } : {}),
          ...(busCompRatio !== "" ? { masterBusCompRatio: Number(busCompRatio) } : {}),
        };
        const renderPair = (busComp, ceilingLifted) =>
          Promise.all([
            wav
              .renderPatternOffline(only(["bass", "kick"]), { bars: barsArg, trackStates: kickSilentStates(), masterBusCompEnabled: busComp, ...compRelease, limiterCeilingDb: ceilingLifted ? 12 : undefined })
              .catch(() => null),
            wav
              .renderPatternOffline(only(["bass"]), { bars: barsArg, trackStates: kickSilentStates(), masterBusCompEnabled: busComp, ...compRelease, limiterCeilingDb: ceilingLifted ? 12 : undefined })
              .catch(() => null),
          ]);
        const [
          [pureDucked, pureControl],
          [compDucked, compControl],
          [ceilingDucked, ceilingControl],
          [fullDucked, fullControl],
          kickSolo,
        ] = await Promise.all([
          renderPair(false, true),
          renderPair(true, true),
          renderPair(false, false),
          renderPair(true, false),
          wav.renderPatternOffline(only(["kick"]), { bars: barsArg }).catch(() => null),
        ]);
        if (!pureDucked || !pureControl || !fullDucked || !fullControl || !kickSolo) return null;
        const rate = pureDucked.sampleRate;
        const rms = (data, from, to) => {
          let sum = 0;
          const start = Math.max(0, from);
          const end = Math.min(data.length, to);
          for (let i = start; i < end; i += 1) sum += data[i] * data[i];
          return Math.sqrt(sum / Math.max(1, end - start));
        };
        const clampSwing = (value) => Math.max(0, Math.min(0.75, Number.isFinite(value) ? value : 0));
        const bpm = Math.max(20, Math.min(300, pattern.bpm || 120));
        const stepDur = 60 / bpm / 4;
        const swing = clampSwing(pattern.swing ? (pattern.swing > 1 ? pattern.swing / 100 : pattern.swing) : 0);
        const effectiveSwing = clampSwing(swing + (kickTrack.swing ?? 0) / 100);
        const patternSteps = pattern.totalSteps > 0 ? pattern.totalSteps : kickTrack.steps.length || 16;
        const kickLength = kickTrack.trackLength > 0 ? kickTrack.trackLength : kickTrack.steps.length;
        const seed = noteEvents.patternSeed(pattern);
        const windowSamples = Math.round(rate * 0.005);
        const stepSamples = Math.max(1, Math.round(rate * 0.001));
        const scanSamples = Math.round(rate * 0.06);
        const grid = [];
        for (let step = 0; step < patternSteps * barsArg; step++) {
          const stepIdx = kickLength > 0 ? step % kickLength : step;
          if (!(kickTrack.steps[stepIdx] > 0)) continue;
          if (!noteEvents.probabilityPasses(kickTrack.probability?.[stepIdx], seed, kickIdx, stepIdx)) continue;
          const swingOffset = step % 2 === 1 && effectiveSwing > 0 ? effectiveSwing * 0.5 * stepDur : 0;
          const at = Math.round((step * stepDur + swingOffset) * rate);
          if (at + scanSamples >= pureDucked.length) break;
          grid.push(at);
        }
        const kickAudio = kickSolo.getChannelData(0);
        const kickPeak = kickAudio.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
        const energyOnsets = grid.filter(
          (at) => kickPeak > 0 && rms(kickAudio, at, at + scanSamples) > kickPeak * 0.01
        ).length;
        const ratiosFor = (duckedBuffer, controlBuffer) => {
          const ducked = duckedBuffer.getChannelData(0);
          const unducked = controlBuffer.getChannelData(0);
          const floor = Math.max(1e-3, rms(unducked, 0, unducked.length) * 0.15);
          const dips = [];
          let louderOnsets = 0;
          for (const at of grid) {
            let deepest = null;
            let windows = 0;
            for (let start = at; start + windowSamples <= at + scanSamples; start += stepSamples) {
              const reference = rms(unducked, start, start + windowSamples);
              if (reference <= floor) continue;
              const ratio = 20 * Math.log10(Math.max(rms(ducked, start, start + windowSamples), 1e-9) / reference);
              deepest = deepest === null ? ratio : Math.min(deepest, ratio);
              windows += 1;
            }
            if (deepest === null || windows < 2) continue;
            dips.push(deepest);
            if (deepest > 0) louderOnsets += 1;
          }
          if (!dips.length) return { onsets: 0, meanDb: 0 };
          const sorted = [...dips].sort((a, b) => a - b);
          return {
            onsets: dips.length,
            meanDb: Math.round((dips.reduce((a, b) => a + b, 0) / dips.length) * 100) / 100,
            medianDb: Math.round(sorted[Math.floor(sorted.length / 2)] * 100) / 100,
            minDb: Math.round(sorted[0] * 100) / 100,
            louderOnsets,
          };
        };
        const rmsOf = (buffer) => rms(buffer.getChannelData(0), 0, buffer.getChannelData(0).length);
        const levels = {
          pureDucked: Math.round(rmsOf(pureDucked) * 1e6) / 1e6,
          pureControl: Math.round(rmsOf(pureControl) * 1e6) / 1e6,
          compDucked: compDucked ? Math.round(rmsOf(compDucked) * 1e6) / 1e6 : null,
          compControl: compControl ? Math.round(rmsOf(compControl) * 1e6) / 1e6 : null,
          ceilingDucked: ceilingDucked ? Math.round(rmsOf(ceilingDucked) * 1e6) / 1e6 : null,
          fullDucked: Math.round(rmsOf(fullDucked) * 1e6) / 1e6,
          fullControl: Math.round(rmsOf(fullControl) * 1e6) / 1e6,
        };
        const pure = ratiosFor(pureDucked, pureControl);
        const comp = compDucked && compControl ? ratiosFor(compDucked, compControl) : null;
        const ceiling = ceilingDucked && ceilingControl ? ratiosFor(ceilingDucked, ceilingControl) : null;
        const full = ratiosFor(fullDucked, fullControl);
        return {
          kickSteps: grid.length,
          kickOnsets: energyOnsets,
          duckOnsets: pure.onsets,
          envelopeHold3DbMs: (() => {
            const shape = sidechain.resolveKickDuckShape(pattern.genre_id, 1);
            let held = 0;
            for (let t = 0; t < shape.releaseSec; t += 0.0005) {
              if (20 * Math.log10(Math.max(sidechain.duckGainAt(shape, t), 1e-9)) <= -3) held += 0.5;
            }
            return Math.round(held * 10) / 10;
          })(),
          duckDb: pure.meanDb,
          duckMedianDb: pure.medianDb,
          duckMinDb: pure.minDb,
          duckLouderOnsets: pure.louderOnsets ?? 0,
          duckLevels: levels,
          duckCompDb: comp ? comp.meanDb : null,
          duckCompMedianDb: comp ? comp.medianDb : null,
          duckCeilingDb: ceiling ? ceiling.meanDb : null,
          duckCeilingMedianDb: ceiling ? ceiling.medianDb : null,
          duckMasterDb: full.meanDb,
          duckMasterMedianDb: full.medianDb,
          duckMasterMinDb: full.minDb,
        };
      };
      const duck = await measureDuck();
      const stabVariation = (() => {
        const candidates = ["chords", "lead"]
          .map((lane) => ({ lane, move: stems[lane]?.stabMove }))
          .filter((entry) => entry.move && Number.isFinite(entry.move.nativeDistanceDb));
        if (!candidates.length) return null;
        const best = candidates.sort((a, b) => b.move.comparisons - a.move.comparisons)[0];
        const distanceDb = best.move.nativeDistanceDb;
        const controlDistanceDb = best.move.nativeControlDistanceDb;
        return {
          lane: best.lane,
          comparisons: best.move.comparisons,
          distanceDb,
          controlDistanceDb,
          ratio:
            Number.isFinite(controlDistanceDb) && controlDistanceDb > 0
              ? Math.round((distanceDb / controlDistanceDb) * 100) / 100
              : null,
          shippingDeltaDb: null,
        };
      })();
      const bandCentres = timbre.TIMBRE_BAND_CENTRES_HZ;
      const midBands = bands.map((db, i) => ({ hz: bandCentres[i], db })).filter((b) => b.hz >= 200 && b.hz <= 2000);
      return {
        id,
        musical: {
          stabVariation,
          velocityByTrack,
          pitchByTrack,
          swing: { declared: pattern.swing ?? 0 },
          duck,
          midBandShareDb: 10 * Math.log10(midBands.reduce((acc, b) => acc + 10 ** (b.db / 10), 0)),
          midBands,
          panSends: Object.fromEntries(
            pattern.tracks.map((track) => [track.track_id, { pan: track.pan ?? 0, sendA: track.sendA ?? 0, sendB: track.sendB ?? 0 }])
          ),
        },
        stems,
        bpm: pattern.bpm,
        bars: barsArg,
        durationSec: buffer.duration,
        sampleRate: rate,
        limiterKind,
        maxStepDb: metrics.maxStepDb(channels),
        medianStepDb: metrics.medianStepDb(channels),
        stepOutliers: metrics.stepOutlierCount(channels),
        clicks: metrics.clickAnalysis(channels, rate, { factor: 6 }),
        centroidHz: shape.centroidHz,
        rolloffBand: shape.rolloffBand,
        topBandShareDb: 10 * Math.log10(Math.max(topShareDb, 1e-12)),
        truePeakDb: loudness.truePeakDbChannels(channels),
        samplePeakDb: metrics.samplePeakDb(channels),
        clippedSamples: metrics.clippedSampleCount(channels),
        integratedLufs,
        lraLu: Math.round(loudness.measureLoudnessRange(channels, rate) * 10) / 10,
        channelCount: buffer.numberOfChannels,
        correlation: channels.length > 1 ? metrics.channelCorrelation(channels[0], channels[1]) : 1,
        sideToMidDb: metrics.sideToMidDb(channels),
        tailRmsDb,
        tailRelativeDb:
          Number.isFinite(tailRmsDb) && Number.isFinite(integratedLufs)
            ? Math.round((tailRmsDb - (integratedLufs + 3)) * 10) / 10
            : null,
        tailRenders,
        finalPeakDb: metrics.finalPeakDb(channels, rate, 5),
        decayShapeRatio: metrics.decayShapeRatio(channels, rate),
        velocityMin: velocities.length ? Math.min(...velocities) : null,
        velocityMax: velocities.length ? Math.max(...velocities) : null,
        velocityUnique: uniqueVelocities.size,
        declaredSwing: pattern.swing ?? 0,
        tracksWithSwing: pattern.tracks.filter((t) => (t.swing ?? 0) !== 0).length,
        tracksWithPan: pattern.tracks.filter((t) => (t.pan ?? 0) !== 0).length,
        tracksWithWidePan: pattern.tracks.filter((t) => Math.abs(t.pan ?? 0) >= 0.4).length,
        tracksWithReverb: pattern.tracks.filter((t) => (t.sendA ?? 0) > 0).length,
        tracksWithDelay: pattern.tracks.filter((t) => (t.sendB ?? 0) > 0).length,
        mixSends: mix
          ? Object.values(mix).filter((lane) => (lane.sendA ?? 0) > 0 || (lane.sendB ?? 0) > 0).length
          : null,
        trackCount: pattern.tracks.length,
      };
    },
    { id: genreId, bars, soloTracks, busCompRelease: BUS_COMP_RELEASE, busCompThreshold: BUS_COMP_THRESHOLD, busCompRatio: BUS_COMP_RATIO, noNoteVariation: NO_NOTE_VARIATION }
  );
}
export const MIN_LANE_SPREAD = 15;
const CLAIMS = {
  clicks: (row) => (row.clicks?.count ?? 0) > 0,
  harshHats: (row) => (row.stems?.hihat?.topBandShareDb ?? -99) > -12,
  harshLead: (row) => Math.max(row.stems?.lead?.topBandShareDb ?? -99, row.stems?.chords?.topBandShareDb ?? -99) > -14,
  flatVelocity: (row) => (row.velocityUnique ?? 0) <= 1,
  overTruePeak: (row) => row.truePeakDb > 0,
  clipped: (row) => row.clippedSamples > 0,
  mono: (row) => row.correlation > 0.98 && row.sideToMidDb < -30,
  dryPattern: (row) => row.tracksWithReverb === 0 && row.tracksWithDelay === 0,
  cutTail: (row) => row.tailRmsDb > -60,
  swingNotAudible: (row) =>
    (row.declaredSwing ?? 0) >= 20 && row.stems?.kick?.swingRatio != null && Math.abs(row.stems.kick.swingRatio - 1) < 0.05,
  noSwing: (row) => row.declaredSwing === 0 && row.tracksWithSwing === 0,
  flatTracks: (row) => {
    const rows = Object.values(row.musical?.velocityByTrack ?? {}).filter(Boolean);
    return rows.length > 0 && rows.filter((v) => v.distinct <= 1).length >= 4;
  },
  inaudibleSwing: (row) => {
    const declared = row.musical?.swing?.declared ?? 0;
    if (declared < 20) return false;
    const offsets = Object.values(row.stems ?? {})
      .map((stem) => stem.swingOffsetMs)
      .filter((value) => value !== null && value !== undefined);
    if (!offsets.length) return true;
    return Math.max(...offsets.map(Math.abs)) < 3;
  },
  weakDuck: (row) => {
    const duck = row.musical?.duck;
    return Boolean(duck) && duck.duckOnsets > 0 && (duck.duckMedianDb ?? 0) > -3;
  },
  duckErasedInMaster: (row) => {
    const duck = row.musical?.duck;
    if (!duck || duck.duckOnsets <= 0) return false;
    return (duck.duckMedianDb ?? 0) <= -3 && (duck.duckMasterMedianDb ?? 0) > -1.5;
  },
  thinDynamics: (row) => {
    const lanes = ["snare", "hihat"]
      .map((id) => row.musical?.velocityByTrack?.[id])
      .filter((lane) => lane && lane.onsets > 0);
    if (!lanes.length) return false;
    return lanes.some((lane) => lane.max - lane.min < MIN_LANE_SPREAD);
  },
  thinMids: (row) => (row.musical?.midBandShareDb ?? 0) < -6,
  staticHarmony: (row) => {
    const chords = row.musical?.pitchByTrack?.chords;
    return Boolean(chords) && chords.distinct <= 1;
  },
  narrowStereo: (row) => row.correlation > 0.98,
  sideTooHot: (row) => row.sideToMidDb > -8,
};
const fmt = (value, digits = 1) => (value == null || !Number.isFinite(value) ? "-" : value.toFixed(digits));
(async () => {
  const baseUrl = `http://127.0.0.1:${PORT}`;
  const server = await startDevServer();
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  const allIds = await page.evaluate(async () => {
    const { ALL_GENRES } = await import("/src/data/genres/index.ts");
    return ALL_GENRES.map((g) => g.id);
  });
  const ids = ONLY.length ? allIds.filter((id) => ONLY.includes(id)) : allIds;
  if (!ids.length) throw new Error("no genres matched");
  const unmatched = ONLY.filter((id) => !allIds.includes(id));
  if (unmatched.length) {
    console.error(`⚠️  ${unmatched.length} requested genre id(s) do not exist and were skipped: ${unmatched.join(", ")}`);
  }
  const RELOAD_EVERY = 1;
  const reloadPage = async () => {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  };
  const rows = [];
  for (const [index, id] of ids.entries()) {
    if (index > 0 && index % RELOAD_EVERY === 0) await reloadPage();
    try {
      rows.push(await measureGenre(page, id, BARS, STEM_TRACKS));
    } catch (error) {
      rows.push({ id, error: String(error).slice(0, 200) });
    }
  }
  await browser.close();
  server.kill("SIGTERM");
  const good = rows.filter((row) => !row.error);
  if (!JSON_OUT) {
    console.log("\n🎧 EXPORT AUDIO AUDIT");
    console.log(`   ${good.length}/${rows.length} genres rendered · bars=${BARS} · export defaults\n`);
    console.log(
      "   genre".padEnd(26) +
        "clicks".padEnd(9) +
        "topBand".padEnd(9) +
        "truePk".padEnd(9) +
        "corr".padEnd(7) +
        "tailRms".padEnd(9) +
        "LRA".padEnd(7) +
        "vel".padEnd(9) +
        "swing"
    );
    for (const row of good.slice(0, ONLY.length ? good.length : 12)) {
      console.log(
        `   ${row.id.padEnd(24)}${fmt(row.clicks?.worstDb).padEnd(9)}${row.topBandShareDb.toFixed(1).padEnd(9)}` +
          `${row.truePeakDb.toFixed(2).padEnd(9)}${row.correlation.toFixed(3).padEnd(7)}${row.tailRmsDb.toFixed(1).padEnd(9)}` +
          `${fmt(row.lraLu).padEnd(7)}` +
          `${`${row.velocityMin ?? "-"}-${row.velocityMax ?? "-"}(${row.velocityUnique})`.padEnd(9)}${row.declaredSwing}`
      );
    }
    if (!ONLY.length && good.length > 12) console.log(`   … ${good.length - 12} more genres in the JSON`);
    console.log("\n   claim".padEnd(26) + "confirmed".padEnd(12) + "worst");
    for (const [name, test] of Object.entries(CLAIMS)) {
      const hits = good.filter(test);
      let detail = "";
      if (name === "clicks" && hits.length) {
        const row = hits.reduce((a, b) => ((a.clicks?.worstDb ?? 0) > (b.clicks?.worstDb ?? 0) ? a : b));
        detail = `${row.id} worst +${fmt(row.clicks.worstDb)} dB above local floor, ${row.clicks.count} samples`;
      } else if (name === "harshHats" && hits.length) {
        const row = hits.reduce((a, b) => ((a.stems?.hihat?.topBandShareDb ?? -99) > (b.stems?.hihat?.topBandShareDb ?? -99) ? a : b));
        detail = `${row.id} hat top-3 bands ${fmt(row.stems.hihat.topBandShareDb)} dB, centroid ${fmt(row.stems.hihat.centroidHz, 0)} Hz`;
      } else if (name === "harshLead" && hits.length) {
        const row = hits.reduce((a, b) => Math.max(a.stems?.lead?.topBandShareDb ?? -99, a.stems?.chords?.topBandShareDb ?? -99) > Math.max(b.stems?.lead?.topBandShareDb ?? -99, b.stems?.chords?.topBandShareDb ?? -99) ? a : b);
        detail = `${row.id} melodic top-3 bands ${fmt(Math.max(row.stems?.lead?.topBandShareDb ?? -99, row.stems?.chords?.topBandShareDb ?? -99))} dB`;
      } else if (name === "overTruePeak" && hits.length) {
        const row = hits.reduce((a, b) => (a.truePeakDb > b.truePeakDb ? a : b));
        detail = `${row.id} ${fmt(row.truePeakDb, 2)} dBTP`;
      } else if (name === "clipped" && hits.length) {
        const row = hits.reduce((a, b) => (a.clippedSamples > b.clippedSamples ? a : b));
        detail = `${row.id} ${row.clippedSamples} samples pinned`;
      } else if (name === "mono" && hits.length) {
        detail = `${hits.length} genres: correlation \u2265 0.98 with side below -30 dB (e.g. ${hits[0].id})`;
      } else if (name === "cutTail" && hits.length) {
        const row = hits.reduce((a, b) => (a.tailRmsDb > b.tailRmsDb ? a : b));
        detail = `${row.id} ${fmt(row.tailRmsDb)} dBFS in the last 50 ms (final peak ${fmt(row.finalPeakDb)})`;
      } else if (name === "flatVelocity" && hits.length) {
        detail = `${hits.length} genres carry a single velocity, e.g. ${hits[0].id}`;
      } else if (name === "dryPattern" && hits.length) {
        detail = `${hits.length}/${good.length} patterns use no reverb or delay send at all`;
      } else if (name === "swingNotAudible" && hits.length) {
        const row = hits[0];
        detail = `e.g. ${row.id}: declares swing ${row.declaredSwing}, kick intervals ratio ${fmt(row.stems?.kick?.swingRatio, 3)}`;
      }
      console.log(`   ${name.padEnd(24)}${String(hits.length).padEnd(12)}${detail}`);
    }
    if (ONLY.length) {
      console.log("\n   stem detail (bars=" + BARS + ")");
      for (const row of good) {
        for (const [track, stem] of Object.entries(row.stems ?? {})) {
          console.log(
            `   ${row.id}/${track}`.padEnd(32) +
              `peak ${fmt(stem.truePeakDb, 2)} dBTP`.padEnd(20) +
              `top3 ${fmt(stem.topBandShareDb)} dB`.padEnd(16) +
              `centroid ${fmt(stem.centroidHz, 0)} Hz`.padEnd(20) +
              `clicks ${stem.clicks.count}`.padEnd(12) +
              `onsets ${stem.onsetCount}`.padEnd(12) +
              `swing ${fmt(stem.swingRatio, 3)}`
          );
        }
      }
    }
  }
  fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
  fs.writeFileSync(OUT_JSON, JSON.stringify({ bars: BARS, rows }, null, 2));
  if (JSON_OUT) console.log(JSON.stringify({ rows }, null, 2));
  else console.log(`\n   full rows → ${OUT_JSON}`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
