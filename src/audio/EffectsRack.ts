export interface EffectsRackState {
  filterEnabled: boolean;
  filterType: BiquadFilterType;
  filterCutoff: number;
  filterQ: number;
  saturationEnabled: boolean;
  saturationDrive: number;
  chorusEnabled: boolean;
  chorusMix: number;
  chorusRate: number;
  bitcrusherEnabled: boolean;
  bitDepth: number;
}
const CHORUS_DEPTH_SEC = 0.003;
export const DEFAULT_FX_STATE: EffectsRackState = {
  filterEnabled: false,
  filterType: "lowpass",
  filterCutoff: 16000,
  filterQ: 1.0,
  saturationEnabled: false,
  saturationDrive: 1.5,
  chorusEnabled: false,
  chorusMix: 0.35,
  chorusRate: 0.8,
  bitcrusherEnabled: false,
  bitDepth: 12,
};
export const SATURATION_INPUT_CEILING = 2;
export function makeSaturationCurve(drive: number, samples = 2048): Float32Array {
  const curve = new Float32Array(samples);
  const k = Math.max(1, drive);
  for (let i = 0; i < samples; i++) {
    const x = ((i * 2) / samples - 1) * SATURATION_INPUT_CEILING;
    curve[i] = Math.tanh(k * x) / k;
  }
  return curve;
}
export function saturationCurveInputForIndex(index: number, samples = 2048): number {
  return ((index * 2) / samples - 1) * SATURATION_INPUT_CEILING;
}
function bitcrushTableSize(stepCount: number, requested: number): number {
  return Math.max(requested, Math.ceil(stepCount * 4));
}
export function makeBitcrushCurve(bits: number, samples = 2048): Float32Array {
  const stepCount = Math.pow(2, Math.min(16, Math.max(3, bits)));
  const tableSize = bitcrushTableSize(stepCount, samples);
  const curve = new Float32Array(tableSize);
  for (let i = 0; i < tableSize; i++) {
    const x = (i * 2) / tableSize - 1;
    curve[i] = Math.round(x * stepCount) / stepCount;
  }
  return curve;
}
export class EffectsRack {
  private ctx: BaseAudioContext;
  public inputNode: GainNode;
  public outputNode: GainNode;
  private filterNode: BiquadFilterNode;
  private shaperNode: WaveShaperNode;
  private crusherNode: WaveShaperNode;
  private chorusDry: GainNode;
  private chorusWet: GainNode;
  private chorusStereo: GainNode;
  private chorusSplitter: ChannelSplitterNode | null = null;
  private chorusDelayL: DelayNode;
  private chorusDelayR: DelayNode;
  private chorusLfo: OscillatorNode | null = null;
  private chorusLfoGainL: GainNode | null = null;
  private chorusLfoGainR: GainNode | null = null;
  private state: EffectsRackState;
  private routedFilterEnabled = false;
  constructor(ctx: BaseAudioContext, initialState: Partial<EffectsRackState> = {}) {
    this.ctx = ctx;
    this.state = { ...DEFAULT_FX_STATE, ...initialState };
    this.inputNode = ctx.createGain();
    this.outputNode = ctx.createGain();
    this.filterNode = ctx.createBiquadFilter();
    this.filterNode.type = this.state.filterType;
    this.filterNode.frequency.value = this.state.filterCutoff;
    this.filterNode.Q.value = this.state.filterQ;
    this.shaperNode = ctx.createWaveShaper();
    this.shaperNode.oversample = "2x";
    this.updateSaturationCurve();
    this.crusherNode = ctx.createWaveShaper();
    this.crusherNode.oversample = "4x";
    this.updateBitcrushCurve();
    this.chorusDry = ctx.createGain();
    this.chorusWet = ctx.createGain();
    this.chorusDelayL = ctx.createDelay();
    this.chorusDelayR = ctx.createDelay();
    this.chorusDelayL.delayTime.value = 0.015;
    this.chorusDelayR.delayTime.value = 0.022;
    this.routeFilter();
    this.shaperNode.connect(this.crusherNode);
    this.chorusStereo = ctx.createGain();
    this.chorusStereo.channelCount = 2;
    this.chorusStereo.channelCountMode = "explicit";
    this.chorusStereo.channelInterpretation = "speakers";
    this.crusherNode.connect(this.chorusDry);
    this.chorusDry.connect(this.outputNode);
    if (typeof ctx.createChannelSplitter === "function") {
      try {
        this.chorusSplitter = ctx.createChannelSplitter(2);
        this.crusherNode.connect(this.chorusStereo);
        this.chorusStereo.connect(this.chorusSplitter);
        this.chorusSplitter.connect(this.chorusDelayL, 0, 0);
        this.chorusSplitter.connect(this.chorusDelayR, 1, 0);
      } catch {
        this.chorusSplitter = null;
        this.crusherNode.connect(this.chorusDelayL);
        this.crusherNode.connect(this.chorusDelayR);
      }
    } else {
      this.crusherNode.connect(this.chorusDelayL);
      this.crusherNode.connect(this.chorusDelayR);
    }
    if (typeof ctx.createChannelMerger === "function") {
      try {
        const merger = ctx.createChannelMerger(2);
        this.chorusDelayL.connect(merger, 0, 0);
        this.chorusDelayR.connect(merger, 0, 1);
        merger.connect(this.chorusWet);
      } catch {
        this.chorusDelayL.connect(this.chorusWet);
        this.chorusDelayR.connect(this.chorusWet);
      }
    } else {
      this.chorusDelayL.connect(this.chorusWet);
      this.chorusDelayR.connect(this.chorusWet);
    }
    this.chorusWet.connect(this.outputNode);
    this.updateChorusRouting();
    if (this.state.chorusEnabled) this.ensureChorusLfo();
  }
  private ensureChorusLfo(): void {
    if (this.chorusLfo) return;
    if (typeof (this.ctx as any).createOscillator !== "function") return;
    try {
      const lfo = this.ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = this.state.chorusRate;
      const depthL = this.ctx.createGain();
      const depthR = this.ctx.createGain();
      depthL.gain.value = CHORUS_DEPTH_SEC;
      depthR.gain.value = -CHORUS_DEPTH_SEC;
      lfo.connect(depthL);
      lfo.connect(depthR);
      depthL.connect(this.chorusDelayL.delayTime);
      depthR.connect(this.chorusDelayR.delayTime);
      lfo.start();
      this.chorusLfo = lfo;
      this.chorusLfoGainL = depthL;
      this.chorusLfoGainR = depthR;
    } catch {
      // OfflineAudioContext or test mock fallback: chorus simply stays unmodulated.
    }
  }
  private releaseChorusLfo(): void {
    if (!this.chorusLfo) return;
    try {
      this.chorusLfo.stop();
      this.chorusLfo.disconnect();
    } catch {
      // Already stopped, or a mock that does not implement stop().
    }
    for (const gain of [this.chorusLfoGainL, this.chorusLfoGainR]) {
      try {
        gain?.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.chorusLfo = null;
    this.chorusLfoGainL = null;
    this.chorusLfoGainR = null;
  }
  private updateFilterRouting(): void {
    this.inputNode.disconnect();
    this.filterNode.disconnect();
    if (this.state.filterEnabled) {
      this.inputNode.connect(this.filterNode);
      this.filterNode.connect(this.shaperNode);
    } else {
      this.inputNode.connect(this.shaperNode);
    }
  }
  private updateSaturationCurve(): void {
    if (this.state.saturationEnabled) {
      this.shaperNode.curve = makeSaturationCurve(this.state.saturationDrive) as any;
    } else {
      this.shaperNode.curve = null;
    }
  }
  private updateBitcrushCurve(): void {
    if (this.state.bitcrusherEnabled) {
      this.crusherNode.curve = makeBitcrushCurve(this.state.bitDepth) as any;
    } else {
      this.crusherNode.curve = null;
    }
  }
  private updateChorusRouting(): void {
    const wetMix = this.state.chorusEnabled ? this.state.chorusMix : 0;
    this.chorusDry.gain.value = 1.0 - wetMix * 0.4;
    this.chorusWet.gain.value = wetMix * 0.7;
  }
  public setFilter(enabled: boolean, cutoff: number, q: number, type: BiquadFilterType = "lowpass"): void {
    this.state.filterEnabled = enabled;
    this.state.filterCutoff = cutoff;
    this.state.filterQ = q;
    this.state.filterType = type;
    this.filterNode.type = type;
    this.filterNode.frequency.value = cutoff;
    this.filterNode.Q.value = q;
    if (this.routedFilterEnabled !== enabled) this.routeFilter();
  }
  private routeFilter(): void {
    this.updateFilterRouting();
    this.routedFilterEnabled = this.state.filterEnabled;
  }
  public setSaturation(enabled: boolean, drive: number): void {
    this.state.saturationEnabled = enabled;
    this.state.saturationDrive = drive;
    this.updateSaturationCurve();
  }
  public setBitcrusher(enabled: boolean, bitDepth: number): void {
    this.state.bitcrusherEnabled = enabled;
    this.state.bitDepth = bitDepth;
    this.updateBitcrushCurve();
  }
  public setChorus(enabled: boolean, mix: number, rate = 0.8): void {
    this.state.chorusEnabled = enabled;
    this.state.chorusMix = mix;
    this.state.chorusRate = rate;
    if (this.state.chorusEnabled) {
      this.ensureChorusLfo();
      if (this.chorusLfo) this.chorusLfo.frequency.value = rate;
    } else {
      this.releaseChorusLfo();
    }
    this.updateChorusRouting();
  }
  public getState(): EffectsRackState {
    return { ...this.state };
  }
  public destroy(): void {
    this.releaseChorusLfo();
    this.inputNode.disconnect();
    this.outputNode.disconnect();
    this.filterNode.disconnect();
    this.shaperNode.disconnect();
    this.crusherNode.disconnect();
  }
}
