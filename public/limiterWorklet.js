const TRUE_PEAK_OVERSAMPLE = 4;
const TRUE_PEAK_TAPS_PER_PHASE = 12;
const TRUE_PEAK_KAISER_BETA = 8.0;
const RELEASE_KNEE_DB = 6;
const RELEASE_HOLD_MS = 180;
function besselI0(x) {
  let sum = 1;
  let term = 1;
  const half = x / 2;
  for (let k = 1; k < 64; k++) {
    term *= (half / k) * (half / k);
    sum += term;
    if (term < 1e-16 * sum) break;
  }
  return sum;
}
let cachedTaps = null;
function limiterTruePeakTaps() {
  if (cachedTaps) return cachedTaps;
  const L = TRUE_PEAK_OVERSAMPLE;
  const P = TRUE_PEAK_TAPS_PER_PHASE;
  const N = L * P;
  const centre = N / 2;
  const windowCentre = (N - 1) / 2;
  const i0 = besselI0(TRUE_PEAK_KAISER_BETA);
  const prototype = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    const t = (n - centre) / L;
    const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    const r = (n - windowCentre) / windowCentre;
    const w = besselI0(TRUE_PEAK_KAISER_BETA * Math.sqrt(Math.max(0, 1 - r * r))) / i0;
    prototype[n] = sinc * w;
  }
  const branches = [];
  for (let p = 0; p < L; p++) {
    const taps = new Float32Array(P);
    let sum = 0;
    for (let k = 0; k < P; k++) {
      taps[k] = prototype[k * L + p];
      sum += taps[k];
    }
    if (sum !== 0) {
      for (let j = 0; j < P; j++) taps[j] /= sum;
    }
    branches.push(taps);
  }
  cachedTaps = branches;
  return cachedTaps;
}
function defaultSampleRate() {
  return typeof sampleRate === "number" && sampleRate > 0 ? sampleRate : 44100;
}
class TruePeakLimiterKernel {
  constructor(sampleRateValue, options) {
    options = options || {};
    this.sampleRate = Number.isFinite(sampleRateValue) && sampleRateValue > 0 ? sampleRateValue : 44100;
    this.ceilingDb = Number.isFinite(options.ceilingDb) ? options.ceilingDb : -1.0;
    this.ceilingLinear = Math.pow(10, this.ceilingDb / 20);
    this.lookaheadMs = Number.isFinite(options.lookaheadMs) ? Math.max(0, options.lookaheadMs) : 3.0;
    this.lookaheadSamples = Math.max(1, Math.round((this.lookaheadMs / 1000) * this.sampleRate));
    this.releaseHoldMs = Number.isFinite(options.releaseHoldMs)
      ? Math.max(0, options.releaseHoldMs)
      : RELEASE_HOLD_MS;
    this.releaseFastMs = Number.isFinite(options.releaseFastMs) ? Math.max(0.1, options.releaseFastMs) : 80;
    this.releaseSlowMs = Number.isFinite(options.releaseSlowMs)
      ? Math.max(this.releaseFastMs, options.releaseSlowMs)
      : Math.max(this.releaseFastMs, 400);
    this.taps = limiterTruePeakTaps();
    this.historyLength = TRUE_PEAK_TAPS_PER_PHASE - 1;
    this.delayLines = [];
    this.histories = [];
    this.dequeCapacity = this.lookaheadSamples + 2;
    this.dequeIndex = new Int32Array(this.dequeCapacity);
    this.dequeValue = new Float32Array(this.dequeCapacity);
    this.dequeHead = 0;
    this.dequeTail = 0;
    this.samplesProcessed = 0;
    this.delayIndex = 0;
    this.gain = 1;
    this.scratch = new Float32Array(this.historyLength + 128);
    this.framePeak = new Float32Array(128);
    this.holdSamples = Math.round((this.releaseHoldMs / 1000) * this.sampleRate);
    this.holdUntil = 0;
    this.fastCoefficient = 1 - Math.exp(-1 / ((this.releaseFastMs / 1000) * this.sampleRate));
    this.slowCoefficient = 1 - Math.exp(-1 / ((this.releaseSlowMs / 1000) * this.sampleRate));
  }
  reset() {
    for (let c = 0; c < this.delayLines.length; c++) this.delayLines[c].fill(0);
    for (let h = 0; h < this.histories.length; h++) this.histories[h].fill(0);
    this.dequeHead = 0;
    this.dequeTail = 0;
    this.samplesProcessed = 0;
    this.delayIndex = 0;
    this.gain = 1;
  }
  gainReductionDb() {
    return this.gain >= 1 ? 0 : -20 * Math.log10(this.gain);
  }
  ensureChannels(count) {
    while (this.delayLines.length < count) {
      this.delayLines.push(new Float32Array(this.lookaheadSamples));
      this.histories.push(new Float32Array(this.historyLength));
    }
  }
  ensureCapacity(frames) {
    if (this.scratch.length < this.historyLength + frames) {
      this.scratch = new Float32Array(this.historyLength + frames);
    }
    if (this.framePeak.length < frames) {
      this.framePeak = new Float32Array(frames);
    }
  }
  processBlock(inputs, outputs, frames, detector) {
    const channels = Math.min(inputs.length, outputs.length);
    if (channels <= 0 || frames <= 0) return;
    this.ensureChannels(channels);
    this.ensureCapacity(frames);
    const P = TRUE_PEAK_TAPS_PER_PHASE;
    const histLen = this.historyLength;
    const peak = this.framePeak;
    peak.fill(0, 0, frames);
    const detectorChannels = detector && detector.length ? detector.length : 0;
    let detectorCarriesSignal = false;
    if (detectorChannels) {
      for (let c = 0; c < detectorChannels && !detectorCarriesSignal; c++) {
        const channel = detector[c];
        for (let i = 0; i < frames; i++) {
          if (Math.abs(channel[i]) > 1e-6) {
            detectorCarriesSignal = true;
            break;
          }
        }
      }
    }
    for (let c = 0; c < channels; c++) {
      const source = detectorCarriesSignal ? detector[c % detectorChannels] : inputs[c];
      const scratch = this.scratch;
      scratch.set(this.histories[c], 0);
      scratch.set(source.subarray(0, frames), histLen);
      const t0 = this.taps[0];
      const t1 = this.taps[1];
      const t2 = this.taps[2];
      const t3 = this.taps[3];
      for (let i = 0; i < frames; i++) {
        const base = histLen + i;
        let a0 = 0;
        let a1 = 0;
        let a2 = 0;
        let a3 = 0;
        for (let k = 0; k < P; k++) {
          const x = scratch[base - k];
          a0 += t0[k] * x;
          a1 += t1[k] * x;
          a2 += t2[k] * x;
          a3 += t3[k] * x;
        }
        let m = Math.abs(scratch[base]);
        const v0 = Math.abs(a0);
        if (v0 > m) m = v0;
        const v1 = Math.abs(a1);
        if (v1 > m) m = v1;
        const v2 = Math.abs(a2);
        if (v2 > m) m = v2;
        const v3 = Math.abs(a3);
        if (v3 > m) m = v3;
        if (m > peak[i]) peak[i] = m;
      }
      this.histories[c].set(scratch.subarray(frames, frames + histLen));
    }
    const D = this.lookaheadSamples;
    const windowSize = D + 1;
    const ceiling = this.ceilingLinear;
    const capacity = this.dequeCapacity;
    for (let n = 0; n < frames; n++) {
      const truePeak = peak[n];
      const required = truePeak > 0 ? Math.min(1, ceiling / truePeak) : 1;
      const stored = Math.fround(required);
      const oldest = this.samplesProcessed - windowSize;
      while (this.dequeHead !== this.dequeTail && this.dequeIndex[this.dequeHead] <= oldest) {
        this.dequeHead = this.dequeHead + 1 === capacity ? 0 : this.dequeHead + 1;
      }
      while (this.dequeHead !== this.dequeTail) {
        const back = this.dequeTail === 0 ? capacity - 1 : this.dequeTail - 1;
        if (this.dequeValue[back] < stored) break;
        this.dequeTail = back;
      }
      this.dequeIndex[this.dequeTail] = this.samplesProcessed;
      this.dequeValue[this.dequeTail] = stored;
      this.dequeTail = this.dequeTail + 1 === capacity ? 0 : this.dequeTail + 1;
      this.samplesProcessed += 1;
      const target = this.dequeValue[this.dequeHead];
      if (target <= this.gain) {
        this.gain = target;
        this.holdUntil = this.samplesProcessed + this.holdSamples;
      } else if (this.samplesProcessed < this.holdUntil) {
        // Held: a dip shorter than the hold cannot be refilled by the ceiling's recovery (A2).
      } else {
        const reductionDb = this.gain <= 1e-6 ? 120 : -20 * Math.log10(this.gain);
        const coefficient = reductionDb > RELEASE_KNEE_DB ? this.slowCoefficient : this.fastCoefficient;
        this.gain += (target - this.gain) * coefficient;
        if (this.gain > target) this.gain = target;
      }
      const gain = this.gain;
      for (let ch = 0; ch < channels; ch++) {
        const line = this.delayLines[ch];
        const delayed = line[this.delayIndex];
        line[this.delayIndex] = inputs[ch][n];
        outputs[ch][n] = delayed * gain;
      }
      this.delayIndex = this.delayIndex + 1 === D ? 0 : this.delayIndex + 1;
    }
  }
}
class GrooveLimiterProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super(options);
    const processorOptions = (options && options.processorOptions) || {};
    this.kernelSampleRate = defaultSampleRate();
    this.kernel = new TruePeakLimiterKernel(this.kernelSampleRate, processorOptions);
    this.port.onmessage = (event) => {
      const data = event && event.data;
      if (!data || data.type !== "CONFIG") return;
      this.kernel = new TruePeakLimiterKernel(this.kernelSampleRate, data);
    };
  }
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const frames = output[0].length;
    if (!input || input.length === 0) {
      for (let c = 0; c < output.length; c++) output[c].fill(0);
      return true;
    }
    const detectorInput = inputs[1];
    const detector = detectorInput && detectorInput.length ? detectorInput : null;
    this.kernel.processBlock(input, output, frames, detector);
    return true;
  }
}
if (typeof registerProcessor === "function") {
  registerProcessor("groove-limiter-processor", GrooveLimiterProcessor);
}
