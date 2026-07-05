/**
 * Standard MIDI File (.mid) parser.
 * Supports format 0 and 1, running status, tempo maps and SMPTE division.
 */

export interface MidiNote {
  /** MIDI pitch 0-127 (60 = middle C) */
  midi: number;
  /** Start time in seconds */
  time: number;
  /** Duration in seconds */
  duration: number;
  /** Velocity 0-1 */
  velocity: number;
  /** Index of the track this note belongs to */
  track: number;
  channel: number;
}

export interface MidiTrackInfo {
  index: number;
  name: string;
  noteCount: number;
  minPitch: number;
  maxPitch: number;
}

export interface ParsedMidi {
  notes: MidiNote[];
  tracks: MidiTrackInfo[];
  /** Total duration in seconds */
  duration: number;
  name: string;
}

interface TempoEvent {
  tick: number;
  microsecondsPerQuarter: number;
}

class ByteReader {
  private pos = 0;
  constructor(private data: DataView) {}

  get offset(): number {
    return this.pos;
  }

  get eof(): boolean {
    return this.pos >= this.data.byteLength;
  }

  u8(): number {
    return this.data.getUint8(this.pos++);
  }

  peek(): number {
    return this.data.getUint8(this.pos);
  }

  u16(): number {
    const v = this.data.getUint16(this.pos);
    this.pos += 2;
    return v;
  }

  u32(): number {
    const v = this.data.getUint32(this.pos);
    this.pos += 4;
    return v;
  }

  skip(n: number): void {
    this.pos += n;
  }

  ascii(n: number): string {
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }

  bytes(n: number): Uint8Array {
    const out = new Uint8Array(this.data.buffer, this.data.byteOffset + this.pos, n);
    this.pos += n;
    return out;
  }

