const MIN_HZ = 40;
const MAX_HZ = 4000;
export function measurePitch(wav, { fromSeconds = 0, toSeconds = null, channel = 0 } = {}) {
  const rate = wav.sampleRate;
  const start = Math.max(0, Math.round(fromSeconds * rate));
  const end = Math.min(wav.frames, toSeconds === null ? wav.frames : Math.round(toSeconds * rate));
  const length = end - start;
  if (length < 256) return null;
  const samples = new Float64Array(length);
  let mean = 0;
  for (let i = 0; i < length; i += 1) mean += wav.data[channel][start + i];
  mean /= length;
  for (let i = 0; i < length; i += 1) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1));
    samples[i] = (wav.data[channel][start + i] - mean) * window;
  }
  const minLag = Math.max(2, Math.floor(rate / MAX_HZ));
  const maxLag = Math.min(length - 2, Math.floor(rate / MIN_HZ));
  const correlation = new Float64Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0;
    let energyA = 0;
    let energyB = 0;
    for (let i = 0; i + lag < length; i += 1) {
      sum += samples[i] * samples[i + lag];
      energyA += samples[i] * samples[i];
      energyB += samples[i + lag] * samples[i + lag];
    }
    const norm = Math.sqrt(energyA * energyB);
    correlation[lag] = norm > 0 ? sum / norm : 0;
  }
  let globalMax = 0;
  for (let lag = minLag; lag <= maxLag; lag += 1) if (correlation[lag] > globalMax) globalMax = correlation[lag];
  let best = { lag: 0, value: 0 };
  for (let lag = minLag + 1; lag < maxLag; lag += 1) {
    const value = correlation[lag];
    if (value >= correlation[lag - 1] && value >= correlation[lag + 1] && value >= 0.99 * globalMax) {
      best = { lag, value };
      break;
    }
  }
  if (best.lag === 0) {
    for (let lag = minLag; lag <= maxLag; lag += 1) if (correlation[lag] > best.value) best = { lag, value: correlation[lag] };
  }
  const y0 = correlation[best.lag - 1] ?? 0;
  const y1 = correlation[best.lag] ?? 0;
  const y2 = correlation[best.lag + 1] ?? 0;
  const denominator = y0 - 2 * y1 + y2;
  const shift = denominator !== 0 ? (0.5 * (y0 - y2)) / denominator : 0;
  const periodSamples = best.lag + shift;
  return { hz: rate / periodSamples, confidence: best.value, periodSamples };
}
export function measureToneHz(wav, { fromSeconds = 0, toSeconds = null, channel = 0, minHz = 40, maxHz = 4000 } = {}) {
  const rate = wav.sampleRate;
  const start = Math.max(0, Math.round(fromSeconds * rate));
  const end = Math.min(wav.frames, toSeconds === null ? wav.frames : Math.round(toSeconds * rate));
  const length = end - start;
  if (length < 256) return null;
  const samples = wav.data[channel];
  const magnitudeAt = (hz) => {
    const omega = (2 * Math.PI * hz) / rate;
    let re = 0;
    let im = 0;
    for (let i = 0; i < length; i += 1) {
      const t = samples[start + i];
      re += t * Math.cos(omega * i);
      im += t * Math.sin(omega * i);
    }
    return (2 * Math.hypot(re, im)) / length;
  };
  const lowest = Math.max(minHz, rate / length);
  const highest = Math.min(maxHz, rate / 2.2);
  if (!(highest > lowest)) return null;
  const steps = 600;
  const ratio = Math.pow(highest / lowest, 1 / steps);
  const grid = [];
  let best = { hz: lowest, magnitude: -1 };
  for (let i = 0; i <= steps; i += 1) {
    const hz = lowest * Math.pow(ratio, i);
    const magnitude = magnitudeAt(hz);
    grid.push(magnitude);
    if (magnitude > best.magnitude) best = { hz, magnitude };
  }
  let centre = best.hz;
  let span = centre * (ratio - 1) * 4;
  for (let pass = 0; pass < 2; pass += 1) {
    const local = [];
    for (let i = -8; i <= 8; i += 1) {
      const hz = centre + (span * i) / 8;
      if (hz <= lowest || hz >= highest) continue;
      local.push({ hz, magnitude: magnitudeAt(hz) });
    }
    if (local.length === 0) break;
    const peakIndex = local.reduce((bestIndex, point, index) => (point.magnitude > local[bestIndex].magnitude ? index : bestIndex), 0);
    const y0 = local[peakIndex - 1]?.magnitude ?? local[peakIndex].magnitude;
    const y1 = local[peakIndex].magnitude;
    const y2 = local[peakIndex + 1]?.magnitude ?? local[peakIndex].magnitude;
    const denominator = y0 - 2 * y1 + y2;
    const shift = denominator !== 0 ? (0.5 * (y0 - y2)) / denominator : 0;
    const step = peakIndex + 1 < local.length ? local[peakIndex + 1].hz - local[peakIndex].hz : span / 8;
    centre = local[peakIndex].hz + shift * step;
    span = Math.abs(step) * 2;
  }
  const neighbours = [];
  for (let i = 0; i <= steps; i += 1) {
    const hz = lowest * Math.pow(ratio, i);
    if (hz > centre * 0.8 && hz < centre * 1.25) neighbours.push(grid[i]);
  }
  neighbours.sort((a, b) => a - b);
  const neighbourMedian = neighbours[Math.floor(neighbours.length / 2)] ?? 0;
  const confidence = best.magnitude > 0 ? Math.max(0, Math.min(1, 1 - neighbourMedian / best.magnitude)) : 0;
  return { hz: centre, confidence, magnitude: best.magnitude };
}
