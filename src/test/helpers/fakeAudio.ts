export class FakeAudioParam {
  value = 0;
  events: Array<{ type: string; value: number; time: number; timeConstant?: number }> = [];
  exponentialTargets: number[] = [];
  setValueAtTime(value: number, time = 0) {
    this.events.push({ type: "setValueAtTime", value, time });
    this.value = value;
    return this;
  }
  linearRampToValueAtTime(value: number, time = 0) {
    if (!Number.isFinite(value)) throw new RangeError(`linearRampToValueAtTime: ${value}`);
    this.events.push({ type: "linearRampToValueAtTime", value, time });
    this.value = value;
    return this;
  }
  exponentialRampToValueAtTime(value: number, time = 0) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(`exponentialRampToValueAtTime target must be > 0, got ${value}`);
    }
    this.exponentialTargets.push(value);
    this.events.push({ type: "exponentialRampToValueAtTime", value, time });
    this.value = value;
    return this;
  }
  setTargetAtTime(value: number, time = 0, timeConstant = 0) {
    this.events.push({ type: "setTargetAtTime", value, time, timeConstant });
    this.value = value;
    return this;
  }
  setValueCurveAtTime() {
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
  cancelAndHoldAtTime() {
    return this;
  }
}
export class FakeNode {
  channelCount = 2;
  channelCountMode: ChannelCountMode = "max";
  channelInterpretation: ChannelInterpretation = "speakers";
  incoming: FakeNode[] = [];
  outgoing: Array<{ node: FakeNode; outputIndex: number; inputIndex: number }> = [];
  disconnectCalls = 0;
  connect(destination?: unknown, outputIndex = 0, inputIndex = 0) {
    if (destination instanceof FakeNode) {
      destination.incoming.push(this);
      this.outgoing.push({ node: destination, outputIndex, inputIndex });
    }
    return destination ?? this;
  }
  disconnect() {
    this.disconnectCalls += 1;
    return this;
  }
}
export class FakeGainNode extends FakeNode {
  gain = new FakeAudioParam();
}
export class FakePeriodicWave {
  constructor(
    public real: Float32Array,
    public imag: Float32Array
  ) {}
}
export class FakeOscillatorNode extends FakeNode {
  type = "sine";
  frequency = new FakeAudioParam();
  detune = new FakeAudioParam();
  started = false;
  periodicWave: FakePeriodicWave | null = null;
  setPeriodicWave(wave: FakePeriodicWave) {
    this.periodicWave = wave;
  }
  startedAt: number[] = [];
  stoppedAt: number[] = [];
  start(when = 0) {
    this.started = true;
    this.startedAt.push(when);
  }
  stop(when = 0) {
    this.stoppedAt.push(when);
  }
}
export class FakeFilterNode extends FakeNode {
  type = "lowpass";
  frequency = new FakeAudioParam();
  Q = new FakeAudioParam();
  gain = new FakeAudioParam();
}
export class FakeBufferSourceNode extends FakeNode {
  buffer: unknown = null;
  playbackRate = new FakeAudioParam();
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  started: Array<{ when: number; offset: number; duration?: number }> = [];
  stopCalls: Array<number | undefined> = [];
  start(when = 0, offset = 0, duration?: number) {
    this.started.push(duration === undefined ? { when, offset } : { when, offset, duration });
  }
  stop(when?: number) {
    this.stopCalls.push(when);
  }
  onended: (() => void) | null = null;
  finish() {
    this.onended?.();
  }
}
export class FakeStereoPannerNode extends FakeNode {
  pan = new FakeAudioParam();
}
export class FakeWaveShaperNode extends FakeNode {
  curve: unknown = null;
  oversample = "none";
}
export class FakePannerNode extends FakeNode {
  panningModel: PanningModelType = "equalpower";
  distanceModel: DistanceModelType = "inverse";
  refDistance = 1;
  maxDistance = 10000;
  rolloffFactor = 1;
  coneInnerAngle = 360;
  coneOuterAngle = 360;
  coneOuterGain = 0;
  positionX = new FakeAudioParam();
  positionY = new FakeAudioParam();
  positionZ = new FakeAudioParam();
  orientationX = new FakeAudioParam();
  orientationY = new FakeAudioParam();
  orientationZ = new FakeAudioParam();
  legacyPosition: { x: number; y: number; z: number } | null = null;
  setPosition(x: number, y: number, z: number) {
    this.legacyPosition = { x, y, z };
  }
}
export class FakeConvolverNode extends FakeNode {
  buffer: unknown = null;
}
export class FakeDelayNode extends FakeNode {
  delayTime = new FakeAudioParam();
  maxDelayTime = 1;
}
export class FakeCompressorNode extends FakeNode {
  threshold = new FakeAudioParam();
  knee = new FakeAudioParam();
  ratio = new FakeAudioParam();
  attack = new FakeAudioParam();
  release = new FakeAudioParam();
  reduction = 0;
}
export class FakeChannelSplitterNode extends FakeNode {
  constructor(public numberOfOutputs = 2) {
    super();
  }
}
export class FakeChannelMergerNode extends FakeNode {
  constructor(public numberOfInputs = 2) {
    super();
  }
}
export class FakeAnalyserNode extends FakeNode {
  fftSize = 2048;
  frequencyBinCount = 1024;
  getByteFrequencyData() {}
  getByteTimeDomainData() {}
  getFloatFrequencyData() {}
}
export class FakeAudioBuffer {
  constructor(
    public numberOfChannels: number,
    public length: number,
    public sampleRate: number
  ) {}
  private channels = new Map<number, Float32Array>();
  get duration(): number {
    return this.length / this.sampleRate;
  }
  getChannelData(channel: number): Float32Array {
    if (!this.channels.has(channel)) this.channels.set(channel, new Float32Array(this.length));
    return this.channels.get(channel)!;
  }
  copyToChannel(source: Float32Array, channel: number, startInChannel = 0): void {
    const target = this.getChannelData(channel);
    const offset = Math.max(0, Math.floor(startInChannel));
    if (offset >= target.length) return;
    const count = Math.min(source.length, target.length - offset);
    target.set(source.subarray(0, count), offset);
  }
}
export class FakeAudioGraph {
  destination = new FakeNode();
  createdGains: FakeGainNode[] = [];
  createdOscillators: FakeOscillatorNode[] = [];
  createdFilters: FakeFilterNode[] = [];
  createdPanners: FakeStereoPannerNode[] = [];
  createdSpatialPanners: FakePannerNode[] = [];
  createdBufferSources: FakeBufferSourceNode[] = [];
  createdChannelSplitters: FakeChannelSplitterNode[] = [];
  createdChannelMergers: FakeChannelMergerNode[] = [];
  createGain() {
    const node = new FakeGainNode();
    this.createdGains.push(node);
    return node;
  }
  createOscillator() {
    const node = new FakeOscillatorNode();
    this.createdOscillators.push(node);
    return node;
  }
  createPeriodicWave(real: Float32Array, imag: Float32Array) {
    return new FakePeriodicWave(real, imag);
  }
  createBiquadFilter() {
    const node = new FakeFilterNode();
    this.createdFilters.push(node);
    return node;
  }
  createBufferSource() {
    const node = new FakeBufferSourceNode();
    this.createdBufferSources.push(node);
    return node;
  }
  createStereoPanner() {
    const node = new FakeStereoPannerNode();
    this.createdPanners.push(node);
    return node;
  }
  createPanner() {
    const node = new FakePannerNode();
    this.createdSpatialPanners.push(node);
    return node;
  }
  createWaveShaper() {
    return new FakeWaveShaperNode();
  }
  createConvolver() {
    return new FakeConvolverNode();
  }
  createdDelays: FakeDelayNode[] = [];
  createDelay(maxDelayTime = 1) {
    const node = new FakeDelayNode();
    node.maxDelayTime = maxDelayTime;
    this.createdDelays.push(node);
    return node;
  }
  createDynamicsCompressor() {
    return new FakeCompressorNode();
  }
  createAnalyser() {
    return new FakeAnalyserNode();
  }
  createChannelSplitter(numberOfOutputs = 2) {
    const node = new FakeChannelSplitterNode(numberOfOutputs);
    this.createdChannelSplitters.push(node);
    return node;
  }
  createChannelMerger(numberOfInputs = 2) {
    const node = new FakeChannelMergerNode(numberOfInputs);
    this.createdChannelMergers.push(node);
    return node;
  }
  createBuffer(numberOfChannels: number, length: number, sampleRate: number) {
    return new FakeAudioBuffer(numberOfChannels, length, sampleRate);
  }
}
export class FakeAudioContext extends FakeAudioGraph {
  currentTime = 0;
  sampleRate = 44100;
  state: AudioContextState = "running";
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    this.state = "suspended";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
}
export class FakeOfflineAudioContext extends FakeAudioGraph {
  currentTime = 0;
  state: AudioContextState = "suspended";
  static workletsAvailable = true;
  audioWorklet: { addModule: (url: string) => Promise<void> } | undefined =
    FakeOfflineAudioContext.workletsAvailable ? { addModule: async (_url: string) => undefined } : undefined;
  static lastInstance: FakeOfflineAudioContext | null = null;
  static silenceLevel = 0.5;
  constructor(
    public numberOfChannels: number,
    public length: number,
    public sampleRate: number
  ) {
    super();
    FakeOfflineAudioContext.lastInstance = this;
  }
  startRendering() {
    const buffer = new FakeAudioBuffer(this.numberOfChannels, this.length, this.sampleRate);
    if (FakeOfflineAudioContext.silenceLevel > 0) {
      buffer.getChannelData(0).fill(FakeOfflineAudioContext.silenceLevel);
    }
    return Promise.resolve(buffer);
  }
}
export function installFakeAudioContext(): () => void {
  const g = globalThis as any;
  const originalGlobal = g.AudioContext;
  const originalWindow = g.window?.AudioContext;
  const originalWebkit = g.window?.webkitAudioContext;
  g.AudioContext = FakeAudioContext;
  if (g.window) {
    g.window.AudioContext = FakeAudioContext;
    g.window.webkitAudioContext = FakeAudioContext;
  }
  return () => {
    g.AudioContext = originalGlobal;
    if (g.window) {
      g.window.AudioContext = originalWindow;
      g.window.webkitAudioContext = originalWebkit;
    }
  };
}
export function installFakeOfflineAudioContext(): () => void {
  const originalWindow = (globalThis as any).window?.OfflineAudioContext;
  const originalGlobal = (globalThis as any).OfflineAudioContext;
  (globalThis as any).OfflineAudioContext = FakeOfflineAudioContext;
  if ((globalThis as any).window) {
    (globalThis as any).window.OfflineAudioContext = FakeOfflineAudioContext;
  }
  FakeOfflineAudioContext.silenceLevel = 0.5;
  FakeOfflineAudioContext.workletsAvailable = true;
  return () => {
    (globalThis as any).OfflineAudioContext = originalGlobal;
    if ((globalThis as any).window) {
      (globalThis as any).window.OfflineAudioContext = originalWindow;
    }
    FakeOfflineAudioContext.silenceLevel = 0.5;
    FakeOfflineAudioContext.workletsAvailable = true;
  };
}
