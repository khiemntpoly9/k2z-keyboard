import type { MidiNote } from '../midi/parser';

const FIRST_KEY = 21; // A0
const LAST_KEY = 108; // C8
const BLACK_IN_OCTAVE = new Set([1, 3, 6, 8, 10]);

export const TRACK_COLORS = [
  { main: '#22d3ee', dark: '#0e7490' }, // cyan
  { main: '#4ade80', dark: '#15803d' }, // green
  { main: '#facc15', dark: '#a16207' }, // yellow
  { main: '#f472b6', dark: '#be185d' }, // pink
  { main: '#a78bfa', dark: '#6d28d9' }, // violet
  { main: '#fb923c', dark: '#c2410c' }, // orange
];

export function isBlackKey(midi: number): boolean {
  return BLACK_IN_OCTAVE.has(midi % 12);
}

interface KeyGeom {
  x: number;
  w: number;
  black: boolean;
}

export interface RenderState {
  notes: MidiNote[];
  time: number;
  duration: number;
  /** Seconds of song visible above the keyboard */
  lookahead: number;
  pressedByUser: Set<number>;
  pressedBySong: Set<number>;
  waitingFor: Set<number>;
  practiceMode: boolean;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private keys: KeyGeom[] = [];
  private width = 0;
  private height = 0;
  private keyboardH = 0;
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D không khả dụng');
    this.ctx = ctx;
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
    this.keyboardH = Math.max(70, Math.min(130, this.height * 0.18));
    this.computeKeys();
  }

  /** Map an x pixel coordinate on the keyboard to a MIDI pitch (or null). */
  keyAt(x: number, y: number): number | null {
    if (y < this.height - this.keyboardH) return null;
    const blackTop = this.height - this.keyboardH;
    const blackBottom = blackTop + this.keyboardH * 0.62;
    // Black keys take priority within their vertical span.
    if (y <= blackBottom) {
      for (let m = FIRST_KEY; m <= LAST_KEY; m++) {
        const k = this.keys[m - FIRST_KEY];
        if (k.black && x >= k.x && x <= k.x + k.w) return m;
      }
    }
    for (let m = FIRST_KEY; m <= LAST_KEY; m++) {
      const k = this.keys[m - FIRST_KEY];
      if (!k.black && x >= k.x && x <= k.x + k.w) return m;
    }
    return null;
  }

  private computeKeys(): void {
    this.keys = [];
    let whiteCount = 0;
    for (let m = FIRST_KEY; m <= LAST_KEY; m++) if (!isBlackKey(m)) whiteCount++;
    const whiteW = this.width / whiteCount;
    const blackW = whiteW * 0.62;

    let wx = 0;
    for (let m = FIRST_KEY; m <= LAST_KEY; m++) {
      if (isBlackKey(m)) {
        this.keys.push({ x: wx - blackW / 2, w: blackW, black: true });
      } else {
        this.keys.push({ x: wx, w: whiteW, black: false });
        wx += whiteW;
      }
    }
  }

  render(s: RenderState): void {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const fallH = this.height - this.keyboardH;
    const pxPerSec = fallH / s.lookahead;

    // Background
    const bg = ctx.createLinearGradient(0, 0, 0, fallH);
    bg.addColorStop(0, '#0b1020');
    bg.addColorStop(1, '#141b33');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.width, fallH);

    this.drawLaneGuides(fallH);
    this.drawNotes(s, fallH, pxPerSec);
    this.drawHitLine(fallH);
    this.drawKeyboard(s, fallH);
  }

  private drawLaneGuides(fallH: number): void {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let m = FIRST_KEY; m <= LAST_KEY; m++) {
      // Shade octave C lanes lightly for orientation.
      if (m % 12 === 0) {
        const k = this.keys[m - FIRST_KEY];
        ctx.fillRect(k.x, 0, 1, fallH);
      }
    }
  }

  private drawNotes(s: RenderState, fallH: number, pxPerSec: number): void {
    const { ctx } = this;
    const topTime = s.time + s.lookahead;

    for (const n of s.notes) {
      const noteEnd = n.time + n.duration;
      if (noteEnd < s.time - 0.2 || n.time > topTime) continue;

      const k = this.keys[n.midi - FIRST_KEY];
      if (!k) continue;

      const yBottom = fallH - (n.time - s.time) * pxPerSec;
      const h = Math.max(6, n.duration * pxPerSec);
      const yTop = yBottom - h;
      if (yBottom < 0 || yTop > fallH) continue;

      const color = TRACK_COLORS[n.track % TRACK_COLORS.length];
      const pad = k.black ? 1 : 2;
      const x = k.x + pad;
      const w = k.w - pad * 2;

      const active = n.time <= s.time && noteEnd > s.time;
      ctx.fillStyle = active ? '#ffffff' : k.black ? color.dark : color.main;
      ctx.globalAlpha = active ? 1 : 0.92;
      roundRect(ctx, x, Math.max(-h, yTop), w, Math.min(h, yBottom - Math.max(-h, yTop)), 4);
      ctx.fill();

      if (active) {
        ctx.shadowColor = color.main;
        ctx.shadowBlur = 16;
        roundRect(ctx, x, yTop, w, h, 4);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = 1;

      // Border for readability
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      roundRect(ctx, x, yTop, w, h, 4);
      ctx.stroke();
    }
  }

  private drawHitLine(fallH: number): void {
    const { ctx } = this;
    const grad = ctx.createLinearGradient(0, fallH - 24, 0, fallH);
    grad.addColorStop(0, 'rgba(56,189,248,0)');
    grad.addColorStop(1, 'rgba(56,189,248,0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, fallH - 24, this.width, 24);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, fallH - 2, this.width, 2);
  }

  private drawKeyboard(s: RenderState, fallH: number): void {
    const { ctx } = this;
    const kbTop = fallH;
    const h = this.keyboardH;

    ctx.fillStyle = '#111';
    ctx.fillRect(0, kbTop, this.width, h);

    // White keys first, then black keys on top.
    for (const black of [false, true]) {
      for (let m = FIRST_KEY; m <= LAST_KEY; m++) {
        const k = this.keys[m - FIRST_KEY];
        if (k.black !== black) continue;
        const keyH = black ? h * 0.62 : h;

        let fill: string;
        if (s.waitingFor.has(m)) {
          fill = '#f87171'; // practice: key the user must press now
        } else if (s.pressedByUser.has(m)) {
          fill = '#38bdf8';
        } else if (s.pressedBySong.has(m)) {
          const trackNote = findSounding(s, m);
          const c = TRACK_COLORS[(trackNote?.track ?? 0) % TRACK_COLORS.length];
          fill = black ? c.dark : c.main;
        } else {
          fill = black ? '#1a1a1a' : '#fafafa';
        }

        ctx.fillStyle = fill;
        if (black) {
          roundRect(ctx, k.x, kbTop, k.w, keyH, 3);
          ctx.fill();
        } else {
          ctx.fillRect(k.x, kbTop, k.w, keyH);
          ctx.strokeStyle = '#00000033';
          ctx.lineWidth = 1;
          ctx.strokeRect(k.x, kbTop, k.w, keyH);
        }

        // Label the C keys.
        if (!black && m % 12 === 0 && k.w > 12) {
          ctx.fillStyle = s.pressedByUser.has(m) || s.waitingFor.has(m) ? '#fff' : '#999';
          ctx.font = `${Math.min(11, k.w * 0.55)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(`C${m / 12 - 1}`, k.x + k.w / 2, kbTop + h - 6);
        }
      }
    }
  }
}

function findSounding(s: RenderState, midi: number): MidiNote | undefined {
  return s.notes.find((n) => n.midi === midi && n.time <= s.time && n.time + n.duration > s.time);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}
