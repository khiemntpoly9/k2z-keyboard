import { parseMidiFile, type ParsedMidi } from './midi/parser';
import { Player } from './core/player';
import { Renderer, TRACK_COLORS } from './render/renderer';
import { initMidiInput, ComputerKeyboard } from './input/midi-input';
import { createDemoSong } from './core/demo-song';

const $ = <T extends HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`Không tìm thấy phần tử ${sel}`);
  return el;
};

const canvas = $<HTMLCanvasElement>('#canvas');
const player = new Player();
const renderer = new Renderer(canvas);

const pressedByUser = new Set<number>();
const pressedBySong = new Set<number>();

player.onSongNote = (midi, on) => {
  if (on) pressedBySong.add(midi);
  else pressedBySong.delete(midi);
};

// ---------- User note input (MIDI device / computer keys / mouse) ----------

function userNoteOn(midi: number, velocity = 0.8): void {
  void player.synth.resume();
  pressedByUser.add(midi);
  player.synth.noteOn(midi, velocity, 'user');
  player.userNoteOn(midi);
}

function userNoteOff(midi: number): void {
  pressedByUser.delete(midi);
  player.synth.noteOff(midi, 'user');
}

const midiStatus = $('#midi-status');
void initMidiInput({
  onNoteOn: userNoteOn,
  onNoteOff: userNoteOff,
  onDevicesChanged: (names) => {
    if (names.length > 0) {
      midiStatus.textContent = `🎹 ${names.join(', ')}`;
      midiStatus.classList.add('connected');
      midiStatus.title = 'Đàn MIDI đã kết nối';
    } else {
      midiStatus.textContent = '🔌 Chưa có đàn MIDI';
      midiStatus.classList.remove('connected');
      midiStatus.title = 'Cắm đàn keyboard qua USB rồi tải lại trang nếu cần';
    }
  },
}).then((supported) => {
  if (!supported) {
    midiStatus.textContent = '⚠ Trình duyệt không hỗ trợ Web MIDI';
    midiStatus.title = 'Hãy dùng Chrome/Edge để kết nối đàn keyboard';
  }
});

new ComputerKeyboard(
  (midi) => userNoteOn(midi),
  (midi) => userNoteOff(midi),
);

// Click / touch on the on-screen keyboard.
let mouseNote: number | null = null;
canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const midi = renderer.keyAt(e.clientX - rect.left, e.clientY - rect.top);
  if (midi !== null) {
    mouseNote = midi;
    userNoteOn(midi);
    canvas.setPointerCapture(e.pointerId);
  }
});
canvas.addEventListener('pointerup', () => {
  if (mouseNote !== null) {
    userNoteOff(mouseNote);
    mouseNote = null;
  }
});

// ---------- File loading ----------

const fileInput = $<HTMLInputElement>('#file-input');
const songNameEl = $('#song-name');
let currentSong: ParsedMidi | null = null;

function setSong(song: ParsedMidi, label: string): void {
  currentSong = song;
  player.loadSong(song);
  songNameEl.textContent = label;
  buildTrackChips();
  updateUI();
}

async function loadFile(file: File): Promise<void> {
  try {
    const buffer = await file.arrayBuffer();
    const song = parseMidiFile(buffer, file.name);
    if (song.notes.length === 0) {
      alert('File MIDI này không chứa nốt nhạc nào.');
      return;
    }
    setSong(song, `${song.name} · ${song.notes.length} nốt`);
  } catch (err) {
    alert(`Không đọc được file MIDI: ${err instanceof Error ? err.message : err}`);
  }
}

$('#btn-open').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  if (f) void loadFile(f);
  fileInput.value = '';
});

$('#btn-demo').addEventListener('click', () => {
  const song = createDemoSong();
  setSong(song, song.name);
  void player.play();
});

// Drag & drop
const dropHint = $('#drop-hint');
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropHint.classList.remove('hidden');
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) dropHint.classList.add('hidden');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dropHint.classList.add('hidden');
  const f = e.dataTransfer?.files[0];
  if (f && /\.midi?$/i.test(f.name)) void loadFile(f);
});

