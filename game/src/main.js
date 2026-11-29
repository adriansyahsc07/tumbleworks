// Tumbleworks — main.js
// Boot and game loop: fixed 1/60 s steps, toolbar and HUD wiring, demo
// plans from the URL hash (#demo1..#demo4) for the screenshots, and the
// star-line chime. The simulation itself lives in world.js / engine.js.

import { createWorld, step, clearPieces, flipGravity } from './world.js';
import { buildScene, DEMOS } from './scenes.js';
import { drawWorld, drawBinLabel } from './render.js';
import { attachInput, TOOLS, TOOL_LABELS } from './input.js';
import { ensureAudio, playChime, playClick, playPop, setMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const state = createWorld();
let sceneName = 'tower';
let starChimed = false;
let muted = false;

// --- Demo mode: ?demo=N or #demoN runs a scripted scene and flags the shot.
const hash = (window.location.hash || '').replace('#', '');
const demoId = /^demo[1-4]$/.test(hash) ? hash : null;
const demo = demoId ? DEMOS[demoId] : null;
window.__tumbleShot = { ready: false, demo: demoId };
if (demo) {
  buildScene(state, demo.scene);
  sceneName = demo.scene;
} else {
  buildScene(state, 'tower');
}

// --- Toolbar ---------------------------------------------------------------
const toolbar = document.getElementById('toolbar');
const toolButtons = {};
for (const tool of TOOLS) {
  const btn = document.createElement('button');
  btn.className = 'tool-btn';
  btn.textContent = `${TOOLS.indexOf(tool) + 1} · ${TOOL_LABELS[tool]}`;
  btn.dataset.tool = tool;
  btn.addEventListener('click', () => {
    ensureAudio();
    setTool(tool);
    playClick();
  });
  toolbar.appendChild(btn);
  toolButtons[tool] = btn;
}
const sep1 = document.createElement('span');
sep1.className = 'sep';
toolbar.appendChild(sep1);

const materialButtons = {};
for (const mat of ['wood', 'stone', 'rubber']) {
  const btn = document.createElement('button');
  btn.className = 'mat-btn';
  btn.dataset.mat = mat;
  btn.textContent = mat[0].toUpperCase() + mat.slice(1);
  btn.addEventListener('click', () => {
    ensureAudio();
    setMaterial(mat);
    playClick();
  });
  toolbar.appendChild(btn);
  materialButtons[mat] = btn;
}
const sep2 = document.createElement('span');
sep2.className = 'sep';
toolbar.appendChild(sep2);

const sceneButtons = {};
for (const [key, name] of [['7', 'tower'], ['8', 'pyramid'], ['9', 'bridge'], ['0', 'dominoes']]) {
  const btn = document.createElement('button');
  btn.className = 'scene-btn';
  btn.textContent = `${key} · ${name[0].toUpperCase() + name.slice(1)}`;
  btn.addEventListener('click', () => {
    ensureAudio();
    loadScene(name);
    playClick();
  });
  toolbar.appendChild(btn);
  sceneButtons[name] = btn;
}
const sep3 = document.createElement('span');
sep3.className = 'sep';
toolbar.appendChild(sep3);

function actionButton(label, title, onClick) {
  const btn = document.createElement('button');
  btn.className = 'action-btn';
  btn.textContent = label;
  btn.title = title;
  btn.addEventListener('click', () => {
    ensureAudio();
    onClick();
    playClick();
  });
  toolbar.appendChild(btn);
  return btn;
}
const flipBtn = actionButton('G · Flip gravity', 'Flip gravity (G): pieces fall up and pile on the ceiling beam', () => {
  flipGravity(state);
  updateFlipLabel();
});
const pauseBtn = actionButton('Space · Pause', 'Pause / resume (Space)', () => {
  state.paused = !state.paused;
  updatePauseLabel();
});
actionButton('C · Clear', 'Clear all pieces (C)', () => {
  clearPieces(state);
  starChimed = false;
});
const muteBtn = actionButton('♪ Sound on', 'Mute / unmute', () => {
  muted = !muted;
  setMuted(muted);
  muteBtn.textContent = muted ? '♪ Muted' : '♪ Sound on';
});

// --- HUD -------------------------------------------------------------------
const hudHeight = document.getElementById('hud-height');
const hudBest = document.getElementById('hud-best');
const hudPieces = document.getElementById('hud-pieces');
const hudBin = document.getElementById('hud-bin');
const hudScene = document.getElementById('hud-scene');

function updateFlipLabel() {
  flipBtn.textContent = state.flipped ? 'G · Gravity: up ↑' : 'G · Flip gravity';
  document.body.classList.toggle('night', state.flipped);
}
function updatePauseLabel() {
  pauseBtn.textContent = state.paused ? 'Space · Resume' : 'Space · Pause';
}
function refreshHud() {
  hudHeight.textContent = `${state.height.toFixed(1)} m`;
  hudBest.textContent = `${state.best.toFixed(1)} m`;
  hudPieces.textContent = String(state.pieces);
  hudBin.textContent = String(state.binCount);
  hudScene.textContent = sceneName;
  const crossed = state.height >= 5;
  hudHeight.classList.toggle('star', crossed);
  if (crossed && !starChimed) {
    starChimed = true;
    playChime();
  }
  if (state.height < 5) starChimed = false;
  statusEl.textContent = `Height ${state.height.toFixed(1)} metres, best ${state.best.toFixed(1)}, ${state.pieces} pieces, ${state.binCount} in the bin.`;
}

function loadScene(name) {
  buildScene(state, name);
  sceneName = name;
  starChimed = false;
  refreshHud();
}

// --- Input -----------------------------------------------------------------
const { setTool, setMaterial } = attachInput(canvas, state, {
  onTool: (tool) => {
    for (const [name, btn] of Object.entries(toolButtons)) {
      btn.classList.toggle('active', name === tool);
    }
  },
  onMaterial: (mat) => {
    for (const [name, btn] of Object.entries(materialButtons)) {
      btn.classList.toggle('active', name === mat);
    }
  },
  onScene: (name) => loadScene(name),
  onFlip: () => updateFlipLabel(),
  onPause: () => updatePauseLabel(),
  onClear: () => { clearPieces(state); starChimed = false; },
  onSpawn: () => playPop(),
  onSpawnFail: () => { statusEl.textContent = 'Too many pieces — clear some first.'; },
  onGrab: () => ensureAudio(),
  onErase: () => playClick(),
  onRope: () => playClick(),
});
setTool('grab');
setMaterial('wood');
updateFlipLabel();
updatePauseLabel();
for (const [name, btn] of Object.entries(sceneButtons)) {
  btn.classList.toggle('active', name === sceneName);
}

// --- Loop ------------------------------------------------------------------
const STEP = 1 / 60;
let last = performance.now();
let acc = 0;
let demoFired = new Set();

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.25) dt = 0.25; // tab was hidden; do not spiral
  acc += dt;
  let n = 0;
  while (acc >= STEP && n < 5) {
    if (demo) {
      for (const ev of demo.events) {
        if (!demoFired.has(ev) && state.time >= ev.at) {
          demoFired.add(ev);
          ev.run(state);
        }
      }
    }
    step(state, STEP);
    acc -= STEP;
    n++;
    if (demo && state.time >= demo.captureAt) {
      window.__tumbleShot.ready = true;
    }
  }
  if (n === 5) acc = 0;
  drawWorld(ctx, state);
  drawBinLabel(ctx);
  refreshHud();
}
requestAnimationFrame(frame);

// First user gesture unlocks audio.
window.addEventListener('pointerdown', ensureAudio, { once: true });
