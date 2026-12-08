const THRESHOLD_DB = -16;
const KNEE_DB = 8;
const RATIO = 2;
const HOLD_MS = 200;
const ATTACK_SEC = 0.03;
const RELEASE_SEC = 0.22;
function reductionDb(levelDb, thresholdDb, kneeDb, ratio) {
  const over = levelDb - thresholdDb;
  if (over <= -kneeDb / 2) return 0;
  const slope = 1 - 1 / ratio;
  if (over >= kneeDb / 2 || kneeDb === 0) return over * slope;
  const x = over + kneeDb / 2;
  return (slope * x * x) / (2 * kneeDb);
}
class GlueCompressorProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.samplesProcessed = 0;
    this.holdUntil = 0;
    this.reduction = 0;
    this.applySettings((options && options.processorOptions) || {});
    this.port.onmessage = (event) => {
      if (event && event.data) this.applySettings(event.data);
    };
  }
  applySettings(settings) {
    const finite = (value, fallback) => (Number.isFinite(value) ? value : fallback);
    this.thresholdDb = finite(settings.thresholdDb, THRESHOLD_DB);
    this.kneeDb = Math.max(0, finite(settings.kneeDb, KNEE_DB));
    this.ratio = Math.max(1, finite(settings.ratio, RATIO));
    const attackSec = Math.max(0, finite(settings.attackSec, ATTACK_SEC));
    const releaseSec = Math.max(0, finite(settings.releaseSec, RELEASE_SEC));
    this.makeupGain = Math.pow(10, finite(settings.makeupDb, 0) / 20);
    this.sampleRateHz = Math.max(1, finite(settings.sampleRate, sampleRate));
    this.attackCoefficient = attackSec <= 0 ? 1 : 1 - Math.exp(-1 / (attackSec * this.sampleRateHz));
    this.releaseCoefficient = releaseSec <= 0 ? 1 : 1 - Math.exp(-1 / (releaseSec * this.sampleRateHz));
    this.holdSamples = Math.round((Math.max(0, finite(settings.holdMs, HOLD_MS)) / 1000) * this.sampleRateHz);
    this.reportReduction = settings.reportReduction === true;
    this.lastReportedReductionDb = undefined;
    this.reductionReportStepDb = 0.05;
  }
  reportReductionIfChanged() {
    const reductionDb = -this.reduction;
    if (this.lastReportedReductionDb !== undefined &&
        Math.abs(reductionDb - this.lastReportedReductionDb) < this.reductionReportStepDb) {
      return;
    }
    this.lastReportedReductionDb = reductionDb;
    this.port.postMessage({ type: "reduction", reductionDb });
  }
  process(inputs, outputs) {
    const programme = inputs[0] || [];
    const detector = inputs[1] && inputs[1].length ? inputs[1] : null;
    const output = outputs[0] || [];
    const frames = output[0] ? output[0].length : 0;
    if (!programme.length || !frames) return true;
    for (let i = 0; i < frames; i += 1) {
      let observed = 0;
      const source = detector || programme;
      for (let c = 0; c < source.length; c += 1) {
        const channel = source[c];
        if (!channel) continue;
        const value = channel[i] < 0 ? -channel[i] : channel[i];
        if (value > observed) observed = value;
      }
      const levelDb = 20 * Math.log10(observed > 1e-9 ? observed : 1e-9);
      const target = reductionDb(levelDb, this.thresholdDb, this.kneeDb, this.ratio);
      if (target >= this.reduction) {
        this.reduction += (target - this.reduction) * this.attackCoefficient;
        this.holdUntil = this.samplesProcessed + this.holdSamples;
      } else if (this.samplesProcessed >= this.holdUntil) {
        this.reduction += (target - this.reduction) * this.releaseCoefficient;
      }
      this.samplesProcessed += 1;
      const gain = this.makeupGain * Math.pow(10, -this.reduction / 20);
      for (let c = 0; c < output.length; c += 1) {
        const channel = output[c];
        if (!channel) continue;
        const input = programme[c];
        channel[i] = (input ? input[i] : 0) * gain;
      }
    }
    if (this.reportReduction) this.reportReductionIfChanged();
    return true;
  }
}
registerProcessor("groove-glue-compressor-processor", GlueCompressorProcessor);
