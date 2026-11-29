// Tumbleworks — engine.js
// A small original rigid-body engine, no libraries: boxes and circles,
// accumulated-impulse sequential impulses (20 iterations), box-box contacts
// from SAT plus reference-face clipping, warm-started persistent manifolds,
// one positional correction per pair on its deepest contact, a sleep system,
// distance ropes and a grab spring. Units are pixels; 50 px = 1 m.

import { boxMass, circleMass, materialOf } from './materials.js';

export const ITERATIONS = 20;
export const GRAVITY_PX = 9.8 * 50; // 490 px/s^2
const SLOP = 0.5; // px of penetration allowed before correction pushes back
const BAUMGARTE = 0.15; // positional bias strength in the velocity solve
const CORRECTION = 0.6; // share of penetration removed per step, deepest point
const REST_SPEED = 60; // px/s: impacts slower than this do not bounce
const SLEEP_LINEAR = 6; // px/s
const SLEEP_ANGULAR = 0.04; // rad/s
const SLEEP_TIME = 0.5; // s of quiet before a body sleeps

let nextBodyId = 1;
let nextRopeId = 1;

export function makeBox(x, y, w, h, material, angle = 0, isStatic = false) {
  const m = materialOf(material);
  const mass = isStatic ? 0 : boxMass(material, w, h);
  // Inertia in pixel units (lengths here are px, like every r in the
  // solver): mixing metre-based inertia with pixel lever arms would
  // inflate the rotational term by 50^2 and let bodies fall through.
  const inertia = mass === 0 ? 0 : (mass * (w * w + h * h)) / 12;
  return {
    id: nextBodyId++,
    kind: 'box',
    material,
    x, y, angle,
    vx: 0, vy: 0, w: 0,
    hw: w / 2, hh: h / 2,
    r: 0,
    invMass: mass === 0 ? 0 : 1 / mass,
    invI: inertia === 0 ? 0 : 1 / inertia,
    restitution: m.restitution,
    friction: m.friction,
    isStatic,
    sleeping: false,
    sleepTime: 0,
    counted: false, // entered the catch bin already
    cos: Math.cos(angle),
    sin: Math.sin(angle),
  };
}

export function makeCircle(x, y, r, material, isStatic = false) {
  const m = materialOf(material);
  const mass = isStatic ? 0 : circleMass(material, r);
  const inertia = mass === 0 ? 0 : (mass * r * r) / 2; // pixel units, as above
  return {
    id: nextBodyId++,
    kind: 'circle',
    material,
    x, y, angle: 0,
    vx: 0, vy: 0, w: 0,
    hw: 0, hh: 0,
    r,
    invMass: mass === 0 ? 0 : 1 / mass,
    invI: inertia === 0 ? 0 : 1 / inertia,
    restitution: m.restitution,
    friction: m.friction,
    isStatic,
    sleeping: false,
    sleepTime: 0,
    counted: false,
    cos: 1,
    sin: 0,
  };
}

/** World anchor (a point in space) or a body anchor for a rope end. */
export function makeRope(a, b, ax, ay, bx, by, rest = null) {
  const pa = anchorPoint(a, ax, ay);
  const pb = anchorPoint(b, bx, by);
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  return {
    id: nextRopeId++,
    a, b, // a body, or null for a fixed world point
    ax, ay, bx, by,
    rest: rest ?? Math.hypot(dx, dy),
  };
}

function anchorPoint(body, lx, ly) {
  if (!body) return { x: lx, y: ly };
  return {
    x: body.x + lx * body.cos - ly * body.sin,
    y: body.y + lx * body.sin + ly * body.cos,
  };
}

/** Local coordinates of a world point on a body (for grabbing / rope ends). */
export function toLocal(body, wx, wy) {
  const dx = wx - body.x;
  const dy = wy - body.y;
  return { x: dx * body.cos + dy * body.sin, y: -dx * body.sin + dy * body.cos };
}

function refreshTrig(body) {
  body.cos = Math.cos(body.angle);
  body.sin = Math.sin(body.angle);
}