// ---------- Transport controls ----------

const btnPlay = $('#btn-play');
const seek = $<HTMLInputElement>('#seek');
const timeCur = $('#time-cur');
const timeTotal = $('#time-total');
const speedSlider = $<HTMLInputElement>('#speed');
const speedVal = $('#speed-val');
const modeSelect = $<HTMLSelectElement>('#mode');
const practiceHud = $('#practice-hud');

btnPlay.addEventListener('click', () => {
  if (player.state.playing) player.pause();
  else void player.play();
});

$('#btn-restart').addEventListener('click', () => player.seek(0));

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !(e.target as HTMLElement)?.matches('input, select')) {
    e.preventDefault();
    if (player.state.playing) player.pause();
    else void player.play();
  }
});

let seeking = false;
seek.addEventListener('input', () => {
  seeking = true;
  const s = player.state;
  timeCur.textContent = fmtTime((Number(seek.value) / 1000) * s.duration);
});
seek.addEventListener('change', () => {
  const s = player.state;
  player.seek((Number(seek.value) / 1000) * s.duration);
  seeking = false;
});

speedSlider.addEventListener('input', () => {
  const pct = Number(speedSlider.value);
  player.setSpeed(pct / 100);
  speedVal.textContent = `${pct}%`;
});

$<HTMLInputElement>('#volume').addEventListener('input', (e) => {
  player.synth.setVolume(Number((e.target as HTMLInputElement).value) / 100);
});

modeSelect.addEventListener('change', () => {
  player.setMode(modeSelect.value as 'listen' | 'practice');
});

// ---------- Track chips ----------

const tracksEl = $('#tracks');

function buildTrackChips(): void {
  tracksEl.innerHTML = '';
  if (!currentSong) return;
  for (const t of currentSong.tracks) {
    const chip = document.createElement('button');
    chip.className = 'track-chip';
    chip.title = 'Bật/tắt track này';
    const dot = document.createElement('span');
    dot.className = 'track-dot';
    dot.style.background = TRACK_COLORS[t.index % TRACK_COLORS.length].main;
    chip.append(dot, document.createTextNode(`${t.name} (${t.noteCount})`));
    chip.addEventListener('click', () => {
      const on = !player.isTrackEnabled(t.index);
      player.setTrackEnabled(t.index, on);
      chip.classList.toggle('off', !on);
    });
    tracksEl.appendChild(chip);
  }
}

// ---------- Render + UI sync loop ----------

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function noteName(midi: number): string {
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function updateUI(): void {
  const s = player.state;
  btnPlay.textContent = s.playing ? '⏸' : '▶';
  if (!seeking) {
    seek.value = s.duration > 0 ? String((s.time / s.duration) * 1000) : '0';
    timeCur.textContent = fmtTime(s.time);
  }
  timeTotal.textContent = fmtTime(s.duration);

  if (s.mode === 'practice') {
    practiceHud.classList.remove('hidden');
    if (s.waitingFor.size > 0) {
      const keys = [...s.waitingFor].sort((a, b) => a - b).map(noteName).join(' + ');
      practiceHud.innerHTML = `Nhấn phím: <b>${keys}</b>`;
    } else {
      practiceHud.innerHTML = `🎓 Chế độ tập · Đã đánh đúng ${s.score.hit}/${s.score.total} nốt`;
    }
  } else {
    practiceHud.classList.add('hidden');
  }
}

player.onStateChange = updateUI;

function frame(): void {
  const s = player.state;
  renderer.render({
    notes: player.visibleNotes,
    time: s.time,
    duration: s.duration,
    lookahead: 3.2,
    pressedByUser,
    pressedBySong,
    waitingFor: s.waitingFor,
    practiceMode: s.mode === 'practice',
  });
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => renderer.resize());

// Start with the demo song loaded (paused) so the screen isn't empty.
const demo = createDemoSong();
setSong(demo, demo.name);
frame();
