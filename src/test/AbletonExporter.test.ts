import { describe, it, expect } from "vitest";
import { buildAbletonLiveSetXml, exportAbletonLiveSet, TRACK_COLOR_PALETTES, TRACK_MIDI_MAPPINGS, ExportAlsOptions } from "../audio/AbletonExporter";
import { SequencerPattern } from "../types/genre";
describe("Ableton Live (.als) Project Exporter (P7-01)", () => {
  const mockPattern: SequencerPattern = {
    genre_id: "techno",
    bpm: 130,
    timeSignature: "4/4",
    resolution: "1/16",
    scale: "minor",
    swing: 20,
    totalSteps: 16,
    tracks: [
      {
        track_id: "kick",
        name: "Kick 909",
        instrument: "kick",
        steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        velocity: [127, 0, 0, 0, 110, 0, 0, 0, 120, 0, 0, 0, 110, 0, 0, 0],
        volume: 0.9,
        pan: 0.0,
      },
      {
        track_id: "snare",
        name: "Snare Drum",
        instrument: "snare",
        steps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        velocity: [0, 0, 0, 0, 115, 0, 0, 0, 0, 0, 0, 0, 115, 0, 0, 0],
        sendA: 0.25,
      },
      { track_id: "hihat", name: "Hi-Hat", instrument: "hihat", steps: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 0], ratchet: [1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] },
      { track_id: "percussion", name: "Clap", instrument: "clap", steps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], mute: true },
      {
        track_id: "bass",
        name: "Acid Bass",
        instrument: "synth_bass",
        steps: [1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
        pitch: [36, null, 36, null, null, 39, null, null, 41, null, null, 43, null, null, 36, null],
        solo: true,
      },
      {
        track_id: "chords",
        name: "Dub Chords",
        instrument: "polysynth",
        steps: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
        pitch: [48, null, null, null, null, null, null, null, 51, null, null, null, null, null, null, null],
        sendA: 0.5,
        sendB: 0.4,
      },
      {
        track_id: "lead",
        name: "Saw Lead",
        instrument: "lead",
        steps: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
        pitch: [60, 63, 67, 70, 60, 63, 67, 70, 60, 63, 67, 70, 60, 63, 67, 72],
      },
      { track_id: "fx", name: "Noise Sweep", instrument: "fx", steps: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], pitch: [72] },
    ],
  };
  it("builds valid Ableton XML schema string with 8 tracks and master controls", () => {
    const xml = buildAbletonLiveSetXml({ bpm: 130, pattern: mockPattern, genreName: "Berlin Techno" });
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<Ableton MajorVersion="5" MinorVersion="10.0_377"');
    expect(xml).toContain("</Ableton>");
    const midiTracks = xml.match(/<MidiTrack Id="\d+"/g);
    expect(midiTracks).toHaveLength(8);
    const returnTracks = xml.match(/<ReturnTrack Id="\d+"/g);
    expect(returnTracks).toHaveLength(2);
    expect(xml).toContain("<MasterTrack Id=");
    expect(xml).toContain('<EffectiveName Value="Master" />');
    expect(xml).toContain('<Manual Value="130" />');
    expect(xml).toContain('<Numerator Value="4" />');
    expect(xml).toContain('<Denominator Value="4" />');
    expect(xml).toContain('Value="Berlin Techno Groove"');
  });
  it("assigns distinct 70-color palette indices and mixer attributes per track", () => {
    const xml = buildAbletonLiveSetXml({ bpm: 120, pattern: mockPattern, genreName: "Deep House" });
    expect(xml).toContain('<EffectiveName Value="Kick 909" />');
    expect(xml).toContain('<ColorIndex Value="154" />');
    expect(xml).toContain('<EffectiveName Value="Snare Drum" />');
    expect(xml).toContain('<ColorIndex Value="157" />');
    expect(xml).toContain('<EffectiveName Value="Clap" />');
    expect(xml).toContain('<ColorIndex Value="159" />');
    expect(xml).toContain('<Speaker>\n\t\t\t\t\t\t<LomId Value="0" />\n\t\t\t\t\t\t<Manual Value="false" />');
    expect(xml).toContain('<EffectiveName Value="Acid Bass" />');
    expect(xml).toContain('<ColorIndex Value="163" />');
    expect(xml).toContain('<SoloSink Value="true" />');
    expect(xml).toContain('<EffectiveName Value="Dub Chords" />');
    expect(xml).toContain('<Manual Value="0.5" />');
    expect(xml).toContain('<Manual Value="0.4" />');
  });
  it("converts notes, ratchets, swing, and chord voicings into KeyTracks", () => {
    const xml = buildAbletonLiveSetXml({ bpm: 124, pattern: mockPattern, genreName: "Minimal" });
    expect(xml).toContain('<MidiKey Value="36" />');
    expect(xml).toContain('<MidiNoteEvent Time="0.000000"');
    expect(xml).toContain('Velocity="127"');
    expect(xml).toContain('Time="0.500000"');
    expect(xml).toContain('Time="0.625000"');
    expect(xml).toContain('<MidiKey Value="46" />');
    expect(xml).toContain('<MidiKey Value="48" />');
    expect(xml).toContain('<MidiKey Value="51" />');
    expect(xml).toContain('<MidiKey Value="55" />');
  });
  it("exports a valid gzip-compressed .als file package", async () => {
    const options: ExportAlsOptions = { bpm: 128, pattern: mockPattern, genreName: "Peak Time Techno" };
    const result = await exportAbletonLiveSet(options);
    expect(result.filename).toBe("Peak_Time_Techno.als");
    expect(result.xml).toBeDefined();
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(result.blob).toBeInstanceOf(Blob);
    expect(result.data[0]).toBe(0x1f);
    expect(result.data[1]).toBe(0x8b);
    expect(result.data.length).toBeGreaterThan(500);
    const ds = new DecompressionStream("gzip");
    const writer = ds.writable.getWriter();
    writer.write(result.data as unknown as BufferSource);
    writer.close();
    const decompressed = await new Response(ds.readable).text();
    expect(decompressed).toContain("<Ableton MajorVersion=\"5\"");
    expect(decompressed).toContain("<MasterTrack Id=");
    expect(decompressed).toContain("Peak Time Techno Groove");
  });
  it("handles polymeter loop lengths and non-4/4 time signatures gracefully", () => {
    const polyPattern: SequencerPattern = {
      genre_id: "polymeter_balkan",
      bpm: 140,
      timeSignature: "7/8",
      resolution: "1/8",
      scale: "dorian",
      totalSteps: 7,
      tracks: [{ track_id: "kick", name: "Balkan Kick", instrument: "kick", trackLength: 7, steps: [1, 0, 1, 0, 1, 0, 0] }],
    };
    const xml = buildAbletonLiveSetXml({ bpm: 140, pattern: polyPattern, genreName: "Balkan Beats" });
    expect(xml).toContain('<Numerator Value="7" />');
    expect(xml).toContain('<Denominator Value="8" />');
    expect(xml).toContain('<CurrentEnd Value="3.5" />');
    expect(xml).toContain('<LoopEnd Value="3.5" />');
  });
});
describe("Ableton exporter · the clip shape (stage 5's ALS item)", () => {
  it("writes exactly one MidiClip today, at time zero", () => {
    const pattern = {
      genre_id: "techno",
      bpm: 130,
      timeSignature: "4/4",
      resolution: "1/16",
      totalSteps: 16,
      tracks: [{ track_id: "kick", name: "Kick", steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], velocity: new Array(16).fill(100), pitch: [36] }],
    } as unknown as SequencerPattern;
    const xml = buildAbletonLiveSetXml({ bpm: 130, pattern, genreName: "Berlin Techno" } as never);
    expect(xml).toContain('<ClipSlot Id="0">');
    const session = xml.slice(xml.indexOf('<ClipSlot Id="0">'));
    expect(session.slice(0, session.indexOf("</ClipSlot>"))).toContain('<MidiClip Id="');
    expect(xml).toMatch(/<MidiClip Id="\d+" Time="0">/);
  });
  it("fills a scene per clip and leaves the rest empty", () => {
    const pattern = (trackId: string) =>
      ({
        genre_id: "techno",
        bpm: 130,
        timeSignature: "4/4",
        resolution: "1/16",
        totalSteps: 16,
        tracks: [{ track_id: trackId, name: trackId, steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], velocity: new Array(16).fill(100), pitch: [36] }],
      }) as unknown as SequencerPattern;
    const one = buildAbletonLiveSetXml({ bpm: 130, pattern: pattern("kick"), genreName: "x" } as never);
    const two = buildAbletonLiveSetXml({ bpm: 130, pattern: pattern("kick"), genreName: "x", clips: [{ pattern: pattern("kick"), name: "verse" }, { pattern: pattern("snare"), name: "chorus" }] } as never);
    const emptySlots = (xml: string) => (xml.match(/<ClipSlot><Value \/><\/ClipSlot>/g) ?? []).length;
    const drop = emptySlots(one) - emptySlots(two);
    expect(drop).toBeGreaterThan(0);
    expect(drop % 8).toBe(0);
  });
});
