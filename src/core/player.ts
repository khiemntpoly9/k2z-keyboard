import type { MidiNote, ParsedMidi } from '../midi/parser';
import { PianoSynth } from '../audio/synth';

export type PlayMode = 'listen' | 'practice';

export interface PlayerState {
  playing: boolean;
  time: number;
  duration: number;
  speed: number;
  mode: PlayMode;
  /** Pitches the practice mode is currently waiting for */
  waitingFor: Set<number>;
  score: { hit: number; total: number };
}

/**
 * Playback engine. Advances a song playhead, triggers synth audio for song
 * notes and, in practice mode, pauses at each chord until the user plays the
 * required keys on their (MIDI or on-screen) keyboard.
 */
export class Player {
  readonly synth = new PianoSynth();

  private song: ParsedMidi | null = null;
  private enabledTracks = new Set<number>();
  private notes: MidiNote[] = [];

  private playing = false;
  private timeSec = 0;
  private speed = 1;
  private mode: PlayMode = 'listen';
  private lastFrame = 0;
  private rafId = 0;

  private nextNoteIdx = 0;
  private activeSongNotes = new Map<MidiNote, number>(); // note -> end time
  private waitingFor = new Set<number>();
  private hitCount = 0;
  private totalWaited = 0;

  onStateChange: (() => void) | null = null;
  onSongNote: ((midi: number, on: boolean) => void) | null = null;

  get state(): PlayerState {
    return {
      playing: this.playing,
      time: this.timeSec,
      duration: this.song?.duration ?? 0,
      speed: this.speed,
      mode: this.mode,
      waitingFor: this.waitingFor,
      score: { hit: this.hitCount, total: this.totalWaited },
    };
  }

  get visibleNotes(): MidiNote[] {
    return this.notes;
  }

  loadSong(song: ParsedMidi): void {
    this.stopInternal();
    this.song = song;
    this.enabledTracks = new Set(song.tracks.map((t) => t.index));
    this.rebuildNotes();
    this.seek(0);
  }

  setTrackEnabled(trackIndex: number, enabled: boolean): void {
    if (enabled) this.enabledTracks.add(trackIndex);
    else this.enabledTracks.delete(trackIndex);
    this.rebuildNotes();
    this.seek(this.timeSec);
  }

  isTrackEnabled(trackIndex: number): boolean {
    return this.enabledTracks.has(trackIndex);
  }

  private rebuildNotes(): void {
    this.notes = this.song
      ? this.song.notes.filter((n) => this.enabledTracks.has(n.track))
      : [];
  }

  setMode(mode: PlayMode): void {
    this.mode = mode;
    this.waitingFor.clear();
    if (mode === 'practice') {
      this.hitCount = 0;
      this.totalWaited = 0;
    }
    this.emit();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.emit();
  }

  async play(): Promise<void> {
    if (!this.song || this.playing) return;
    await this.synth.resume();
    if (this.timeSec >= this.song.duration) this.seek(0);
    this.playing = true;
    this.lastFrame = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
    this.emit();
  }

  pause(): void {
    this.stopInternal();
    this.emit();
  }

  seek(time: number): void {
    const wasPlaying = this.playing;
    this.stopInternal();
    this.timeSec = Math.max(0, Math.min(time, this.song?.duration ?? 0));
    this.nextNoteIdx = this.notes.findIndex((n) => n.time + n.duration > this.timeSec);
    if (this.nextNoteIdx < 0) this.nextNoteIdx = this.notes.length;
    // Skip notes that already started before the seek point so we don't retrigger them.
    while (
      this.nextNoteIdx < this.notes.length &&
      this.notes[this.nextNoteIdx].time < this.timeSec
    ) {
      this.nextNoteIdx++;
    }
    this.waitingFor.clear();
    if (wasPlaying) void this.play();
    else this.emit();
  }

  /** Forward user key presses (MIDI device or on-screen keyboard). */
  userNoteOn(midi: number): void {
    if (this.mode === 'practice' && this.waitingFor.has(midi)) {
      this.waitingFor.delete(midi);
      this.hitCount++;
      this.emit();
    }
  }

  private stopInternal(): void {
    this.playing = false;
    cancelAnimationFrame(this.rafId);
    for (const note of this.activeSongNotes.keys()) {
      this.synth.noteOff(note.midi, `song${note.track}`);
      this.onSongNote?.(note.midi, false);
    }
    this.activeSongNotes.clear();
  }

  private tick = (now: number): void => {
    if (!this.playing || !this.song) return;
    const dt = (now - this.lastFrame) / 1000;
    this.lastFrame = now;

    // In practice mode the playhead freezes while keys are outstanding.
    const blocked = this.mode === 'practice' && this.waitingFor.size > 0;
    if (!blocked) {
      this.timeSec += dt * this.speed;
      this.processNotes();
    }
    this.releaseFinishedNotes();

    if (this.timeSec >= this.song.duration + 0.5) {
      this.stopInternal();
      this.timeSec = this.song.duration;
    } else {
      this.rafId = requestAnimationFrame(this.tick);
    }
    this.emit();
  };

  private processNotes(): void {
    while (this.nextNoteIdx < this.notes.length) {
      const note = this.notes[this.nextNoteIdx];
      if (note.time > this.timeSec) break;

      if (this.mode === 'practice') {
        // Rewind playhead exactly to the chord start and wait for the user.
        this.waitingFor.add(note.midi);
        this.totalWaited++;
        this.timeSec = note.time;
        this.nextNoteIdx++;
        // Also collect simultaneous notes of the same chord.
        while (
          this.nextNoteIdx < this.notes.length &&
          Math.abs(this.notes[this.nextNoteIdx].time - note.time) < 0.03
        ) {
          this.waitingFor.add(this.notes[this.nextNoteIdx].midi);
          this.totalWaited++;
          this.nextNoteIdx++;
        }
        break;
      }

      this.synth.noteOn(note.midi, note.velocity, `song${note.track}`);
      this.onSongNote?.(note.midi, true);
      this.activeSongNotes.set(note, note.time + note.duration);
      this.nextNoteIdx++;
    }
  }

  private releaseFinishedNotes(): void {
    for (const [note, end] of this.activeSongNotes) {
      if (end <= this.timeSec) {
        this.synth.noteOff(note.midi, `song${note.track}`);
        this.onSongNote?.(note.midi, false);
        this.activeSongNotes.delete(note);
      }
    }
  }

  private emit(): void {
    this.onStateChange?.();
  }
}
