/**
 * Web MIDI API integration: listens to all connected MIDI keyboards and
 * reports device connection changes.
 */

export interface MidiInputCallbacks {
  onNoteOn: (midi: number, velocity: number) => void;
  onNoteOff: (midi: number) => void;
  onDevicesChanged: (deviceNames: string[]) => void;
}

export async function initMidiInput(cb: MidiInputCallbacks): Promise<boolean> {
  if (!navigator.requestMIDIAccess) return false;

  let access: MIDIAccess;
  try {
    access = await navigator.requestMIDIAccess({ sysex: false });
  } catch {
    return false;
  }

  const attach = (input: MIDIInput): void => {
    input.onmidimessage = (e: MIDIMessageEvent) => {
      const data = e.data;
      if (!data || data.length < 2) return;
      const kind = data[0] & 0xf0;
      const note = data[1];
      const vel = data.length > 2 ? data[2] : 0;
      if (kind === 0x90 && vel > 0) cb.onNoteOn(note, vel / 127);
      else if (kind === 0x80 || (kind === 0x90 && vel === 0)) cb.onNoteOff(note);
    };
  };

  const refresh = (): void => {
    const names: string[] = [];
    for (const input of access.inputs.values()) {
      attach(input);
      names.push(input.name || 'Thiết bị MIDI');
    }
    cb.onDevicesChanged(names);
  };

  access.onstatechange = refresh;
  refresh();
  return true;
}

/**
 * Computer keyboard fallback mapped like a DAW:
 * row A S D F G H J K L = white keys from C4, W E T Y U O P = black keys.
 * Z / X shift the octave down / up.
 */
export class ComputerKeyboard {
  private octave = 4;
  private held = new Map<string, number>();

  constructor(
    private onNoteOn: (midi: number) => void,
    private onNoteOff: (midi: number) => void,
  ) {
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
  }

  private keyToOffset(code: string): number | null {
    const map: Record<string, number> = {
      KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6,
      KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13,
      KeyL: 14, KeyP: 15, Semicolon: 16,
    };
    return code in map ? map[code] : null;
  }

  private down = (e: KeyboardEvent): void => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) return;

    if (e.code === 'KeyZ') {
      this.octave = Math.max(1, this.octave - 1);
      return;
    }
    if (e.code === 'KeyX') {
      this.octave = Math.min(7, this.octave + 1);
      return;
    }
    const off = this.keyToOffset(e.code);
    if (off === null || this.held.has(e.code)) return;
    const midi = (this.octave + 1) * 12 + off;
    this.held.set(e.code, midi);
    this.onNoteOn(midi);
  };

  private up = (e: KeyboardEvent): void => {
    const midi = this.held.get(e.code);
    if (midi === undefined) return;
    this.held.delete(e.code);
    this.onNoteOff(midi);
  };
}
