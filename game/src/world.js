// Tumbleworks — world.js
// The playfield: statics (ground, walls, ceiling beam, catch bin), the
// scoring rules (only settled, sleeping pieces count toward the star-line
// height), gravity flip, dust puffs on hard impacts, and the body factory
// the tools and scenes share.

import { makeBox, makeCircle, makeRope, stepWorld, wakeAll, toLocal } from './engine.js';
import { PX_PER_M } from './materials.js';

export const WORLD_W = 1280;
export const WORLD_H = 720;
export const GROUND_Y = 660; // top surface of the ground
export const CEILING_Y = 84; // underside of the ceiling beam
export const STAR_LINE_Y = GROUND_Y - 5 * PX_PER_M; // the 5 m star line
export const BIN_X0 = 1126; // catch bin: left wall inner face
export const BIN_X1 = 1280;
export const BIN_TOP = 570;
export const MAX_BODIES = 160;

export function createWorld() {
  const statics = [];
  // Ground, side walls and the ceiling beam pieces rest on when gravity flips.
  statics.push(makeBox(WORLD_W / 2, GROUND_Y + 30, WORLD_W + 120, 60, 'stone', 0, true));
  statics.push(makeBox(-15, WORLD_H / 2, 30, WORLD_H, 'stone', 0, true));
  statics.push(makeBox(WORLD_W + 15, WORLD_H / 2, 30, WORLD_H, 'stone', 0, true));
  statics.push(makeBox(WORLD_W / 2, 66, 1200, 36, 'stone', 0, true)); // ceiling beam
  // Catch bin: one inner wall; the ground is its floor, the world wall its side.
  statics.push(makeBox(1120, (BIN_TOP + GROUND_Y) / 2, 12, GROUND_Y - BIN_TOP, 'wood', 0, true));

  const state = {
    bodies: [...statics],
    statics,
    ropes: [],
    manifolds: new Map(),
    gravity: 490,
    flipped: false,
    paused: false,
    grab: null,
    dust: [],
    height: 0, // best settled height this round, metres
    best: 0, // best settled height ever (localStorage)
    binCount: 0,
    pieces: 0,
    time: 0,
  };
  try {
    state.best = parseFloat(localStorage.getItem('tumbleworks-best') || '0') || 0;
  } catch { state.best = 0; }
  return state;
}

/** Dynamic bodies only (the pieces the player builds with). */
export function dynamicBodies(state) {
  return state.bodies.filter((b) => !b.isStatic);
}

export function addBody(state, body) {
  if (dynamicBodies(state).length >= MAX_BODIES) return null;
  state.bodies.push(body);
  return body;
}

export function spawnBox(state, x, y, material, size = 64, angle = 0) {
  return addBody(state, makeBox(x, y, size, size, material, angle));
}

export function spawnBall(state, x, y, material, r = 28) {
  return addBody(state, makeCircle(x, y, r, material));
}

export function spawnPlank(state, x, y, material, angle = 0, len = 150) {
  return addBody(state, makeBox(x, y, len, 24, material, angle));
}

export function removeBody(state, body) {
  if (body.isStatic) return false;
  state.bodies = state.bodies.filter((b) => b !== body);
  state.ropes = state.ropes.filter((r) => r.a !== body && r.b !== body);
  if (state.grab && state.grab.body === body) state.grab = null;
  return true;
}

/** The topmost dynamic body containing point (x, y), or null. */
export function bodyAt(state, x, y) {
  for (let i = state.bodies.length - 1; i >= 0; i--) {
    const b = state.bodies[i];
    if (b.isStatic) continue;
    if (b.kind === 'circle') {
      if ((x - b.x) ** 2 + (y - b.y) ** 2 <= b.r * b.r) return b;
    } else {
      const l = toLocal(b, x, y);
      if (Math.abs(l.x) <= b.hw && Math.abs(l.y) <= b.hh) return b;
    }
  }
  return null;
}

/** Attach a rope between two clicks: each end grips a body, or empty space. */
export function ropeClick(state, x, y) {
  const body = bodyAt(state, x, y);
  if (!state.pendingRope) {
    if (body) {
      const l = toLocal(body, x, y);
      state.pendingRope = { body, lx: l.x, ly: l.y };
    } else {
      state.pendingRope = { body: null, lx: x, ly: y };
    }
    return null;
  }
  const first = state.pendingRope;
  state.pendingRope = null;
  let second;
  if (body) {
    const l = toLocal(body, x, y);
    second = { body, lx: l.x, ly: l.y };
  } else {
    second = { body: null, lx: x, ly: y };
  }
  const rope = makeRope(first.body, second.body, first.lx, first.ly, second.lx, second.ly);
  state.ropes.push(rope);
  return rope;
}

/** Flip gravity: pieces fall up and pile on the ceiling beam; wake everyone. */
export function flipGravity(state) {
  state.flipped = !state.flipped;
  state.gravity = state.flipped ? -490 : 490;
  wakeAll(state.bodies);
}

/** Remove every dynamic body and rope; statics stay. */
export function clearPieces(state) {
  state.bodies = [...state.statics];
  state.ropes = [];
  state.manifolds = new Map();
  state.grab = null;
  state.pendingRope = null;
  state.dust = [];
  state.height = 0;
  state.binCount = 0;
}

function topOf(body) {
  if (body.kind === 'circle') return body.y - body.r;
  // Highest vertex of the rotated box.
  const { cos, sin, hw, hh } = body;
  const ys = [
    body.y + (-hw * sin + -hh * cos),
    body.y + (hw * sin + -hh * cos),
    body.y + (hw * sin + hh * cos),
    body.y + (-hw * sin + hh * cos),
  ];
  return Math.min(...ys);
}

function spawnDust(state, x, y, strength) {
  if (state.dust.length > 220) return;
  const n = Math.min(6, 2 + Math.floor(strength / 60));
  for (let i = 0; i < n; i++) {
    state.dust.push({
      x, y,
      vx: (Math.random() - 0.5) * 90,
      vy: -Math.random() * 60 - 10,
      life: 0,
      maxLife: 0.45 + Math.random() * 0.35,
      size: 2 + Math.random() * 4,
    });
  }
}

/** Advance the world one fixed step and refresh the score. */
export function step(state, dt) {
  if (state.paused) return;
  stepWorld(state, dt);
  state.time += dt;

  // Dust where the solver just landed a hard hit.
  for (const m of state.manifolds.values()) {
    for (const c of m.points) {
      if (c.jn > 55 && Math.random() < 0.5) spawnDust(state, c.px, c.py, c.jn);
    }
  }
  for (const d of state.dust) {
    d.life += dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.vy += 120 * dt;
  }
  state.dust = state.dust.filter((d) => d.life < d.maxLife);

  // Score: only sleeping pieces count, so a flying projectile never
  // inflates the height. Height is measured from the ground to the piece's top.
  let h = 0;
  for (const b of state.bodies) {
    if (b.isStatic) continue;
    if (!b.sleeping) continue;
    const top = topOf(b);
    const metres = (GROUND_Y - top) / PX_PER_M;
    if (metres > h) h = metres;
    // Catch bin: a piece counts once, the first time its centre enters.
    if (!b.counted && b.x > BIN_X0 && b.x < BIN_X1 && b.y > BIN_TOP && b.y < GROUND_Y) {
      b.counted = true;
      state.binCount++;
    }
  }
  state.height = Math.max(0, h);
  if (state.height > state.best) {
    state.best = state.height;
    try { localStorage.setItem('tumbleworks-best', String(state.best)); } catch { /* offline-safe */ }
  }
  state.pieces = dynamicBodies(state).length;
}
