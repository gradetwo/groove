import { STEREO_WIDTH_MAX_DELAY_SEC } from "../data/trackInsert";
export const STEREO_WIDTH_BASE_DELAY_SEC = 0.011;
export const STEREO_WIDTH_MAX_DEPTH_SEC = 0.0045;
export const STEREO_WIDTH_LFO_HZ = 0.31;
export class StereoWidth {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly ctx: BaseAudioContext;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly left: DelayNode;
  private readonly right: DelayNode;
  private readonly depthLeft: GainNode;
  private readonly depthRight: GainNode;
  private readonly lfo: OscillatorNode;
  private amount = 0;
  private disposed = false;
  constructor(ctx: BaseAudioContext, amount = 0) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.left = ctx.createDelay(STEREO_WIDTH_MAX_DELAY_SEC);
    this.right = ctx.createDelay(STEREO_WIDTH_MAX_DELAY_SEC);
    this.depthLeft = ctx.createGain();
    this.depthRight = ctx.createGain();
    this.lfo = ctx.createOscillator();
    this.lfo.type = "sine";
    this.lfo.frequency.value = STEREO_WIDTH_LFO_HZ;
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    this.input.connect(this.dry);
    this.dry.connect(this.output);
    this.input.connect(splitter);
    splitter.connect(this.left, 0);
    splitter.connect(this.right, 1);
    this.left.connect(merger, 0, 0);
    this.right.connect(merger, 0, 1);
    merger.connect(this.wet);
    this.wet.connect(this.output);
    this.lfo.connect(this.depthLeft);
    this.lfo.connect(this.depthRight);
    this.depthLeft.connect(this.left.delayTime);
    this.depthRight.connect(this.right.delayTime);
    this.left.delayTime.setValueAtTime(STEREO_WIDTH_BASE_DELAY_SEC, ctx.currentTime);
    this.right.delayTime.setValueAtTime(STEREO_WIDTH_BASE_DELAY_SEC, ctx.currentTime);
    this.lfo.start(0);
    this.setAmount(amount);
  }
  setAmount(amount: number): void {
    if (this.disposed) return;
    const clamped = Number.isFinite(amount) ? Math.max(0, Math.min(1, amount)) : 0;
    this.amount = clamped;
    const at = this.ctx.currentTime;
    this.wet.gain.setValueAtTime(clamped, at);
    this.dry.gain.setValueAtTime(1, at);
    const depth = STEREO_WIDTH_MAX_DEPTH_SEC * clamped;
    this.depthLeft.gain.setValueAtTime(depth, at);
    this.depthRight.gain.setValueAtTime(-depth, at);
  }
  getAmount(): number {
    return this.amount;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.lfo.stop(0);
    } catch {
      /* never started, or already stopped */
    }
    for (const node of [this.input, this.output, this.dry, this.wet, this.left, this.right, this.depthLeft, this.depthRight, this.lfo] as AudioNode[]) {
      try {
        node.disconnect();
      } catch {
        /* already torn down */
      }
    }
  }
}
