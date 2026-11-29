// Tumbleworks — audio.js
// Tiny synthesised sounds, no audio files: a filtered noise thock for
// impacts, a pop for spawning, a chime when the star line is first crossed.
// The AudioContext is created on the first user gesture, so the game stays
// silent (and error-free) in headless screenshot runs.

let ctx = null;
let muted = false;

export function ensureAudio() {
  if (ctx) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  } catch { ctx = null; }
}

export function setMuted(value) {
  muted = value;
}

function thock(strength) {
  if (!ctx || muted || ctx.state !== 'running') return;
  const dur = 0.09;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 300 + Math.min(1, strength) * 900;
  const gain = ctx.createGain();
  gain.gain.value = Math.min(0.25, 0.05 + strength * 0.12);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start();
}

function blip(freq, dur, type, vol) {
  if (!ctx || muted || ctx.state !== 'running') return;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + dur);
}

export function playThock(strength) {
  thock(strength);
}

export function playPop() {
  blip(520, 0.08, 'sine', 0.12);
}

export function playChime() {
  blip(660, 0.18, 'sine', 0.14);
  setTimeout(() => blip(880, 0.22, 'sine', 0.12), 90);
}

export function playClick() {
  blip(340, 0.05, 'square', 0.05);
}
