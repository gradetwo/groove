const DEFAULT_THRESHOLD = 0.01;
const ONSET_CONFIRM_SAMPLES = 2;
class Gs1OnsetProbeProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.threshold = Number.isFinite(opts.threshold) ? opts.threshold : DEFAULT_THRESHOLD;
    this.armed = false;
    this.above = 0;
    this.port.onmessage = (event) => {
      const data = event.data;
      if (!data) return;
      if (data.type === "arm") {
        this.armed = true;
        this.above = 0;
      } else if (data.type === "disarm") {
        this.armed = false;
        this.above = 0;
      } else if (data.type === "threshold" && Number.isFinite(data.value)) {
        this.threshold = data.value;
      }
    };
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (input && output) {
      for (let c = 0; c < output.length; c++) {
        const src = input[c] || input[0];
        if (src && output[c]) output[c].set(src);
      }
    }
    if (!this.armed) return true;
    const channel = (input && (input[0] || input[1])) || null;
    if (!channel || channel.length === 0) return true;
    let peak = 0;
    let sum = 0;
    let crossing = -1;
    for (let i = 0; i < channel.length; i++) {
      const v = channel[i];
      const a = v < 0 ? -v : v;
      sum += v * v;
      if (a > peak) peak = a;
      if (a >= this.threshold) {
        this.above += 1;
        if (this.above >= ONSET_CONFIRM_SAMPLES && crossing === -1) crossing = i;
      } else {
        this.above = 0;
      }
    }
    if (crossing !== -1) {
      this.armed = false;
      this.port.postMessage({
        type: "onset",
        frame: currentFrame - channel.length + crossing,
        blockStartFrame: currentFrame - channel.length,
        peak,
        rms: Math.sqrt(sum / channel.length),
        threshold: this.threshold,
      });
    }
    return true;
  }
}
registerProcessor("gs1-onset-probe", Gs1OnsetProbeProcessor);
