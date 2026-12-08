const state = { options: null, fixture: null, whole: null, chunkA: null, arms: [] };
const channelData = (buffer) => {
  const out = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) out.push(buffer.getChannelData(c));
  return out;
};
const peakOf = (buffer) => {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i += 1) {
      const value = Math.abs(data[i]);
      if (value > peak) peak = value;
    }
  }
  return peak;
};
const bandDistance = (a, b) => {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let k = 0; k < n; k += 1) sum += Math.abs(a[k] - b[k]);
  return n > 0 ? sum / n : 0;
};
const maxBandDelta = (a, b) => {
  let worst = 0;
  let at = -1;
  for (let k = 0; k < Math.min(a.length, b.length); k += 1) {
    const delta = Math.abs(a[k] - b[k]);
    if (delta > worst) {
      worst = delta;
      at = k;
    }
  }
  return { worst, at };
};
const timedRender = async (run) => {
  const sink = { phases: {}, meta: {}, onPhase() {} };
  globalThis.__grooveRenderTimings = sink;
  const started = performance.now();
  try {
    const value = await run();
    return { value, wallMs: performance.now() - started, phases: { ...sink.phases }, meta: { ...sink.meta } };
  } finally {
    delete globalThis.__grooveRenderTimings;
  }
};
const sumPhases = (arms) => {
  const totals = {};
  for (const arm of arms) {
    for (const [name, ms] of Object.entries(arm.phases ?? {})) totals[name] = (totals[name] ?? 0) + ms;
  }
  return totals;
};
const seamStats = (channels, seams) => {
  let worstStep = 0;
  let worstAt = -1;
  let maxSample = 0;
  for (const seam of seams) {
    const from = Math.max(1, seam.at - 2048);
    const to = Math.min(channels[0].length - 1, seam.at + seam.frames + 2048);
    for (let c = 0; c < channels.length; c += 1) {
      const data = channels[c];
      for (let i = from; i <= to; i += 1) {
        const step = Math.abs(data[i] - data[i - 1]);
        if (step > worstStep) {
          worstStep = step;
          worstAt = i - seam.at;
        }
        const value = Math.abs(data[i]);
        if (value > maxSample) maxSample = value;
      }
    }
  }
  return { worstStep, worstAt, maxSample };
};
const worstDifference = (a, b, sampleRate, seams = []) => {
  let worst = 0;
  let worstAt = -1;
  let worstSeam = 0;
  let worstSeamAt = -1;
  const inSeam = (frame) => seams.some((seam) => frame >= seam.at - seam.frames && frame <= seam.at + seam.frames);
  for (let c = 0; c < a.length; c += 1) {
    const length = Math.min(a[c].length, b[c].length);
    for (let i = 0; i < length; i += 1) {
      const difference = Math.abs(a[c][i] - b[c][i]);
      if (difference > worst) {
        worst = difference;
        worstAt = i;
      }
      if (inSeam(i) && difference > worstSeam) {
        worstSeam = difference;
        worstSeamAt = i;
      }
    }
  }
  let first = -1;
  let last = -1;
  const threshold = worst / 100;
  for (let i = 0; i < Math.min(a[0].length, b[0].length); i += 1) {
    let above = false;
    for (let c = 0; c < a.length && !above; c += 1) above = Math.abs(a[c][i] - b[c][i]) >= threshold;
    if (above) {
      if (first < 0) first = i;
      last = i;
    }
  }
  return {
    db: worst > 0 ? 20 * Math.log10(worst) : -Infinity,
    atSec: worstAt / sampleRate,
    fromSec: first / sampleRate,
    toSec: last / sampleRate,
    spanSec: (last - first + 1) / sampleRate,
    seamDb: worstSeam > 0 ? 20 * Math.log10(worstSeam) : -Infinity,
    seamAtSec: worstSeamAt / sampleRate,
  };
};
const seamDifference = (a, b, seams, radiusFrames) => {
  let signal = 0;
  let error = 0;
  for (const seam of seams) {
    const from = Math.max(0, seam.at - radiusFrames);
    const to = Math.min(a[0].length, b[0].length, seam.at + Math.max(seam.frames, radiusFrames));
    if (from >= to) continue;
    for (let c = 0; c < a.length; c += 1) {
      for (let i = from; i < to; i += 1) {
        signal += a[c][i] * a[c][i];
        const difference = a[c][i] - b[c][i];
        error += difference * difference;
      }
    }
  }
  const signalDb = 10 * Math.log10(Math.max(signal, 1e-30));
  const errorDb = error > 0 ? 10 * Math.log10(error) : -Infinity;
  return { signalDb, errorDb, ratioDb: signalDb - errorDb };
};
const mergeChunks = (chunks) => {
  const sampleRate = chunks[0].buffer.sampleRate;
  const channels = chunks[0].buffer.numberOfChannels;
  const pieceStartFrame = (chunk) =>
    Math.round(chunk.barStartSeconds * sampleRate) - chunk.preRollFrames;
  const lastPiece = chunks[chunks.length - 1];
  const endFrame = pieceStartFrame(lastPiece) + lastPiece.chunkEndFrame + Math.ceil(lastPiece.tailSec * sampleRate);
  const merged = [];
  for (let c = 0; c < channels; c += 1) merged.push(new Float32Array(endFrame));
  const seams = [];
  let placedEnd = 0;
  for (let index = 0; index < chunks.length; index += 1) {
    const rendered = chunks[index];
    const start = pieceStartFrame(rendered);
    const ownEnd = Math.min(rendered.buffer.length, rendered.chunkEndFrame);
    const length = rendered.buffer.length;
    const known = Math.max(0, Math.min(placedEnd, ownEnd) - start);
    seams.push({ at: start, frames: Math.max(0, known), chunkStart: start, index });
    for (let c = 0; c < channels; c += 1) {
      const source = rendered.buffer.getChannelData(c);
      const target = merged[c];
      for (let i = 0; i < known; i += 1) {
        const t = known > 1 ? i / (known - 1) : 1;
        target[start + i] = target[start + i] * (1 - t) + source[i] * t;
      }
      for (let i = known; i < ownEnd - start; i += 1) target[start + i] = source[i];
      if (index === chunks.length - 1) {
        for (let i = Math.max(known, ownEnd - start); i < length && start + i < endFrame; i += 1) {
          target[start + i] = source[i];
        }
      }
    }
    placedEnd = Math.max(placedEnd, ownEnd);
  }
  const mergedPeak = Math.max(...merged.map((channel) => channel.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0)));
  console.log(
    `[page] merge frames=${endFrame} seam=${JSON.stringify(seams[seams.length - 1] ?? null)} peak=${mergedPeak.toFixed(6)} chunks=${JSON.stringify(chunks.map((chunk) => [chunk.preRollFrames, chunk.chunkEndFrame, chunk.buffer.length]))}`
  );
  return { channels: merged, sampleRate, seams, frames: endFrame, peak: mergedPeak };
};
function requireFixture() {
  if (!state.fixture) {
    throw new Error("this page has no fixture: call build(options) before whole()/arm()/collected()");
  }
  return state.fixture;
}
export async function build(options) {
  if (state.options && JSON.stringify(state.options) === JSON.stringify(options)) return state.fixture.fixture;
  const [genres, mix] = await Promise.all([import("/src/data/genres/index.ts"), import("/src/data/genreMix.ts")]);
  const entry = genres.ALL_GENRES.find((genre) => genre.id === options.genre);
  if (!entry) throw new Error(`unknown genre ${options.genre}`);
  const clip = mix.patternFromGenre(entry);
  const stepsPerBar = 16;
  const clipSteps = clip.totalSteps && clip.totalSteps > 0 ? clip.totalSteps : clip.tracks[0]?.steps.length ?? stepsPerBar;
  const clipBars = Math.max(1, Math.round(clipSteps / stepsPerBar));
  const totalBars = Math.max(2, Math.floor(options.bars));
  const splitBar = Math.max(1, Math.floor(totalBars / 2));
  const pattern = {
    ...clip,
    totalSteps: totalBars * stepsPerBar,
    stepsPerBar,
    tracks: clip.tracks.map((track) => {
      const len = track.steps?.length ?? stepsPerBar;
      const steps = [];
      const velocity = [];
      const pitch = [];
      const gate = [];
      for (let i = 0; i < totalBars * stepsPerBar; i += 1) {
        const at = i % len;
        steps.push(track.steps?.[at] ?? 0);
        velocity.push(track.velocity?.[at] ?? 100);
        pitch.push(track.pitch?.[at] ?? 0);
        gate.push(track.gate?.[at] ?? 0.8);
      }
      return { ...track, steps, velocity, pitch, gate };
    }),
  };
  const sections = Math.max(1, Math.ceil(totalBars / clipBars));
  const song = {
    id: "probe",
    name: "probe",
    genreId: options.genre,
    bpm: pattern.bpm ?? 120,
    swing: 0,
    resolution: "1/16",
    clips: { A: clip },
    sections: Array.from({ length: sections }, (_, i) => ({ id: `s${i}`, slot: "A", bars: clipBars })),
    loopRange: null,
  };
  state.options = options;
  state.fixture = { fixture: { genre: options.genre, mode: options.mode, bars: totalBars, clipBars, split: splitBar, sections }, pattern, song, stepsPerBar };
  state.whole = null;
  state.chunkA = null;
  state.arms = [];
  return state.fixture.fixture;
}
export async function whole() {
  if (state.whole) return state.whole.summary;
  const [wav, loudness, timbre] = await Promise.all([import("/src/audio/WavExporter.ts"), import("/src/test/helpers/loudness.ts"), import("/src/test/helpers/timbre.ts")]);
  const { pattern, song, fixture } = requireFixture();
  const render = () =>
    timedRender(() => {
      return fixture.mode === "song" ? wav.renderSongOffline(song, {}) : wav.renderPatternOffline(pattern, { bars: 1 });
    });
  const first = await render();
  const second = await render();
  const metricsOf = (buffer) => {
    const channels = channelData(buffer);
    const loud = loudness.measureLoudness(channels, buffer.sampleRate);
    const fp = timbre.fingerprintChannels(channels, buffer.sampleRate);
    return {
      frames: buffer.length,
      seconds: buffer.duration,
      peak: peakOf(buffer),
      integratedLufs: loud.integratedLufs,
      truePeakDb: loud.truePeakDb,
      bandDb: fp.bandDb,
      centroidHz: fp.centroidHz,
      rmsDb: fp.rmsDb,
    };
  };
  const metrics = metricsOf(first.value);
  const again = metricsOf(second.value);
  state.whole = {
    channels: channelData(first.value),
    sampleRate: first.value.sampleRate,
    metrics,
    summary: {
      wallMs: first.wallMs,
      againWallMs: second.wallMs,
      phases: first.phases,
      meta: first.meta,
      frames: first.value.length,
      seconds: first.value.duration,
      metrics,
      againMetrics: again,
      bandL1: bandDistance(metrics.bandDb, again.bandDb),
      worstBand: maxBandDelta(metrics.bandDb, again.bandDb),
      impulseFrames: first.meta?.reverbImpulseFrames ?? 0,
      impulseSeconds: (first.meta?.reverbImpulseFrames ?? 0) / first.value.sampleRate,
      reverbDecaySec: first.meta?.reverbDecaySec ?? 0,
    },
  };
  return state.whole.summary;
}
export async function arm(plan) {
  const [wav, loudness, timbre] = await Promise.all([import("/src/audio/WavExporter.ts"), import("/src/test/helpers/loudness.ts"), import("/src/test/helpers/timbre.ts")]);
  const { pattern, song, fixture } = requireFixture();
  const { split, mode } = fixture;
  const renderChunk = (fromBar, chunkBars, preRollSec) =>
    timedRender(() => {
      return mode === "song"
        ? wav.renderSongChunkOffline(song, { fromBar, bars: chunkBars, ...(preRollSec === undefined ? {} : { preRollSec }) })
        : wav.renderPatternChunkOffline(pattern, { fromBar, bars: chunkBars, ...(preRollSec === undefined ? {} : { preRollSec }) });
    });
  if (!state.chunkA) state.chunkA = await renderChunk(0, 1, 0);
  const b = await renderChunk(split, 1, plan.preRollSec);
  for (const [name, chunk] of [["chunk A", state.chunkA], ["chunk B", b]]) {
    if (!chunk?.value?.buffer) throw new Error(`${name} produced no buffer (renderer returned ${typeof chunk?.value})`);
  }
  const chunks = [state.chunkA.value, b.value];
  const merged = mergeChunks(chunks);
  const alignment = { chunkA: null, chunkB: null, splice: null };
  if (state.whole) {
    const whole = state.whole.channels;
    const rate = state.whole.sampleRate;
    const compare = (a, aStart, bChannels, bStart, frames) => {
      let signal = 0;
      let error = 0;
      for (let c = 0; c < Math.min(a.length, bChannels.length); c += 1) {
        for (let i = 0; i < frames; i += 1) {
          const x = a[c]?.[aStart + i] ?? 0;
          const y = bChannels[c]?.[bStart + i] ?? 0;
          signal += x * x;
          const d = x - y;
          error += d * d;
        }
      }
      const signalDb = 10 * Math.log10(Math.max(signal, 1e-30));
      const errorDb = error > 0 ? 10 * Math.log10(error) : -Infinity;
      return { signalDb, errorDb, ratioDb: signalDb - errorDb };
    };
    const aValue = state.chunkA.value;
    const bValue = b.value;
    alignment.chunkA = compare(aValue.buffer ? channelData(aValue.buffer) : [], 0, whole, 0, Math.min(aValue.chunkEndFrame, state.whole.frames));
    const bStart = Math.round(bValue.barStartSeconds * rate);
    const bOwn = Math.max(0, bValue.chunkEndFrame - bValue.preRollFrames);
    alignment.chunkB = compare(channelData(bValue.buffer), bValue.preRollFrames, whole, bStart, Math.min(bOwn, state.whole.frames - bStart));
    alignment.splice = compare(merged.channels, bStart, whole, bStart, Math.min(merged.frames - bStart, state.whole.frames - bStart));
  }
  const loud = loudness.measureLoudness(merged.channels, merged.sampleRate);
  const fp = timbre.fingerprintChannels(merged.channels, merged.sampleRate);
  const metrics = {
    frames: merged.frames,
    seconds: merged.frames / merged.sampleRate,
    integratedLufs: loud.integratedLufs,
    truePeakDb: loud.truePeakDb,
    bandDb: fp.bandDb,
    centroidHz: fp.centroidHz,
    rmsDb: fp.rmsDb,
  };
  const reference = state.whole.metrics;
  const result = {
    label: plan.label,
    preRollSec: (b.value.preRollFrames ?? 0) / b.value.sampleRate,
    preRollFrames: b.value.preRollFrames,
    usedPreRoll: state.chunkA.value.usedPreRoll || b.value.usedPreRoll,
    wallMs: state.chunkA.wallMs + b.wallMs,
    phases: sumPhases([state.chunkA, b]),
    chunkA: { fromBar: state.chunkA.value.fromBar, toBar: state.chunkA.value.toBar, frames: state.chunkA.value.buffer.length, preRollFrames: state.chunkA.value.preRollFrames },
    chunkB: {
      fromBar: b.value.fromBar,
      toBar: b.value.toBar,
      frames: b.value.buffer.length,
      preRollFrames: b.value.preRollFrames,
      barStartSeconds: b.value.barStartSeconds,
      chunkEndFrame: b.value.chunkEndFrame,
    },
    merged: { frames: merged.frames, seconds: merged.frames / merged.sampleRate },
    metrics,
    bandL1: bandDistance(reference.bandDb, metrics.bandDb),
    worstBand: maxBandDelta(reference.bandDb, metrics.bandDb),
    lufsDelta: metrics.integratedLufs - reference.integratedLufs,
    truePeakDelta: metrics.truePeakDb - reference.truePeakDb,
    rmsDelta: metrics.rmsDb - reference.rmsDb,
    seam: seamStats(merged.channels, merged.seams),
    seamRegion: seamDifference(state.whole.channels, merged.channels, merged.seams, Math.round(0.5 * merged.sampleRate)),
    worstDifference: worstDifference(state.whole.channels, merged.channels, merged.sampleRate, merged.seams),
    alignment,
  };
  state.arms.push(result);
  return result;
}
export async function measure(request) {
  console.log(`[page] measure ${JSON.stringify(request.arm?.label ?? "(whole only)")}`);
  const fixture = await build(request.options);
  const wholeSummary = request.whole ?? (await whole());
  if (!request.arm) return { fixture, whole: wholeSummary, arm: null };
  return { fixture, whole: wholeSummary, arm: await arm(request.arm) };
}
export async function cut(request) {
  const [loudness, timbre] = await Promise.all([import("/src/test/helpers/loudness.ts"), import("/src/test/helpers/timbre.ts")]);
  const fixture = await build(request.options);
  const wholeSummary = await whole();
  const wholeChannels = state.whole.channels;
  const rate = state.whole.sampleRate;
  const cutFrame = Math.round((fixture.split / fixture.bars) * wholeSummary.frames);
  const cutChannels = wholeChannels.map((channel) => {
    const out = new Float32Array(channel.length);
    out.set(channel.subarray(0, Math.min(cutFrame, channel.length)), 0);
    if (cutFrame < channel.length) out.set(channel.subarray(cutFrame), cutFrame);
    return out;
  });
  const loud = loudness.measureLoudness(cutChannels, rate);
  const fp = timbre.fingerprintChannels(cutChannels, rate);
  return {
    options: request.options,
    fixture,
    splitFrame: cutFrame,
    splitSeconds: cutFrame / rate,
    frames: wholeSummary.frames,
    wholeFrames: wholeSummary.frames,
    whole: wholeSummary.metrics,
    vsWhole: worstDifference(wholeChannels, cutChannels, rate, [{ at: cutFrame, frames: 0 }]),
    bandL1: bandDistance(wholeSummary.metrics.bandDb, fp.bandDb),
    worstBand: maxBandDelta(wholeSummary.metrics.bandDb, fp.bandDb),
    lufsDelta: loud.integratedLufs - wholeSummary.metrics.integratedLufs,
    truePeakDelta: loud.truePeakDb - wholeSummary.metrics.truePeakDb,
    rmsDelta: fp.rmsDb - wholeSummary.metrics.rmsDb,
    wholeLufs: wholeSummary.metrics.integratedLufs,
    cutLufs: loud.integratedLufs,
    wholeRms: wholeSummary.metrics.rmsDb,
    cutRms: fp.rmsDb,
  };
}
export function collected() {
  return { fixture: state.fixture?.fixture ?? null, whole: state.whole?.summary ?? null, arms: state.arms };
}
