// Tumbleworks — render.js
// Canvas drawing: sky and palette (day, and night while gravity is flipped),
// material textures (wood grain, stone cracks, rubber shine), ropes with a
// slight sag, impact dust, the 5 m star line and the height gauge. The DOM
// toolbar and HUD live in index.html; this file draws the world itself.

import { materialOf } from './materials.js';
import { BIN_X0, BIN_TOP, GROUND_Y, STAR_LINE_Y, WORLD_H, WORLD_W } from './world.js';

/** Deterministic pseudo-random from a seed (stable textures per body). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = { skyTop: '#bfe3f2', skyBottom: '#eef7ee', ground: '#8a6b45', groundTop: '#69a84f' };
const NIGHT = { skyTop: '#141a33', skyBottom: '#2c355e', ground: '#4a3a28', groundTop: '#3d6b34' };

export function drawWorld(ctx, state) {
  const pal = state.flipped ? NIGHT : DAY;
  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_H);
  sky.addColorStop(0, pal.skyTop);
  sky.addColorStop(1, pal.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  drawStarLine(ctx, state);
  drawGauge(ctx, state);

  for (const b of state.bodies) drawBody(ctx, b, state.flipped);
  for (const rope of state.ropes) drawRope(ctx, rope);
  drawDust(ctx, state);
  drawPendingRope(ctx, state);
  drawGrab(ctx, state);
}

function drawStarLine(ctx, state) {
  ctx.save();
  ctx.strokeStyle = state.flipped ? '#ffd76a' : '#d99a00';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(0, STAR_LINE_Y);
  ctx.lineTo(WORLD_W, STAR_LINE_Y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = state.flipped ? '#ffd76a' : '#d99a00';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('★ 5 m — build past this line', 14, STAR_LINE_Y - 16);
  ctx.restore();
}

function drawGauge(ctx, state) {
  // Left-edge gauge: settled height against the 5 m star line.
  const x = 26;
  const top = STAR_LINE_Y;
  const bottom = GROUND_Y;
  const frac = Math.max(0, Math.min(1, state.height / 5));
  ctx.save();
  ctx.fillStyle = 'rgba(20, 30, 50, 0.35)';
  ctx.fillRect(x - 5, top - 6, 14, bottom - top + 12);
  ctx.fillStyle = '#ffd76a';
  const h = (bottom - top) * frac;
  ctx.fillRect(x - 5, bottom - h, 14, h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x - 5, top - 6, 14, bottom - top + 12);
  ctx.fillStyle = state.flipped ? '#e8ecff' : '#22303f';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${state.height.toFixed(1)} m`, x + 16, bottom - h + 4);
  ctx.restore();
}

function drawBody(ctx, b, night) {
  const m = materialOf(b.material);
  ctx.save();
  ctx.translate(b.x, b.y);
  if (b.kind === 'circle') {
    ctx.fillStyle = m.fill;
    ctx.beginPath();
    ctx.arc(0, 0, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = m.edge;
    ctx.stroke();
    // Rubber shine; stone gets a crack instead.
    if (b.material === 'rubber') {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(-b.r * 0.35, -b.r * 0.4, b.r * 0.32, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.material === 'stone') {
      drawCracks(ctx, b.r, b.id);
    }
    ctx.strokeStyle = m.edge;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, b.r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.rotate(b.angle);
  const w = b.hw * 2;
  const h = b.hh * 2;
  ctx.fillStyle = b.isStatic ? shade(m.fill, night ? -30 : -18) : m.fill;
  ctx.fillRect(-b.hw, -b.hh, w, h);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = m.edge;
  ctx.strokeRect(-b.hw, -b.hh, w, h);
  const rnd = mulberry32(b.id * 7919 + 13);
  if (b.material === 'wood') {
    ctx.strokeStyle = m.grain;
    ctx.lineWidth = 1.2;
    const lines = Math.max(2, Math.floor(h / 16));
    for (let i = 0; i < lines; i++) {
      const y = -b.hh + ((i + 0.5) / lines) * h + (rnd() - 0.5) * 4;
      ctx.beginPath();
      ctx.moveTo(-b.hw + 3, y);
      ctx.bezierCurveTo(-b.hw + w * 0.3, y + (rnd() - 0.5) * 5, -b.hw + w * 0.7, y + (rnd() - 0.5) * 5, b.hw - 3, y);
      ctx.stroke();
    }
    // One knot, placed by the body's own seed.
    ctx.fillStyle = m.grain;
    ctx.beginPath();
    ctx.arc(-b.hw + w * (0.25 + rnd() * 0.5), (rnd() - 0.5) * h * 0.4, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (b.material === 'stone') {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-b.hw, -b.hh, w, h);
    ctx.clip();
    // Cap the crack span: on a very wide body (the ground) uncapped cracks
    // would draw as long scratches across the whole playfield.
    drawCracks(ctx, Math.min(Math.max(w, h), 140), b.id, -b.hw, -b.hh, w, h);
    ctx.restore();
  } else if (b.material === 'rubber') {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(-b.hw + 3, -b.hh + 3, w - 6, h * 0.28);
  }
  // The ground reads as grass-topped earth, not bare stone.
  if (b.isStatic && b.y > GROUND_Y) {
    ctx.fillStyle = night ? '#3d6b34' : '#69a84f';
    ctx.fillRect(-b.hw, -b.hh, w, 10);
  }
  ctx.restore();
}

function drawCracks(ctx, size, seed, x0 = null, y0 = null, w = null, h = null) {
  const rnd = mulberry32(seed * 104729 + 7);
  ctx.strokeStyle = 'rgba(60, 66, 74, 0.55)';
  ctx.lineWidth = 1.2;
  const n = 2 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    let x; let y;
    if (x0 === null) { x = (rnd() - 0.5) * size * 0.8; y = (rnd() - 0.5) * size * 0.8; }
    else { x = x0 + rnd() * w; y = y0 + rnd() * h; }
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 3; s++) {
      x += (rnd() - 0.5) * size * 0.35;
      y += (rnd() - 0.5) * size * 0.35;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amount));
  const b = Math.max(0, Math.min(255, (n & 0xff) + amount));
  return `rgb(${r},${g},${b})`;
}

function ropeEndpoints(rope) {
  const pa = rope.a
    ? { x: rope.a.x + rope.ax * rope.a.cos - rope.ay * rope.a.sin, y: rope.a.y + rope.ax * rope.a.sin + rope.ay * rope.a.cos }
    : { x: rope.ax, y: rope.ay };
  const pb = rope.b
    ? { x: rope.b.x + rope.bx * rope.b.cos - rope.by * rope.b.sin, y: rope.b.y + rope.bx * rope.b.sin + rope.by * rope.b.cos }
    : { x: rope.bx, y: rope.by };
  return [pa, pb];
}

function drawRope(ctx, rope) {
  const [pa, pb] = ropeEndpoints(rope);
  const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
  const sag = Math.min(26, len * 0.05);
  const mx = (pa.x + pb.x) / 2;
  const my = (pa.y + pb.y) / 2 + sag;
  ctx.save();
  ctx.strokeStyle = '#6b4a22';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(pa.x, pa.y);
  ctx.quadraticCurveTo(mx, my, pb.x, pb.y);
  ctx.stroke();
  ctx.fillStyle = '#3f2c12';
  ctx.beginPath(); ctx.arc(pa.x, pa.y, 4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(pb.x, pb.y, 4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawDust(ctx, state) {
  ctx.save();
  for (const d of state.dust) {
    const alpha = 1 - d.life / d.maxLife;
    ctx.fillStyle = `rgba(210, 200, 180, ${alpha * 0.7})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.size * (1 + d.life), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPendingRope(ctx, state) {
  if (!state.pendingRope || !state.mouse) return;
  const p = state.pendingRope;
  const ax = p.body ? p.body.x + p.lx * p.body.cos - p.ly * p.body.sin : p.lx;
  const ay = p.body ? p.body.y + p.lx * p.body.sin + p.ly * p.body.cos : p.ly;
  ctx.save();
  ctx.strokeStyle = 'rgba(107, 74, 34, 0.8)';
  ctx.setLineDash([6, 5]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(state.mouse.x, state.mouse.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#6b4a22';
  ctx.beginPath(); ctx.arc(ax, ay, 5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawGrab(ctx, state) {
  const grab = state.grab;
  if (!grab || !grab.body) return;
  const b = grab.body;
  const px = b.x + grab.lx * b.cos - grab.ly * b.sin;
  const py = b.y + grab.lx * b.sin + grab.ly * b.cos;
  ctx.save();
  ctx.strokeStyle = 'rgba(40, 90, 180, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(grab.tx, grab.ty);
  ctx.stroke();
  ctx.fillStyle = '#285ab4';
  ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** The catch-bin label, drawn over the bin wall. */
export function drawBinLabel(ctx) {
  ctx.save();
  ctx.fillStyle = 'rgba(34, 48, 63, 0.75)';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CATCH BIN', (BIN_X0 + 1280) / 2, BIN_TOP - 10);
  ctx.restore();
}