function wake(body) {
  if (body.sleeping) {
    body.sleeping = false;
    body.sleepTime = 0;
  }
}

function pointVelocity(body, rx, ry) {
  return { x: body.vx - body.w * ry, y: body.vy + body.w * rx };
}

function applyImpulse(body, jx, jy, rx, ry) {
  // A sleeping body is treated as static by the solver: its velocity stays
  // zero until a hard impact wakes it, so solver impulses can never pile
  // up unnoticed on a frozen body and launch it when it wakes.
  if (body.invMass === 0 || body.sleeping) return;
  body.vx += jx * body.invMass;
  body.vy += jy * body.invMass;
  body.w += body.invI * (rx * jy - ry * jx);
}

// ---------------------------------------------------------------------------
// Narrow phase
// ---------------------------------------------------------------------------

function boxVertices(b) {
  const { cos, sin, hw, hh, x, y } = b;
  return [
    { x: x + (-hw * cos - -hh * sin), y: y + (-hw * sin + -hh * cos) },
    { x: x + (hw * cos - -hh * sin), y: y + (hw * sin + -hh * cos) },
    { x: x + (hw * cos - hh * sin), y: y + (hw * sin + hh * cos) },
    { x: x + (-hw * cos - hh * sin), y: y + (-hw * sin + hh * cos) },
  ];
}

// Support point of a box in direction (dx, dy): the vertex furthest along it.
function boxSupport(b, dx, dy) {
  const verts = boxVertices(b);
  let best = verts[0];
  let bestD = best.x * dx + best.y * dy;
  for (let i = 1; i < 4; i++) {
    const d = verts[i].x * dx + verts[i].y * dy;
    if (d > bestD) { bestD = d; best = verts[i]; }
  }
  return best;
}

function clipSegment(p1, p2, nx, ny, offset) {
  // Keep the part of segment p1->p2 with dot(p, n) <= offset.
  const d1 = p1.x * nx + p1.y * ny - offset;
  const d2 = p2.x * nx + p2.y * ny - offset;
  const out = [];
  if (d1 <= 0) out.push(p1);
  if (d2 <= 0) out.push(p2);
  if (d1 * d2 < 0) {
    const t = d1 / (d1 - d2);
    out.push({ x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t });
  }
  return out;
}

/**
 * Box-box contacts via SAT on the four face axes; the deepest axis picks the
 * reference face, the other box's most anti-parallel face is clipped against
 * the reference face's side planes, and the surviving vertices are contacts.
 */
function collideBoxBox(a, b) {
  const axes = [
    { x: a.cos, y: a.sin }, { x: -a.sin, y: a.cos },
    { x: b.cos, y: b.sin }, { x: -b.sin, y: b.cos },
  ];
  let bestOverlap = Infinity;
  let bestAxis = null;
  let bestFromA = true;
  for (let i = 0; i < 4; i++) {
    const ax = axes[i];
    const ra = a.hw * Math.abs(ax.x * a.cos + ax.y * a.sin)
      + a.hh * Math.abs(ax.x * -a.sin + ax.y * a.cos);
    const rb = b.hw * Math.abs(ax.x * b.cos + ax.y * b.sin)
      + b.hh * Math.abs(ax.x * -b.sin + ax.y * b.cos);
    const dist = Math.abs((b.x - a.x) * ax.x + (b.y - a.y) * ax.y);
    const overlap = ra + rb - dist;
    if (overlap < 0) return [];
    if (overlap < bestOverlap) {
      bestOverlap = overlap;
      bestAxis = ax;
      bestFromA = i < 2;
    }
  }
  // Normal points from A to B.
  let nx = bestAxis.x;
  let ny = bestAxis.y;
  if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
  const ref = bestFromA ? a : b;
  const inc = bestFromA ? b : a;
  const flip = bestFromA ? 1 : -1; // contacts' normal must still run A -> B
  // Reference face: the face of `ref` whose outward normal best matches n.
  const refFace = faceAlong(ref, nx * flip, ny * flip);
  // Incident face: the face of `inc` most anti-parallel to n.
  const incFace = faceAlong(inc, -nx * flip, -ny * flip);
  // Clip the incident edge against the reference face's side planes.
  const tx = -ny * flip; // tangent along the reference face
  const ty = nx * flip;
  const halfLen = refFace.half;
  const cx = refFace.cx;
  const cy = refFace.cy;
  let pts = clipSegment(incFace.p1, incFace.p2, tx, ty, cx * tx + cy * ty + halfLen);
  if (pts.length < 2) return [];
  pts = clipSegment(pts[0], pts[1], -tx, -ty, -(cx * tx + cy * ty) + halfLen);
  if (pts.length < 2) return [];
  const contacts = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const sep = (p.x - cx) * nx * flip + (p.y - cy) * ny * flip;
    if (sep > SLOP) continue;
    // Stable identity for warm starting: the incident-face vertex this
    // clipped point sits nearest (faces hold consecutive vertex indices).
    const d1 = (p.x - incFace.p1.x) ** 2 + (p.y - incFace.p1.y) ** 2;
    const d2 = (p.x - incFace.p2.x) ** 2 + (p.y - incFace.p2.y) ** 2;
    const vid = d1 <= d2 ? incFace.vertexIndex : (incFace.vertexIndex + 1) % 4;
    contacts.push({
      id: vid,
      px: p.x, py: p.y,
      nx, ny,
      penetration: -sep,
      jn: 0, jt: 0,
    });
  }
  // Keep at most two contacts, the deepest ones.
  contacts.sort((c1, c2) => c2.penetration - c1.penetration);
  return contacts.slice(0, 2);
}

