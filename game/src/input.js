// Tumbleworks — input.js
// Mouse, touch and keyboard: the six tools (Grab, Box, Ball, Plank, Rope,
// Erase), material cycling, plank rotation, gravity flip, pause and clear.
// Pointer events cover mouse and touch; coordinates are mapped from the
// scaled canvas back into the 1280x720 world.

import { bodyAt, removeBody, ropeClick, spawnBall, spawnBox, spawnPlank, flipGravity, GROUND_Y, WORLD_H, WORLD_W } from './world.js';
import { toLocal } from './engine.js';
import { MATERIAL_NAMES } from './materials.js';

export const TOOLS = ['grab', 'box', 'ball', 'plank', 'rope', 'erase'];
export const TOOL_LABELS = { grab: 'Grab', box: 'Box', ball: 'Ball', plank: 'Plank', rope: 'Rope', erase: 'Erase' };

export function attachInput(canvas, state, hooks) {
  state.tool = 'grab';
  state.material = 'wood';
  state.plankAngle = 0;
  state.mouse = { x: 0, y: 0 };

  function toWorld(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * WORLD_W,
      y: ((event.clientY - rect.top) / rect.height) * WORLD_H,
    };
  }

  function setTool(tool) {
    state.tool = tool;
    state.grab = null;
    state.pendingRope = null;
    hooks.onTool?.(tool);
  }

  function setMaterial(material) {
    state.material = material;
    hooks.onMaterial?.(material);
  }

  canvas.addEventListener('pointerdown', (event) => {
    const p = toWorld(event);
    state.mouse = p;
    canvas.setPointerCapture(event.pointerId);
    if (state.tool === 'grab') {
      const body = bodyAt(state, p.x, p.y);
      if (body) {
        const l = toLocal(body, p.x, p.y);
        state.grab = { body, lx: l.x, ly: l.y, tx: p.x, ty: p.y };
        hooks.onGrab?.(body);
      }
      return;
    }
    if (state.tool === 'box') {
      const b = spawnBox(state, clampX(p.x), clampY(p.y), state.material, 64);
      if (b) hooks.onSpawn?.('box'); else hooks.onSpawnFail?.();
      return;
    }
    if (state.tool === 'ball') {
      const b = spawnBall(state, clampX(p.x), clampY(p.y), state.material, 28);
      if (b) hooks.onSpawn?.('ball'); else hooks.onSpawnFail?.();
      return;
    }
    if (state.tool === 'plank') {
      const b = spawnPlank(state, clampX(p.x), clampY(p.y), state.material, state.plankAngle, 150);
      if (b) hooks.onSpawn?.('plank'); else hooks.onSpawnFail?.();
      return;
    }
    if (state.tool === 'rope') {
      const rope = ropeClick(state, p.x, p.y);
      if (rope) hooks.onRope?.();
      return;
    }
    if (state.tool === 'erase') {
      const body = bodyAt(state, p.x, p.y);
      if (body && removeBody(state, body)) hooks.onErase?.();
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    const p = toWorld(event);
    state.mouse = p;
    if (state.grab) {
      state.grab.tx = p.x;
      state.grab.ty = p.y;
    }
  });

  canvas.addEventListener('pointerup', () => {
    state.grab = null;
  });
  canvas.addEventListener('pointercancel', () => {
    state.grab = null;
  });

  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    const key = event.key.toLowerCase();
    if (key >= '1' && key <= '6') { setTool(TOOLS[Number(key) - 1]); return; }
    if (key === '7') { hooks.onScene?.('tower'); return; }
    if (key === '8') { hooks.onScene?.('pyramid'); return; }
    if (key === '9') { hooks.onScene?.('bridge'); return; }
    if (key === '0') { hooks.onScene?.('dominoes'); return; }
    if (key === 'm') {
      const i = MATERIAL_NAMES.indexOf(state.material);
      setMaterial(MATERIAL_NAMES[(i + 1) % MATERIAL_NAMES.length]);
      return;
    }
    if (key === 'r') {
      state.plankAngle = (state.plankAngle + Math.PI / 12) % Math.PI;
      hooks.onRotate?.(state.plankAngle);
      return;
    }
    if (key === 'g') {
      flipGravity(state);
      hooks.onFlip?.(state.flipped);
      return;
    }
    if (key === ' ') {
      event.preventDefault();
      state.paused = !state.paused;
      hooks.onPause?.(state.paused);
      return;
    }
    if (key === 'c') {
      hooks.onClear?.();
    }
  });

  return { setTool, setMaterial };
}

function clampX(x) {
  return Math.max(40, Math.min(WORLD_W - 40, x));
}

function clampY(y) {
  return Math.max(40, Math.min(GROUND_Y - 40, y));
}
