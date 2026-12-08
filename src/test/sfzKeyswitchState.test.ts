import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSfz, regionsForNote } from "../audio/sfz/parse";
import { KeyswitchState } from "../audio/sfz/keyswitch";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import { createArrangementPlayer } from "../audio/playerFromEngine";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
import type { SampleAsset } from "../data/sampleCatalogue";
const FIXTURES = join(__dirname, "fixtures", "sfz", "vsco2ce");
const CELLO_KS = readFileSync(join(FIXTURES, "CelloEns-KS.sfz"), "utf8");
const cello = { assetId: "vsco2ce:CelloEns-KS", sfz: { url: "https://example.test/CelloEns-KS.sfz" } };
const NOTE = 60;
function play(text: string, note: number, state: KeyswitchState, options: { velocity?: number } = {}) {
  state.noteOn(note, options.velocity ?? 100);
  return resolveInstrumentNote(cello, text, note, { keyswitch: state, ...options });
}
describe("sw_default is the state a patch loads in", () => {
  it("⭐ answers the file's default articulation before any key is pressed", () => {
    const state = new KeyswitchState();
    const first = play(CELLO_KS, NOTE, state);
    expect(first.ok).toBe(true);
    expect(first.note!.switchLabel).toBe("C6 Sustain Vibrato");
    expect(state.gate().switch).toBe(84);
    expect(state.gate().previousNote).toBeUndefined();
  });
  it("uses the chosen articulation as the starting state instead, through the same mechanism", () => {
    const state = new KeyswitchState();
    const first = resolveInstrumentNote(cello, CELLO_KS, NOTE, { keyswitch: state, technique: "spiccato" });
    expect(first.note!.switchLabel).toBe("D6 Spiccato");
    expect(state.gate().switch).toBe(86);
  });
});
describe("sw_last is sticky — the keyswitch keeps applying after it is released", () => {
  it("⭐ selecting the C#6 tremolo makes the following notes tremolo, and releasing C#6 does not undo it", () => {
    const state = new KeyswitchState();
    expect(play(CELLO_KS, NOTE, state).note!.samplePath).toContain("susvib_");
    state.noteOn(85, 100);
    const after = play(CELLO_KS, NOTE, state);
    expect(after.ok).toBe(true);
    expect(after.note!.samplePath).toContain("trem_");
    expect(after.note!.switchLabel).toBe("C#6 Tremolo");
    state.noteOff(85);
    const released = play(CELLO_KS, NOTE, state);
    expect(released.note!.samplePath).toContain("trem_");
    expect(released.note!.switchLabel).toBe("C#6 Tremolo");
    state.noteOn(86, 100);
    expect(play(CELLO_KS, NOTE, state).note!.samplePath).toContain("spic_");
  });
  it("keeps one track's switch out of another's", () => {
    const violinTrack = new KeyswitchState();
    const celloTrack = new KeyswitchState();
    violinTrack.noteOn(85, 100);
    expect(play(CELLO_KS, NOTE, violinTrack).note!.switchLabel).toBe("C#6 Tremolo");
    const other = play(CELLO_KS, NOTE, celloTrack);
    expect(other.note!.switchLabel).toBe("C6 Sustain Vibrato");
    expect(celloTrack.gate().switch).toBe(84);
  });
});
const HELD = [
  "<global> sw_lokey=36 sw_hikey=38",
  "<group> sw_down=36 sw_label=Held Ornament",
  "<region> sample=ornament.wav lokey=60 hikey=60 pitch_keycenter=60",
  "<group> sw_up=36 sw_label=Default While Not Held",
  "<region> sample=plain.wav lokey=60 hikey=60 pitch_keycenter=60",
].join("\n");
describe("sw_down and sw_up are non-sticky — they apply only while the key is held", () => {
  it("⭐ sw_down applies while held and stops the moment it is released", () => {
    const state = new KeyswitchState();
    expect(play(HELD, NOTE, state).note!.samplePath).toBe("plain.wav");
    state.noteOn(36, 100);
    const held = play(HELD, NOTE, state);
    expect(held.ok).toBe(true);
    expect(held.note!.samplePath).toBe("ornament.wav");
    state.noteOff(36);
    expect(play(HELD, NOTE, state).note!.samplePath).toBe("plain.wav");
    expect([...state.gate().down]).toEqual([]);
  });
  it("reports which switches are held, so a surface can show the state rather than guess it", () => {
    const state = new KeyswitchState();
    play(HELD, NOTE, state);
    state.noteOn(36, 100);
    expect([...state.gate().down]).toEqual([36]);
    expect(state.describe().down).toEqual([36]);
    state.noteOff(36);
    expect(state.describe().down).toEqual([]);
  });
});
const LEGATO = [
  "<group> sw_previous=60 sw_label=From C4",
  "<region> sample=from_c4.wav lokey=64 hikey=64 pitch_keycenter=64",
  "<group> sw_previous=62 sw_label=From D4",
  "<region> sample=from_d4.wav lokey=64 hikey=64 pitch_keycenter=64",
].join("\n");
describe("sw_previous uses the pitch of the last note-on", () => {
  it("⭐ answers a different region depending on which note was played before", () => {
    const afterC4 = new KeyswitchState();
    afterC4.noteOn(60, 100);
    expect(play(LEGATO, 64, afterC4).note!.samplePath).toBe("from_c4.wav");
    const afterD4 = new KeyswitchState();
    afterD4.noteOn(62, 100);
    expect(play(LEGATO, 64, afterD4).note!.samplePath).toBe("from_d4.wav");
    expect(play(LEGATO, 64, new KeyswitchState()).ok).toBe(false);
  });
  it("uses the note-on before this one, not the note that happens to be most recent", () => {
    const state = new KeyswitchState();
    state.noteOn(60, 100);
    state.noteOff(60);
    expect(play(LEGATO, 64, state).note!.samplePath).toBe("from_c4.wav");
  });
});
describe("sw_lokey / sw_hikey decide which notes are switches", () => {
  it("⭐ does not let a note outside the range move the switch, even when a region's sw_last names it", () => {
    const contradictory = "<global> sw_lokey=24 sw_hikey=26\n<group> sw_last=30 sw_label=Out Of Range\n<region> sample=out.wav lokey=60 hikey=60 pitch_keycenter=60";
    const state = new KeyswitchState();
    play(contradictory, NOTE, state);
    expect(state.gate().switch).toBeUndefined();
    state.noteOn(30, 100);
    expect(state.gate().switch).toBeUndefined();
    expect(play(contradictory, NOTE, state).ok).toBe(false);
  });
  it("does not let a note outside the real program's range move its switch", () => {
    const state = new KeyswitchState();
    play(CELLO_KS, NOTE, state);
    state.noteOn(80, 100);
    expect(state.gate().switch).toBe(84);
    expect(play(CELLO_KS, NOTE, state).note!.switchLabel).toBe("C6 Sustain Vibrato");
  });
  it("does move the switch for a note inside the range, even one no region selects", () => {
    const state = new KeyswitchState();
    play(CELLO_KS, NOTE, state);
    state.noteOn(87, 100);
    expect(state.gate().switch).toBe(87);
    expect(play(CELLO_KS, NOTE, state).note!.samplePath).toContain("pizzT_");
  });
});
const RANGE = [
  "<group> sw_lolast=36 sw_hilast=38 sw_label=Shared Take",
  "<region> sample=shared.wav lokey=60 hikey=60 pitch_keycenter=60",
  "<group> sw_last=40 sw_label=Other",
  "<region> sample=other.wav lokey=60 hikey=60 pitch_keycenter=60",
].join("\n");
describe("sw_lolast / sw_hilast — sw_last over a range of keyswitches", () => {
  it("⭐ is reachable from every switch inside its range", () => {
    for (const key of [36, 37, 38]) {
      const state = new KeyswitchState();
      state.noteOn(key, 100);
      expect(play(RANGE, NOTE, state).note!.samplePath, `switch ${key}`).toBe("shared.wav");
    }
  });
  it("is not reachable from outside the range", () => {
    const state = new KeyswitchState();
    state.noteOn(39, 100);
    expect(play(RANGE, NOTE, state).ok).toBe(false);
  });
  it("does not answer for a switch value outside its range", () => {
    const state = new KeyswitchState();
    state.noteOn(40, 100);
    expect(play(RANGE, NOTE, state).note!.samplePath).toBe("other.wav");
  });
  it("treats a one-ended range as the one-value range it is", () => {
    const highOnly = "<group> sw_hilast=38 sw_label=Up To 38\n<region> sample=up.wav lokey=60 hikey=60 pitch_keycenter=60";
    const at38 = new KeyswitchState();
    play(highOnly, NOTE, at38);
    at38.noteOn(38, 100);
    expect(play(highOnly, NOTE, at38).note!.samplePath).toBe("up.wav");
    const at37 = new KeyswitchState();
    play(highOnly, NOTE, at37);
    at37.noteOn(37, 100);
    expect(play(highOnly, NOTE, at37).ok).toBe(false);
  });
});
describe("sw_vel=previous — the region takes the previous note's velocity", () => {
  const VEL = [
    "<group> sw_vel=previous lovel=100 hivel=127",
    "<region> sample=loud.wav lokey=60 hikey=60 pitch_keycenter=60",
    "<group> sw_vel=previous lovel=0 hivel=99",
    "<region> sample=soft.wav lokey=60 hikey=60 pitch_keycenter=60",
  ].join("\n");
  it("⭐ selects the layer the previous note's velocity names, not this note's own", () => {
    const state = new KeyswitchState();
    state.noteOn(55, 120);
    expect(play(VEL, 60, state, { velocity: 40 }).note!.samplePath).toBe("loud.wav");
    expect(resolveInstrumentNote(cello, VEL, 60, { velocity: 40 }).note!.samplePath).toBe("soft.wav");
  });
});
describe("the keyswitch note itself", () => {
  const SOUNDING_SWITCH = [
    "<group> sw_last=36 sw_label=The Switch",
    "<region> sample=switch.wav lokey=36 hikey=36 pitch_keycenter=36",
    "<region> sample=plain.wav lokey=60 hikey=60 pitch_keycenter=60",
  ].join("\n");
  it("⭐ sounds when a region's key range covers it — sfizz does not suppress it", () => {
    const state = new KeyswitchState();
    const switchNote = play(SOUNDING_SWITCH, 36, state);
    expect(switchNote.ok).toBe(true);
    expect(switchNote.note!.samplePath).toBe("switch.wav");
    expect(state.gate().switch).toBe(36);
    expect(play(SOUNDING_SWITCH, 60, state).note!.samplePath).toBe("plain.wav");
  });
  it("still moves the switch when no region covers it, which is the conventional layout", () => {
    const state = new KeyswitchState();
    const sounding = play(CELLO_KS, 85, state);
    expect(sounding.ok).toBe(false);
    expect(state.gate().switch).toBe(85);
    expect(play(CELLO_KS, NOTE, state).note!.switchLabel).toBe("C#6 Tremolo");
  });
});
describe("a file with no sw_default and no key pressed still answers nothing", () => {
  const NO_DEFAULT = [
    "<group> sw_lokey=36 sw_hikey=38 sw_last=36 sw_label=Sustain",
    "<region> sample=sus.wav lokey=60 hikey=60 pitch_keycenter=60",
    "<group> sw_last=37 sw_label=Tremolo",
    "<region> sample=trem.wav lokey=60 hikey=60 pitch_keycenter=60",
  ].join("\n");
  it("⛔ is refused with a reason before any switch is pressed, and plays after one is", () => {
    const state = new KeyswitchState();
    const before = play(NO_DEFAULT, NOTE, state);
    expect(before.ok).toBe(false);
    expect(before.reason).toContain("no playback");
    expect(state.gate().switch).toBeUndefined();
    state.noteOn(37, 100);
    const after = play(NO_DEFAULT, NOTE, state);
    expect(after.ok).toBe(true);
    expect(after.note!.samplePath).toBe("trem.wav");
    expect(after.note!.switchLabel).toBe("Tremolo");
  });
  it("is still refused by the pure region search, which is the same rule without a state object", () => {
    expect(regionsForNote(parseSfz(NO_DEFAULT), NOTE)).toHaveLength(0);
    expect(regionsForNote(parseSfz(NO_DEFAULT), NOTE, 100, 1, { switch: 37 })).toHaveLength(1);
  });
});
const KS_SFZ = [
  "<group> sw_default=36 sw_lokey=36 sw_hikey=38 sw_last=36 sw_label=C2 Sustain",
  "<region> sample=sus.wav lokey=60 hikey=72 pitch_keycenter=60",
  "<group> sw_last=37 sw_label=C#2 Tremolo",
  "<region> sample=trem.wav lokey=60 hikey=72 pitch_keycenter=60",
].join("\n");
const KS_ASSETS: SampleAsset[] = [
  { assetId: "ks", name: "Keyswitch instrument", kind: "one-shot", seconds: 1, sfz: { url: "/samples/ks.sfz", path: "ks.sfz" } },
  { assetId: "sus.wav", name: "sus", kind: "one-shot", seconds: 1, url: "/samples/sus.wav" },
  { assetId: "trem.wav", name: "trem", kind: "one-shot", seconds: 1, url: "/samples/trem.wav" },
];
function playerWith(context: FakeAudioContext) {
  return createArrangementPlayer({
    engine: { audioContext: context as never, musicDestination: context.createGain() as never },
    loadCatalogue: async () => ({ assets: KS_ASSETS }),
    decode: async () => new FakeAudioBuffer(1, 48000, 48000) as unknown as AudioBuffer,
    fetchSfzText: async () => KS_SFZ,
  });
}
describe("the live keyboard path holds the state", () => {
  it("⭐ a keyswitch key press changes what the *next* key press plays, and the release does not undo it", async () => {
    const player = playerWith(new FakeAudioContext());
    const before = await player.audition!({ assetId: "ks", midi: 65, trackId: "track-a" });
    expect(before.ok && before.samplePath).toBe("sus.wav");
    expect(before.ok && before.switchLabel).toBe("C2 Sustain");
    const press = await player.audition!({ assetId: "ks", midi: 37, trackId: "track-a" });
    expect(press.ok).toBe(false);
    const after = await player.audition!({ assetId: "ks", midi: 65, trackId: "track-a" });
    expect(after.ok && after.samplePath).toBe("trem.wav");
    expect(after.ok && after.switchLabel).toBe("C#2 Tremolo");
    player.releaseNote!({ midi: 37, trackId: "track-a" });
    const released = await player.audition!({ assetId: "ks", midi: 65, trackId: "track-a" });
    expect(released.ok && released.samplePath).toBe("trem.wav");
  });
  it("⭐ keeps two tracks' switches apart, which is the owner's 多轨不能串", async () => {
    const player = playerWith(new FakeAudioContext());
    const pressSwitch = await player.audition!({ assetId: "ks", midi: 37, trackId: "track-a" });
    expect(pressSwitch.ok).toBe(false);
    const a = await player.audition!({ assetId: "ks", midi: 65, trackId: "track-a" });
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.samplePath).toBe("trem.wav");
    const b = await player.audition!({ assetId: "ks", midi: 65, trackId: "track-b" });
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(b.samplePath).toBe("sus.wav");
    expect(b.switchLabel).toBe("C2 Sustain");
  });
  it("⭐ lets a release take a sw_down ornament straight back out, through the same path", async () => {
    const held = [
      "<global> sw_lokey=36 sw_hikey=38",
      "<group> sw_down=36 sw_label=Held Ornament",
      "<region> sample=ornament.wav lokey=60 hikey=72 pitch_keycenter=60",
      "<group> sw_up=36 sw_label=Default While Not Held",
      "<region> sample=plain.wav lokey=60 hikey=72 pitch_keycenter=60",
    ].join("\n");
    const player = createArrangementPlayer({
      engine: { audioContext: new FakeAudioContext() as never, musicDestination: new FakeAudioContext().createGain() as never },
      loadCatalogue: async () => ({ assets: [...KS_ASSETS, { assetId: "ornament.wav", name: "o", kind: "one-shot", seconds: 1, url: "/samples/ornament.wav" },
        { assetId: "plain.wav", name: "p", kind: "one-shot", seconds: 1, url: "/samples/plain.wav" }] }),
      decode: async () => new FakeAudioBuffer(1, 48000, 48000) as unknown as AudioBuffer,
      fetchSfzText: async () => held,
    });
    const before = await player.audition!({ assetId: "ks", midi: 65, trackId: "t" });
    expect(before.ok && before.samplePath).toBe("plain.wav");
    expect((await player.audition!({ assetId: "ks", midi: 36, trackId: "t" })).ok).toBe(false);
    const ornament = await player.audition!({ assetId: "ks", midi: 65, trackId: "t" });
    expect(ornament.ok).toBe(true);
    if (!ornament.ok) return;
    expect(ornament.samplePath).toBe("ornament.wav");
    player.releaseNote!({ midi: 36, trackId: "t" });
    const released = await player.audition!({ assetId: "ks", midi: 65, trackId: "t" });
    expect(released.ok).toBe(true);
    if (!released.ok) return;
    expect(released.samplePath).toBe("plain.wav");
  });
});