/** The face (edge) of a box whose outward normal best matches (dx, dy). */
function faceAlong(b, dx, dy) {
  // Face normals in world space: +x, +y, -x, -y of the box's local frame.
  // `half` is the face's half-LENGTH along its edge: an x-face runs along
  // local y (half = hh), a y-face runs along local x (half = hw).
  const normals = [
    { x: b.cos, y: b.sin, half: b.hh, along: 'x' },
    { x: -b.sin, y: b.cos, half: b.hw, along: 'y' },
    { x: -b.cos, y: -b.sin, half: b.hh, along: 'x' },
    { x: b.sin, y: -b.cos, half: b.hw, along: 'y' },
  ];
  let best = normals[0];
  let bestD = -Infinity;
  for (const n of normals) {
    const d = n.x * dx + n.y * dy;
    if (d > bestD) { bestD = d; best = n; }
  }
  const verts = boxVertices(b);
  // Vertices of the chosen face, in order, plus which vertex index starts it.
  let p1; let p2; let vertexIndex;
  if (best.along === 'x' && best.x * b.cos + best.y * b.sin > 0) { p1 = verts[1]; p2 = verts[2]; vertexIndex = 1; }
  else if (best.along === 'x') { p1 = verts[3]; p2 = verts[0]; vertexIndex = 3; }
  else if (best.x * -b.sin + best.y * b.cos > 0) { p1 = verts[2]; p2 = verts[3]; vertexIndex = 2; }
  else { p1 = verts[0]; p2 = verts[1]; vertexIndex = 0; }
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2;
  return { p1, p2, cx, cy, half: best.half, vertexIndex };
}

function collideCircleBox(circle, box) {
  // Closest point on the box to the circle centre, in the box's local frame.
  const dx = circle.x - box.x;
  const dy = circle.y - box.y;
  const lx = dx * box.cos + dy * box.sin;
  const ly = -dx * box.sin + dy * box.cos;
  const cx = Math.max(-box.hw, Math.min(box.hw, lx));
  const cy = Math.max(-box.hh, Math.min(box.hh, ly));
  let nx; let ny; let pen;
  let px; let py;
  if (cx === lx && cy === ly) {
    // Centre inside the box: push out along the least-penetrating axis.
    const ox = box.hw - Math.abs(lx);
    const oy = box.hh - Math.abs(ly);
    if (ox < oy) {
      nx = lx >= 0 ? box.cos : -box.cos;
      ny = lx >= 0 ? box.sin : -box.sin;
      pen = ox + circle.r;
    } else {
      nx = ly >= 0 ? -box.sin : box.sin;
      ny = ly >= 0 ? box.cos : -box.cos;
      pen = oy + circle.r;
    }
    px = circle.x - nx * circle.r;
    py = circle.y - ny * circle.r;
  } else {
    const wx = box.x + cx * box.cos - cy * box.sin;
    const wy = box.y + cx * box.sin + cy * box.cos;
    let ddx = circle.x - wx;
    let ddy = circle.y - wy;
    const dist = Math.hypot(ddx, ddy);
    if (dist >= circle.r) return [];
    if (dist < 1e-6) { ddx = 0; ddy = -1; }
    else { ddx /= dist; ddy /= dist; }
    nx = ddx; ny = ddy;
    pen = circle.r - dist;
    px = wx; py = wy;
  }
  return [{ id: 0, px, py, nx, ny, penetration: pen, jn: 0, jt: 0 }];
}

