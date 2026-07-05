import type { MidiNote, ParsedMidi } from '../midi/parser';

/**
 * Built-in demo: opening of Beethoven's "Für Elise",
 * so the app is usable before the user loads a .mid file.
 */
export function createDemoSong(): ParsedMidi {
  const notes: MidiNote[] = [];
  const q = 0.4; // eighth-note length in seconds

  const melody: Array<[number, number]> = [
    // [pitch, eighth-note steps]
    [76, 1], [75, 1], [76, 1], [75, 1], [76, 1], [71, 1], [74, 1], [72, 1], [69, 2],
    [60, 1], [64, 1], [69, 1], [71, 2],
    [64, 1], [68, 1], [71, 1], [72, 2],
    [64, 1], [76, 1], [75, 1], [76, 1], [75, 1], [76, 1], [71, 1], [74, 1], [72, 1], [69, 2],
    [60, 1], [64, 1], [69, 1], [71, 2],
    [64, 1], [72, 1], [71, 1], [69, 3],
  ];

  let t = 0.5;
  for (const [pitch, steps] of melody) {
    notes.push({
      midi: pitch,
      time: t,
      duration: q * steps * 0.92,
      velocity: 0.75,
      track: 0,
      channel: 0,
    });
    t += q * steps;
  }

  // Simple left-hand bass on the phrase anchors.
  const bass: Array<[number, number, number]> = [
    // [pitch, start step, length steps]
    [45, 9, 3], [40, 12, 3], [45, 14, 3],
    [45, 18, 3], [44, 21, 3], [45, 23, 3],
    [45, 33, 3], [40, 36, 3], [45, 38, 3],
  ];
  for (const [pitch, start, len] of bass) {
    notes.push({
      midi: pitch,
      time: 0.5 + start * q,
      duration: q * len * 0.9,
      velocity: 0.55,
      track: 1,
      channel: 1,
    });
  }

  notes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  const duration = notes.reduce((m, n) => Math.max(m, n.time + n.duration), 0) + 1;

  return {
    name: 'Für Elise (demo)',
    duration,
    notes,
    tracks: [
      { index: 0, name: 'Tay phải', noteCount: melody.length, minPitch: 60, maxPitch: 76 },
      { index: 1, name: 'Tay trái', noteCount: bass.length, minPitch: 40, maxPitch: 45 },
    ],
  };
}