  /** Variable-length quantity */
  varLen(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.u8();
      value = (value << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return value;
  }
}

interface RawNoteEvent {
  tick: number;
  midi: number;
  velocity: number;
  on: boolean;
  track: number;
  channel: number;
}

export function parseMidiFile(buffer: ArrayBuffer, fileName = ''): ParsedMidi {
  const r = new ByteReader(new DataView(buffer));

  if (r.ascii(4) !== 'MThd') throw new Error('Không phải file MIDI hợp lệ (thiếu header MThd)');
  const headerLen = r.u32();
  const format = r.u16();
  const numTracks = r.u16();
  const division = r.u16();
  r.skip(headerLen - 6);
  if (format > 2) throw new Error(`Định dạng MIDI không hỗ trợ: ${format}`);

  const rawEvents: RawNoteEvent[] = [];
  const tempoEvents: TempoEvent[] = [];
  const trackNames: string[] = [];
  let songName = '';

  for (let t = 0; t < numTracks && !r.eof; t++) {
    const chunkType = r.ascii(4);
    const chunkLen = r.u32();
    if (chunkType !== 'MTrk') {
      r.skip(chunkLen);
      t--;
      continue;
    }
    const trackEnd = r.offset + chunkLen;
    let tick = 0;
    let runningStatus = 0;
    trackNames[t] = '';

    while (r.offset < trackEnd) {
      tick += r.varLen();
      let status = r.peek();
      if (status & 0x80) {
        r.skip(1);
        if (status < 0xf0) runningStatus = status;
      } else {
        status = runningStatus;
        if (!(status & 0x80)) throw new Error('File MIDI hỏng: running status không hợp lệ');
      }

      if (status === 0xff) {
        const type = r.u8();
        const len = r.varLen();
        if (type === 0x51 && len === 3) {
          const b = r.bytes(3);
          tempoEvents.push({ tick, microsecondsPerQuarter: (b[0] << 16) | (b[1] << 8) | b[2] });
        } else if (type === 0x03) {
          const name = new TextDecoder('utf-8', { fatal: false }).decode(r.bytes(len)).trim();
          if (!trackNames[t]) trackNames[t] = name;
          if (t === 0 && !songName) songName = name;
        } else {
          r.skip(len);
        }
      } else if (status === 0xf0 || status === 0xf7) {
        r.skip(r.varLen());
      } else {
        const kind = status & 0xf0;
        const channel = status & 0x0f;
        switch (kind) {
          case 0x80: {
            const midi = r.u8();
            r.skip(1);
            rawEvents.push({ tick, midi, velocity: 0, on: false, track: t, channel });
            break;
          }
          case 0x90: {
            const midi = r.u8();
            const vel = r.u8();
            rawEvents.push({ tick, midi, velocity: vel, on: vel > 0, track: t, channel });
            break;
          }
          case 0xa0:
          case 0xb0:
          case 0xe0:
            r.skip(2);
            break;
          case 0xc0:
          case 0xd0:
            r.skip(1);
            break;
          default:
            throw new Error(`Sự kiện MIDI không xác định: 0x${status.toString(16)}`);
        }
      }
    }
  }

  const tickToSeconds = buildTickConverter(division, tempoEvents);

  // Pair note-on/note-off events into notes.
  rawEvents.sort((a, b) => a.tick - b.tick || Number(a.on) - Number(b.on));
  const active = new Map<string, RawNoteEvent>();
  const notes: MidiNote[] = [];
  for (const ev of rawEvents) {
    const key = `${ev.track}:${ev.channel}:${ev.midi}`;
    if (ev.on) {
      const prev = active.get(key);
      if (prev) endNote(prev, ev.tick);
      active.set(key, ev);
    } else {
      const start = active.get(key);
      if (start) {
        endNote(start, ev.tick);
        active.delete(key);
      }
    }
  }
  // Close any notes left hanging at end of file.
  const lastTick = rawEvents.length ? rawEvents[rawEvents.length - 1].tick : 0;
  for (const start of active.values()) endNote(start, lastTick);

  function endNote(start: RawNoteEvent, endTick: number): void {
    const time = tickToSeconds(start.tick);
    const duration = Math.max(0.05, tickToSeconds(endTick) - time);
    notes.push({
      midi: start.midi,
      time,
      duration,
      velocity: start.velocity / 127,
      track: start.track,
      channel: start.channel,
    });
  }

  notes.sort((a, b) => a.time - b.time || a.midi - b.midi);

  const trackStats = new Map<number, MidiTrackInfo>();
  for (const n of notes) {
    let info = trackStats.get(n.track);
    if (!info) {
      info = {
        index: n.track,
        name: trackNames[n.track] || `Track ${n.track + 1}`,
        noteCount: 0,
        minPitch: 127,
        maxPitch: 0,
      };
      trackStats.set(n.track, info);
    }
    info.noteCount++;
    info.minPitch = Math.min(info.minPitch, n.midi);
    info.maxPitch = Math.max(info.maxPitch, n.midi);
  }

  const duration = notes.reduce((m, n) => Math.max(m, n.time + n.duration), 0);
  const name = songName || fileName.replace(/\.midi?$/i, '') || 'Bản nhạc MIDI';

  return { notes, tracks: [...trackStats.values()].sort((a, b) => a.index - b.index), duration, name };
}

function buildTickConverter(
  division: number,
  tempoEvents: TempoEvent[],
): (tick: number) => number {
  if (division & 0x8000) {
    // SMPTE: bits 8-14 are negative fps, bits 0-7 ticks per frame.
    const fps = 256 - ((division >> 8) & 0xff);
    const ticksPerFrame = division & 0xff;
    const ticksPerSecond = fps * ticksPerFrame;
    return (tick) => tick / ticksPerSecond;
  }

  const tpq = division || 480;
  const tempos = [...tempoEvents].sort((a, b) => a.tick - b.tick);
  if (tempos.length === 0 || tempos[0].tick > 0) {
    tempos.unshift({ tick: 0, microsecondsPerQuarter: 500_000 }); // default 120 BPM
  }

  // Precompute cumulative seconds at each tempo change.
  const cumSeconds: number[] = [0];
  for (let i = 1; i < tempos.length; i++) {
    const dtTicks = tempos[i].tick - tempos[i - 1].tick;
    cumSeconds[i] =
      cumSeconds[i - 1] + (dtTicks * tempos[i - 1].microsecondsPerQuarter) / 1_000_000 / tpq;
  }

  return (tick) => {
    let i = tempos.length - 1;
    while (i > 0 && tempos[i].tick > tick) i--;
    return cumSeconds[i] + ((tick - tempos[i].tick) * tempos[i].microsecondsPerQuarter) / 1_000_000 / tpq;
  };
}