function collideCircleCircle(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const pen = a.r + b.r - dist;
  if (pen < 0) return [];
  let nx = 0; let ny = -1;
  if (dist > 1e-6) { nx = dx / dist; ny = dy / dist; }
  return [{
    id: 0,
    px: a.x + nx * a.r, py: a.y + ny * a.r,
    nx, ny, penetration: pen, jn: 0, jt: 0,
  }];
}

/** Contacts between two bodies, normal running from a to b. */
function collide(a, b) {
  if (a.kind === 'box' && b.kind === 'box') return collideBoxBox(a, b);
  if (a.kind === 'circle' && b.kind === 'box') {
    const pts = collideCircleBox(a, b);
    return pts.map((p) => ({ ...p, nx: -p.nx, ny: -p.ny }));
  }
  if (a.kind === 'box' && b.kind === 'circle') return collideCircleBox(b, a);
  return collideCircleCircle(a, b);
}

function pairKey(a, b) {
  return a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
}

function aabb(b) {
  if (b.kind === 'circle') return { x0: b.x - b.r, y0: b.y - b.r, x1: b.x + b.r, y1: b.y + b.r };
  const verts = boxVertices(b);
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const v of verts) {
    x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y);
    x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y);
  }
  return { x0, y0, x1, y1 };
}

// ---------------------------------------------------------------------------
// Solver
// ---------------------------------------------------------------------------

function solveContact(m, c, dt, iteration) {
  const { a, b } = m;
  // Sleeping bodies count as static inside the solve (see applyImpulse).
  const invMassA = a.sleeping ? 0 : a.invMass;
  const invMassB = b.sleeping ? 0 : b.invMass;
  const invIA = a.sleeping ? 0 : a.invI;
  const invIB = b.sleeping ? 0 : b.invI;
  const rAx = c.px - a.x; const rAy = c.py - a.y;
  const rBx = c.px - b.x; const rBy = c.py - b.y;
  const rnA = rAx * c.ny - rAy * c.nx;
  const rnB = rBx * c.ny - rBy * c.nx;
  const denomN = invMassA + invMassB + invIA * rnA * rnA + invIB * rnB * rnB;
  if (denomN === 0) return; // both sides effectively static: nothing to solve
  const massN = 1 / denomN;
  // Restitution: only on the first iteration, from the pre-solve velocity.
  let bias = 0;
  if (iteration === 0) {
    bias = (BAUMGARTE / dt) * Math.max(0, c.penetration - SLOP);
    if (c.vn0 < -REST_SPEED) bias += -c.e * c.vn0;
  }
  const va = pointVelocity(a, rAx, rAy);
  const vb = pointVelocity(b, rBx, rBy);
  const vn = (vb.x - va.x) * c.nx + (vb.y - va.y) * c.ny;
  let lambda = massN * (-vn + bias);
  const oldJn = c.jn;
  c.jn = Math.max(0, oldJn + lambda);
  lambda = c.jn - oldJn;
  applyImpulse(a, -c.nx * lambda, -c.ny * lambda, rAx, rAy);
  applyImpulse(b, c.nx * lambda, c.ny * lambda, rBx, rBy);
  // Friction, clamped by mu * accumulated normal impulse.
  const tx = -c.ny; const ty = c.nx;
  const rtA = rAx * ty - rAy * tx;
  const rtB = rBx * ty - rBy * tx;
  const denomT = invMassA + invMassB + invIA * rtA * rtA + invIB * rtB * rtB;
  if (denomT === 0) return;
  const massT = 1 / denomT;
  const va2 = pointVelocity(a, rAx, rAy);
  const vb2 = pointVelocity(b, rBx, rBy);
  const vt = (vb2.x - va2.x) * tx + (vb2.y - va2.y) * ty;
  const mu = Math.sqrt(a.friction * b.friction);
  let lambdaT = massT * -vt;
  const maxFriction = mu * c.jn;
  const oldJt = c.jt;
  c.jt = Math.max(-maxFriction, Math.min(maxFriction, oldJt + lambdaT));
  lambdaT = c.jt - oldJt;
  applyImpulse(a, -tx * lambdaT, -ty * lambdaT, rAx, rAy);
  applyImpulse(b, tx * lambdaT, ty * lambdaT, rBx, rBy);
}

