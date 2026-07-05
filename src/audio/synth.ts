/**
 * Lightweight polyphonic piano-ish synthesizer built on Web Audio.
 * Each note mixes a few detuned harmonics through an exponential decay envelope.
 */

interface Voice {
  oscillators: OscillatorNode[];
  gain: GainNode;
  releaseAt: number | null;
}

export class PianoSynth {
  private ctx: AudioContext;
  private master: GainNode;
  private voices = new Map<string, Voice>();

  constructor() {
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.35;

    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.ratio.value = 6;
    this.master.connect(compressor);
    compressor.connect(this.ctx.destination);
  }

  get currentTime(): number {
    return this.ctx.currentTime;
  }

  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  setVolume(v: number): void {
    this.master.gain.setTargetAtTime(0.35 * v, this.ctx.currentTime, 0.02);
  }

  noteOn(midi: number, velocity = 0.8, id = 'kb'): void {
    const key = `${id}:${midi}`;
    this.stopVoice(key, this.ctx.currentTime, 0.03);

    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const now = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    gain.connect(this.master);

    const peak = 0.15 + 0.5 * velocity;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.008);
    // Piano-like decay: fast initial drop then long tail.
    gain.gain.setTargetAtTime(peak * 0.25, now + 0.008, 0.35);

    const partials: Array<{ ratio: number; level: number; type: OscillatorType }> = [
      { ratio: 1, level: 1, type: 'triangle' },
      { ratio: 2, level: 0.28, type: 'sine' },
      { ratio: 3, level: 0.12, type: 'sine' },
      { ratio: 4.01, level: 0.05, type: 'sine' },
    ];

    const oscillators: OscillatorNode[] = [];
    for (const p of partials) {
      const osc = this.ctx.createOscillator();
      osc.type = p.type;
      osc.frequency.value = freq * p.ratio;
      const partGain = this.ctx.createGain();
      partGain.gain.value = p.level;
      osc.connect(partGain);
      partGain.connect(gain);
      osc.start(now);
      oscillators.push(osc);
    }

    this.voices.set(key, { oscillators, gain, releaseAt: null });
  }

  noteOff(midi: number, id = 'kb'): void {
    this.stopVoice(`${id}:${midi}`, this.ctx.currentTime, 0.25);
  }

  allNotesOff(): void {
    const now = this.ctx.currentTime;
    for (const key of [...this.voices.keys()]) this.stopVoice(key, now, 0.08);
  }

  private stopVoice(key: string, when: number, release: number): void {
    const voice = this.voices.get(key);
    if (!voice || voice.releaseAt !== null) return;
    voice.releaseAt = when;
    voice.gain.gain.cancelScheduledValues(when);
    voice.gain.gain.setTargetAtTime(0, when, release / 4);
    const stopTime = when + release + 0.1;
    for (const osc of voice.oscillators) osc.stop(stopTime);
    this.voices.delete(key);
    setTimeout(() => voice.gain.disconnect(), (stopTime - this.ctx.currentTime) * 1000 + 100);
  }
}
