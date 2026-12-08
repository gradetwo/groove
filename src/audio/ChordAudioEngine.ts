import { scheduleNoteEnvelope } from "./noteEnvelope";
import { getChordMidiNotes, ChordDefinition } from "../utils/chordTheory";
import { VoiceRegistry, createEngineAudioContext } from "./voiceRegistry";
import { createMasterLimiter, type MasterLimiterHandle } from "./MasterLimiter";
import { initIosAudioUnlock } from "./iosAudioUnlock";
import { ArpConfig, StrumConfig, DEFAULT_ARP_CONFIG, DEFAULT_STRUM_CONFIG, expandArpeggioVoicing, buildArpeggioPattern, calculateStrumTiming } from "../utils/arpeggiatorTheory";
export type InstrumentTimbre = "piano" | "guitar" | "power-guitar";
export type PlayingStyle = "block" | "strum" | "arpeggio" | "ballad";
export interface ChordPlaybackInfo { chordIndex: number; totalChords: number; activeNotes: number[]; beatInBar: number; time: number; }
export class ChordAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: MasterLimiterHandle | null = null;
  private isPlaying = false;
  private voiceRegistry: VoiceRegistry = new VoiceRegistry(() => (this.ctx ? this.ctx.currentTime : 0));
  private timbre: InstrumentTimbre = "piano";
  private style: PlayingStyle = "block";
  private bpm = 110;
  private isLooping = true;
  private arpConfig: ArpConfig = { ...DEFAULT_ARP_CONFIG };
  private strumConfig: StrumConfig = { ...DEFAULT_STRUM_CONFIG };
  private distortionCurve: Float32Array | null = null;
  private timerId: any = null;
  private nextEventTime = 0;
  private currentChordIdx = 0;
  private activeChords: ChordDefinition[] = [];
  private onPlaybackStep?: (info: ChordPlaybackInfo) => void;
  constructor() {
    this.initAudioContext();
  }
  public initAudioContext(): AudioContext | null {
    try {
      if (!this.ctx) {
        this.ctx = createEngineAudioContext();
        if (this.ctx) {
          this.masterGain = this.ctx.createGain();
          this.masterGain.gain.setValueAtTime(0.75, this.ctx.currentTime);
          const limiterHandle = createMasterLimiter(this.ctx);
          this.masterLimiter = limiterHandle;
          this.masterGain.connect(limiterHandle.input);
          limiterHandle.output.connect(this.ctx.destination);
        }
      }
      if (this.ctx) {
        initIosAudioUnlock(this.ctx);
      }
    } catch (e) {
      console.warn("[ChordAudioEngine] Error initializing AudioContext:", e);
    }
    return this.ctx;
  }
  public async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === "suspended") {
      try {
        await this.ctx.resume();
      } catch (e) {
        console.warn("[ChordAudioEngine] Error resuming AudioContext:", e);
      }
    }
  }
  private registerVoice(source: AudioScheduledSourceNode, gain: GainNode, stopTime: number): void {
    this.voiceRegistry.register(source, gain, stopTime);
  }
  public panic(): void {
    this.voiceRegistry.panic();
  }
  public setTimbre(timbre: InstrumentTimbre): void {
    this.timbre = timbre;
  }
  public setStyle(style: PlayingStyle): void {
    this.style = style;
  }
  public setArpConfig(config: Partial<ArpConfig>): void {
    this.arpConfig = { ...this.arpConfig, ...config };
  }
  public getArpConfig(): ArpConfig {
    return { ...this.arpConfig };
  }
  public setStrumConfig(config: Partial<StrumConfig>): void {
    this.strumConfig = { ...this.strumConfig, ...config };
  }
  public getStrumConfig(): StrumConfig {
    return { ...this.strumConfig };
  }
  public setBpm(bpm: number): void {
    this.bpm = Math.max(40, Math.min(240, bpm));
  }
  public setLoop(loop: boolean): void {
    this.isLooping = loop;
  }
  public getIsPlaying(): boolean {
    return this.isPlaying;
  }
  private midiToFreq(midi: number): number {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }
  private getDistortionCurve(): Float32Array {
    if (this.distortionCurve) return this.distortionCurve;
    const nSamples = 44100;
    const curve = new Float32Array(nSamples);
    const k = 38;
    for (let i = 0; i < nSamples; i++) {
      const x = (i * 2) / nSamples - 1;
      curve[i] = Math.tanh(k * x) * 0.7 + Math.sin(x * Math.PI) * 0.15;
    }
    this.distortionCurve = curve;
    return curve;
  }
  private playPianoNote(midi: number, time: number, duration: number, velocity = 0.8): void {
    if (!this.ctx || !this.masterGain) return;
    const freq = this.midiToFreq(midi);
    const now = Math.max(time, this.ctx.currentTime);
    const naturalDecay = Math.max(0.6, 3.6 - (midi - 36) * 0.045);
    const noteDuration = Math.min(duration, naturalDecay);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const osc3 = this.ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(freq, now);
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(freq * 1.0008, now);
    osc3.type = "sine";
    osc3.frequency.setValueAtTime(freq * 2.0002, now);
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    const cutoff = Math.min(12000, freq * (3.5 + velocity * 2.5));
    filter.frequency.setValueAtTime(cutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.min(6000, freq * 1.8), now + noteDuration);
    const noteGain = this.ctx.createGain();
    const peakGain = Math.min(1.0, velocity * (0.28 / Math.sqrt(midi / 50)));
    const envelope = scheduleNoteEnvelope(noteGain.gain, { now, peak: peakGain, gateSec: noteDuration, options: { attackSec: 0.006, dropMaxSec: 0.22, dropRatio: 0.58 } });
    const hammerGain = this.ctx.createGain();
    const hammerOsc = this.ctx.createOscillator();
    hammerOsc.type = "triangle";
    hammerOsc.frequency.setValueAtTime(Math.min(1400, freq * 4.2), now);
    hammerGain.gain.setValueAtTime(velocity * 0.12, now);
    hammerGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    hammerOsc.connect(hammerGain);
    hammerGain.connect(filter);
    hammerOsc.start(now);
    hammerOsc.stop(now + 0.02);
    this.registerVoice(hammerOsc, hammerGain, now + 0.02);
    osc1.connect(noteGain);
    osc2.connect(noteGain);
    osc3.connect(noteGain);
    noteGain.connect(filter);
    filter.connect(this.masterGain);
    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    const stopTime = envelope.stopAt;
    osc1.stop(stopTime);
    osc2.stop(stopTime);
    osc3.stop(stopTime);
    this.registerVoice(osc1, noteGain, stopTime);
    this.registerVoice(osc2, noteGain, stopTime);
    this.registerVoice(osc3, noteGain, stopTime);
  }
  private playGuitarNote(midi: number, time: number, duration: number, velocity = 0.8): void {
    if (!this.ctx || !this.masterGain) return;
    const freq = this.midiToFreq(midi);
    const now = Math.max(time, this.ctx.currentTime);
    const noteDuration = Math.min(duration, 2.4);
    const osc = this.ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, now);
    const subOsc = this.ctx.createOscillator();
    subOsc.type = "triangle";
    subOsc.frequency.setValueAtTime(freq, now);
    const bodyFilter = this.ctx.createBiquadFilter();
    bodyFilter.type = "bandpass";
    bodyFilter.frequency.setValueAtTime(Math.max(120, Math.min(4200, freq * 1.5)), now);
    bodyFilter.Q.setValueAtTime(1.8, now);
    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.setValueAtTime(Math.min(9000, freq * 4.5), now);
    lowpass.frequency.exponentialRampToValueAtTime(Math.min(2200, freq * 1.3), now + 0.35);
    const gain = this.ctx.createGain();
    const peakGain = Math.min(0.9, velocity * 0.24);
    scheduleNoteEnvelope(gain.gain, { now, peak: peakGain, gateSec: noteDuration, options: { attackSec: 0.004, dropMaxSec: 0.18, dropRatio: 0.45 } });
    osc.connect(lowpass);
    subOsc.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    subOsc.start(now);
    const stopTime = now + noteDuration + 0.05;
    osc.stop(stopTime);
    subOsc.stop(stopTime);
    this.registerVoice(osc, gain, stopTime);
    this.registerVoice(subOsc, gain, stopTime);
  }
  private playPowerGuitarNote(midi: number, time: number, duration: number, velocity = 0.9): void {
    if (!this.ctx || !this.masterGain) return;
    const freq = this.midiToFreq(midi);
    const now = Math.max(time, this.ctx.currentTime);
    const noteDuration = Math.min(duration, 2.2);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.setValueAtTime(freq, now);
    osc2.type = "square";
    osc2.frequency.setValueAtTime(freq * 1.002, now);
    const preGain = this.ctx.createGain();
    preGain.gain.setValueAtTime(1.8, now);
    const distortion = this.ctx.createWaveShaper();
    distortion.curve = this.getDistortionCurve() as any;
    distortion.oversample = "2x";
    const cabFilter = this.ctx.createBiquadFilter();
    cabFilter.type = "lowpass";
    cabFilter.frequency.setValueAtTime(3600, now);
    cabFilter.Q.setValueAtTime(1.2, now);
    const cabHighpass = this.ctx.createBiquadFilter();
    cabHighpass.type = "highpass";
    cabHighpass.frequency.setValueAtTime(95, now);
    const gain = this.ctx.createGain();
    const peakGain = Math.min(0.85, velocity * 0.22);
    scheduleNoteEnvelope(gain.gain, { now, peak: peakGain, gateSec: noteDuration, options: { attackSec: 0.008, dropMaxSec: 0.4, dropRatio: 0.72 } });
    osc1.connect(preGain);
    osc2.connect(preGain);
    preGain.connect(distortion);
    distortion.connect(cabHighpass);
    cabHighpass.connect(cabFilter);
    cabFilter.connect(gain);
    gain.connect(this.masterGain);
    osc1.start(now);
    osc2.start(now);
    const stopTime = now + noteDuration + 0.05;
    osc1.stop(stopTime);
    osc2.stop(stopTime);
    this.registerVoice(osc1, gain, stopTime);
    this.registerVoice(osc2, gain, stopTime);
  }
  public triggerChord(
    chord: ChordDefinition,
    timbre?: InstrumentTimbre,
    style?: PlayingStyle,
    durationSec?: number,
    velocity = 0.85
  ): number[] {
    const t = timbre || this.timbre;
    const s = style || this.style;
    const notes = getChordMidiNotes(chord.root, chord.quality, 4, chord.inversion || 0, t);
    const dur = durationSec || (60 / this.bpm) * (chord.duration ?? 4);
    if (!this.ctx) this.initAudioContext();
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      const now = this.ctx.currentTime;
      this.playVoicing(notes, now, dur, t, s, velocity);
    }
    return notes;
  }
  public triggerNote(
    midi: number,
    timbre?: InstrumentTimbre,
    durationSec = 1.2,
    velocity = 0.85
  ): void {
    if (!this.ctx) this.initAudioContext();
    if (!this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume();
    const t = timbre || this.timbre;
    const now = this.ctx.currentTime;
    if (t === "piano") {
      this.playPianoNote(midi, now, durationSec, velocity);
    } else if (t === "power-guitar") {
      this.playPowerGuitarNote(midi, now, durationSec, velocity);
    } else {
      this.playGuitarNote(midi, now, durationSec, velocity);
    }
  }
  private playVoicing(
    notes: number[],
    time: number,
    duration: number,
    timbre: InstrumentTimbre,
    style: PlayingStyle,
    velocity = 0.8
  ): void {
    if (notes.length === 0) return;
    const playNote = (midi: number, t: number, d: number, v: number) => {
      if (timbre === "piano") {
        this.playPianoNote(midi, t, d, v);
      } else if (timbre === "power-guitar") {
        this.playPowerGuitarNote(midi, t, d, v);
      } else {
        this.playGuitarNote(midi, t, d, v);
      }
    };
    if (style === "block") {
      notes.forEach((midi, i) => {
        const microJitter = (i * 0.003) * (Math.random() * 0.5 + 0.75);
        playNote(midi, time + microJitter, duration, velocity);
      });
    } else if (style === "strum") {
      const timings = calculateStrumTiming(notes, this.strumConfig.direction, this.strumConfig.speedMs, this.currentChordIdx);
      timings.forEach((item) => {
        const noteTime = time + item.delaySec;
        const noteVel = velocity * item.velocityScale;
        playNote(item.midi, noteTime, Math.max(0.2, duration - item.delaySec), noteVel);
      });
    } else if (style === "arpeggio") {
      const expanded = expandArpeggioVoicing(notes, this.arpConfig.octaves);
      const arpSequence = buildArpeggioPattern(expanded, this.arpConfig.pattern);
      let stepRatio = 0.25;
      if (this.arpConfig.rate === "1/8") stepRatio = 0.5;
      else if (this.arpConfig.rate === "1/8T") stepRatio = 1 / 3;
      else if (this.arpConfig.rate === "1/16T") stepRatio = 1 / 6;
      const stepDur = (60 / this.bpm) * stepRatio;
      const totalSteps = Math.max(2, Math.floor(duration / stepDur));
      const noteDur = stepDur * Math.max(0.3, Math.min(1.8, this.arpConfig.gate * 1.4));
      for (let s = 0; s < totalSteps; s++) {
        let midi = arpSequence[s % arpSequence.length];
        if (this.arpConfig.pattern === "random") {
          midi = expanded[Math.floor(Math.random() * expanded.length)];
        }
        const noteTime = time + s * stepDur;
        const isAccent = s % 4 === 0;
        const noteVel = velocity * (isAccent ? 1.05 : 0.88);
        playNote(midi, noteTime, noteDur, noteVel);
      }
    } else if (style === "ballad") {
      const beatDur = 60 / this.bpm;
      const bassNote = notes[0];
      const upperNotes = notes.slice(1);
      playNote(bassNote, time, duration * 0.5, velocity * 1.1);
      playNote(bassNote, time + beatDur * 2, duration * 0.5, velocity * 0.85);
      [0, 1, 2, 3].forEach((b) => {
        const bTime = time + b * beatDur;
        upperNotes.forEach((midi, i) => {
          const jitter = i * 0.004;
          const v = velocity * (b === 0 ? 0.9 : b === 2 ? 0.85 : 0.65);
          playNote(midi, bTime + jitter, beatDur * 1.4, v);
        });
      });
    }
  }
  public startProgression(
    chords: ChordDefinition[],
    onStep?: (info: ChordPlaybackInfo) => void
  ): void {
    if (chords.length === 0) return;
    if (!this.ctx) this.initAudioContext();
    if (!this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume();
    this.stop();
    this.activeChords = chords;
    this.onPlaybackStep = onStep;
    this.isPlaying = true;
    this.currentChordIdx = 0;
    this.nextEventTime = this.ctx.currentTime + 0.05;
    this.scheduleNext();
  }
  private scheduleNext = () => {
    if (!this.isPlaying || !this.ctx || this.activeChords.length === 0) return;
    const chord = this.activeChords[this.currentChordIdx];
    const chordBeats = chord.duration ?? 4;
    const beatDur = 60 / this.bpm;
    const chordDurationSec = chordBeats * beatDur;
    const notes = getChordMidiNotes(chord.root, chord.quality, 4, chord.inversion || 0, this.timbre);
    this.playVoicing(notes, this.nextEventTime, chordDurationSec, this.timbre, this.style, 0.85);
    if (this.onPlaybackStep) {
      this.onPlaybackStep({ chordIndex: this.currentChordIdx, totalChords: this.activeChords.length, activeNotes: notes, beatInBar: 1, time: this.nextEventTime });
    }
    this.nextEventTime += chordDurationSec;
    this.currentChordIdx++;
    if (this.currentChordIdx >= this.activeChords.length) {
      if (this.isLooping) {
        this.currentChordIdx = 0;
      } else {
        this.stop();
        return;
      }
    }
    const waitMs = Math.max(20, (this.nextEventTime - this.ctx.currentTime - 0.08) * 1000);
    this.timerId = setTimeout(this.scheduleNext, waitMs);
  };
  public stop(): void {
    this.isPlaying = false;
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.panic();
  }
  public destroy(): void {
    this.stop();
    if (this.masterLimiter) {
      this.masterLimiter.dispose();
      this.masterLimiter = null;
    }
    if (this.ctx && this.ctx.state !== "closed") {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
  }
}