function solveRope(rope, dt) {
  const pa = anchorPoint(rope.a, rope.ax, rope.ay);
  const pb = anchorPoint(rope.b, rope.bx, rope.by);
  let dx = pb.x - pa.x;
  let dy = pb.y - pa.y;
  const len = Math.hypot(dx, dy);
  if (len <= rope.rest || len < 1e-6) return; // slack: a rope never pushes
  dx /= len; dy /= len;
  // Relative velocity of the anchor points along the rope.
  let va = { x: 0, y: 0 };
  let vb = { x: 0, y: 0 };
  if (rope.a) va = pointVelocity(rope.a, pa.x - rope.a.x, pa.y - rope.a.y);
  if (rope.b) vb = pointVelocity(rope.b, pb.x - rope.b.x, pb.y - rope.b.y);
  const rel = (vb.x - va.x) * dx + (vb.y - va.y) * dy;
  const bias = (BAUMGARTE / dt) * (len - rope.rest);
  let invMassSum = 0;
  if (rope.a && !rope.a.sleeping) {
    const rAx = pa.x - rope.a.x; const rAy = pa.y - rope.a.y;
    const rn = rAx * dy - rAy * dx;
    invMassSum += rope.a.invMass + rope.a.invI * rn * rn;
  }
  if (rope.b && !rope.b.sleeping) {
    const rBx = pb.x - rope.b.x; const rBy = pb.y - rope.b.y;
    const rn = rBx * dy - rBy * dx;
    invMassSum += rope.b.invMass + rope.b.invI * rn * rn;
  }
  if (invMassSum === 0) return;
  const lambda = Math.max(0, (-rel + bias) / invMassSum);
  if (rope.a) applyImpulse(rope.a, -dx * lambda, -dy * lambda, pa.x - rope.a.x, pa.y - rope.a.y);
  if (rope.b) applyImpulse(rope.b, dx * lambda, dy * lambda, pb.x - rope.b.x, pb.y - rope.b.y);
}

function correctPositions(manifolds) {
  for (const m of manifolds) {
    let deepest = null;
    for (const c of m.points) {
      if (!deepest || c.penetration > deepest.penetration) deepest = c;
    }
    if (!deepest || deepest.penetration <= SLOP) continue;
    const c = deepest;
    const { a, b } = m;
    const invA = a.sleeping ? 0 : a.invMass;
    const invB = b.sleeping ? 0 : b.invMass;
    const invIA = a.sleeping ? 0 : a.invI;
    const invIB = b.sleeping ? 0 : b.invI;
    const rAx = c.px - a.x; const rAy = c.py - a.y;
    const rBx = c.px - b.x; const rBy = c.py - b.y;
    const rnA = rAx * c.ny - rAy * c.nx;
    const rnB = rBx * c.ny - rBy * c.nx;
    const denom = invA + invB + invIA * rnA * rnA + invIB * rnB * rnB;
    if (denom === 0) continue;
    const push = Math.min(c.penetration - SLOP, 8) * CORRECTION / denom;
    const jx = c.nx * push;
    const jy = c.ny * push;
    if (invA > 0) {
      a.x -= jx * invA; a.y -= jy * invA;
      a.angle -= invIA * (rAx * jy - rAy * jx);
      refreshTrig(a);
    }
    if (invB > 0) {
      b.x += jx * invB; b.y += jy * invB;
      b.angle += invIB * (rBx * jy - rBy * jx);
      refreshTrig(b);
    }
  }
}

