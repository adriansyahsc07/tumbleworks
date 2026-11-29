// Tumbleworks — materials.js
// The three build materials. Every body carries a material name; the engine
// reads density / restitution / friction from this table, and the renderer
// reads the colours. Density is in kg per square metre, so a body's mass is
// density * area (in square metres, 50 px = 1 m).

export const PX_PER_M = 50;

export const MATERIALS = {
  wood: {
    label: 'Wood',
    density: 0.6,
    restitution: 0.18,
    friction: 0.55,
    fill: '#c98f4e',
    fillDark: '#a06f36',
    edge: '#7a4f22',
    grain: '#8a5a28',
    text: '#5d3a16',
  },
  stone: {
    label: 'Stone',
    density: 2.0,
    restitution: 0.05,
    friction: 0.85,
    fill: '#9aa1a8',
    fillDark: '#767e87',
    edge: '#565d66',
    grain: '#6e757e',
    text: '#33383e',
  },
  rubber: {
    label: 'Rubber',
    density: 0.9,
    restitution: 0.7,
    friction: 0.95,
    fill: '#d84a5a',
    fillDark: '#a92f3e',
    edge: '#7c1f2b',
    grain: '#e87a86',
    text: '#5c1420',
  },
};

export const MATERIAL_NAMES = ['wood', 'stone', 'rubber'];

/** Look a material up by name, falling back to wood for unknown names. */
export function materialOf(name) {
  return MATERIALS[name] ?? MATERIALS.wood;
}

/** Mass of a box of width w and height h (pixels) in the given material. */
export function boxMass(name, w, h) {
  const m = materialOf(name);
  return m.density * (w / PX_PER_M) * (h / PX_PER_M);
}

/** Mass of a circle of radius r (pixels) in the given material. */
export function circleMass(name, r) {
  const m = materialOf(name);
  return m.density * Math.PI * (r / PX_PER_M) * (r / PX_PER_M);
}