function updateSleep(body, dt) {
  if (body.isStatic) return;
  const speedSq = body.vx * body.vx + body.vy * body.vy;
  if (speedSq < SLEEP_LINEAR * SLEEP_LINEAR && Math.abs(body.w) < SLEEP_ANGULAR) {
    body.sleepTime += dt;
    if (body.sleepTime >= SLEEP_TIME && !body.sleeping) {
      body.sleeping = true;
      body.vx = 0; body.vy = 0; body.w = 0;
    }
  } else {
    body.sleepTime = 0;
  }
}

// ---------------------------------------------------------------------------
// Public step
// ---------------------------------------------------------------------------

/**
 * Advance the world one fixed step. `state` holds bodies, ropes, manifolds,
 * gravity and the grab spring; it is mutated in place.
 */
export function stepWorld(state, dt) {
  const { bodies, ropes } = state;
  const g = state.gravity;

  for (const b of bodies) {
    if (b.isStatic || b.sleeping) continue;
    b.vy += g * dt;
    // Mild air drag keeps wild throws readable.
    b.vx *= (1 - 0.02 * dt);
    b.vy *= (1 - 0.02 * dt);
    b.w *= (1 - 0.05 * dt);
  }

  // Grab spring: pull the grabbed point toward the mouse, capped in force so
  // a throw keeps the body's own velocity instead of teleporting it.
  const grab = state.grab;
  if (grab && grab.body && !grab.body.isStatic) {
    const b = grab.body;
    wake(b);
    const px = b.x + grab.lx * b.cos - grab.ly * b.sin;
    const py = b.y + grab.lx * b.sin + grab.ly * b.cos;
    const rx = px - b.x; const ry = py - b.y;
    const pv = pointVelocity(b, rx, ry);
    let dvx = (grab.tx - px) * 14 - pv.x;
    let dvy = (grab.ty - py) * 14 - pv.y;
    const dLen = Math.hypot(dvx, dvy) || 1;
    const ux = dvx / dLen; const uy = dvy / dLen;
    const rnU = rx * uy - ry * ux;
    const eff = 1 / (b.invMass + b.invI * rnU * rnU);
    const jx = ux * dLen * eff * 0.35;
    const jy = uy * dLen * eff * 0.35;
    applyImpulse(b, jx, jy, rx, ry);
  }

  // Broad + narrow phase; manifolds persist so impulses warm-start.
  const oldManifolds = state.manifolds;
  const manifolds = [];
  const boxes = [];
  for (let i = 0; i < bodies.length; i++) boxes.push(aabb(bodies[i]));
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i]; const b = bodies[j];
      if (a.isStatic && b.isStatic) continue;
      if (a.sleeping && b.sleeping) continue;
      const A = boxes[i]; const B = boxes[j];
      if (A.x1 < B.x0 || B.x1 < A.x0 || A.y1 < B.y0 || B.y1 < A.y0) continue;
      const key = pairKey(a, b);
      const fresh = collide(a, b);
      if (fresh.length === 0) { oldManifolds.delete(key); continue; }
      const prev = oldManifolds.get(key);
      const e = Math.sqrt(a.restitution * b.restitution);
      for (const c of fresh) {
        // Pre-solve normal velocity, for the restitution decision.
        const rAx = c.px - a.x; const rAy = c.py - a.y;
        const rBx = c.px - b.x; const rBy = c.py - b.y;
        const va = pointVelocity(a, rAx, rAy);
        const vb = pointVelocity(b, rBx, rBy);
        c.vn0 = (vb.x - va.x) * c.nx + (vb.y - va.y) * c.ny;
        c.e = e;
        if (prev) {
          const old = prev.points.find((o) => o.id === c.id);
          if (old) { c.jn = old.jn; c.jt = old.jt; }
        }
      }
      const m = { a, b, points: fresh, key };
      manifolds.push(m);
      oldManifolds.set(key, m);
      // A hard impact wakes a sleeper: a body at rest should not be slept
      // through by a fast neighbour.
      for (const c of fresh) {
        if (c.vn0 < -50) { wake(a); wake(b); }
      }
    }
  }

  // Warm start: re-apply the previous step's impulses. Each contact's
  // impulse vector is J = n*jn + t*jt with t = (-ny, nx); A takes -J, B +J.
  for (const m of manifolds) {
    for (const c of m.points) {
      if (c.jn === 0 && c.jt === 0) continue;
      const jx = c.nx * c.jn - c.ny * c.jt;
      const jy = c.ny * c.jn + c.nx * c.jt;
      const rAx = c.px - m.a.x; const rAy = c.py - m.a.y;
      const rBx = c.px - m.b.x; const rBy = c.py - m.b.y;
      applyImpulse(m.a, -jx, -jy, rAx, rAy);
      applyImpulse(m.b, jx, jy, rBx, rBy);
    }
  }

  // Velocity iterations: contacts, then ropes.
  for (let it = 0; it < ITERATIONS; it++) {
    for (const m of manifolds) {
      for (const c of m.points) solveContact(m, c, dt, it);
    }
    for (const rope of ropes) solveRope(rope, dt);
  }

  // Rolling resistance: a constant deceleration, not a viscous drag, so a
  // ball rolled across the floor coasts to a stop in about a second, while
  // a ball rolling down a slope still gathers speed (the slope's pull is
  // stronger than the resistance). Plain contact friction cannot slow pure
  // rolling, whose contact point is instantaneously at rest.
  const resisted = new Set();
  for (const m of manifolds) {
    for (const c of m.points) {
      if (c.jn <= 5) continue;
      for (const body of [m.a, m.b]) {
        if (body.kind !== 'circle' || body.sleeping || resisted.has(body.id)) continue;
        resisted.add(body.id);
        const speed = Math.hypot(body.vx, body.vy);
        const dec = 25 * dt; // px/s shed per step
        if (speed > 0) {
          const ns = Math.max(0, speed - dec);
          body.vx *= ns / speed;
          body.vy *= ns / speed;
        }
        const wdec = (25 / body.r) * dt;
        if (body.w !== 0) body.w -= Math.sign(body.w) * Math.min(Math.abs(body.w), wdec);
      }
    }
  }

  // Integrate.
  for (const b of bodies) {
    if (b.isStatic || b.sleeping) continue;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.angle += b.w * dt;
    refreshTrig(b);
  }

  // One positional correction per pair, on its deepest contact.
  correctPositions(manifolds);

  // Ropes also correct positionally when stretched, so a hanging deck cannot
  // creep down a pixel a frame.
  for (const rope of ropes) {
    const pa = anchorPoint(rope.a, rope.ax, rope.ay);
    const pb = anchorPoint(rope.b, rope.bx, rope.by);
    let dx = pb.x - pa.x;
    let dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy);
    if (len <= rope.rest + SLOP || len < 1e-6) continue;
    dx /= len; dy /= len;
    const excess = (len - rope.rest) * 0.5;
    const invA = rope.a && !rope.a.sleeping ? rope.a.invMass : 0;
    const invB = rope.b && !rope.b.sleeping ? rope.b.invMass : 0;
    const sum = invA + invB;
    if (sum === 0) continue;
    if (rope.a) { rope.a.x += dx * excess * (invA / sum); rope.a.y += dy * excess * (invA / sum); refreshTrig(rope.a); }
    if (rope.b) { rope.b.x -= dx * excess * (invB / sum); rope.b.y -= dy * excess * (invB / sum); refreshTrig(rope.b); }
  }

  for (const b of bodies) updateSleep(b, dt);
}

/** Wake every dynamic body (gravity flip, clear, scene load). */
export function wakeAll(bodies) {
  for (const b of bodies) wake(b);
}
