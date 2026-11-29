// Tumbleworks — scenes.js
// Four ready-made scenes plus the scripted demo plans the screenshots use.
// Every scene is built from the world's own spawn helpers, so the demo
// frames are the game itself, not a staged picture.

import { makeBox, makeCircle, makeRope } from './engine.js';
import { addBody, clearPieces, spawnBall, spawnBox, spawnPlank, GROUND_Y } from './world.js';

export const SCENE_NAMES = ['tower', 'pyramid', 'bridge', 'dominoes'];

/** A tower of alternating boxes, tall enough to cross the 5 m star line. */
export function buildTower(state) {
  clearPieces(state);
  const cx = 640;
  // A two-box footing, then a single column with a slight alternating lean.
  spawnBox(state, cx - 36, GROUND_Y - 32, 'wood', 64);
  spawnBox(state, cx + 36, GROUND_Y - 32, 'wood', 64);
  for (let i = 0; i < 5; i++) {
    // A slight alternating lean, except the top box, which stays level so
    // the ball on top of it does not rock forever.
    const lean = i === 4 ? 0 : (i % 2 === 0 ? 0.03 : -0.03);
    spawnBox(state, cx, GROUND_Y - 64 - 32 - i * 64, 'wood', 64, lean);
  }
  spawnBall(state, cx, GROUND_Y - 64 * 6 - 28 - 32, 'rubber', 26);
}

/** A stepped pyramid: five rows, each one box shorter than the last. */
export function buildPyramid(state) {
  clearPieces(state);
  const cx = 400;
  const size = 56;
  for (let row = 0; row < 5; row++) {
    const count = 5 - row;
    const y = GROUND_Y - size / 2 - row * size;
    for (let i = 0; i < count; i++) {
      const x = cx + (i - (count - 1) / 2) * size;
      spawnBox(state, x, y, row % 2 === 0 ? 'wood' : 'stone', size);
    }
  }
  spawnBall(state, cx, GROUND_Y - 5 * size - 26, 'rubber', 24);
}

/**
 * A plank bridge on three stone pillars, tied down with rope stays and
 * loaded with a stone cargo box. Each deck plank rests on two pillars, so
 * the deck is a real structure, not a rope hammock: a rope-hung deck would
 * sag and drop its cargo.
 */
export function buildBridge(state) {
  clearPieces(state);
  const pillarXs = [300, 640, 980];
  const pillars = [];
  for (const px of pillarXs) {
    pillars.push(addBody(state, makeBox(px, GROUND_Y - 75, 40, 150, 'stone', 0, true)));
  }
  // Deck: two long planks, each spanning two pillars.
  const deck1 = spawnPlank(state, 470, 499, 'wood', 0, 380);
  const deck2 = spawnPlank(state, 810, 499, 'wood', 0, 380);
  // Rope stays: tiedowns from each deck end to a ground peg, taut at build.
  const stays = [
    [deck1, -190, 240], [deck1, 190, 700],
    [deck2, -190, 580], [deck2, 190, 1040],
  ];
  for (const [plank, localX, pegX] of stays) {
    state.ropes.push(makeRope(plank, null, localX, 0, pegX, GROUND_Y - 4));
  }
  // Cargo: a stone crate centred on the first deck plank, between its two
  // pillars so the load is even, and a spare rubber ball on the floor.
  spawnBox(state, 470, 460, 'stone', 56);
  spawnBall(state, 1050, 632, 'rubber', 24);
  return { pillars, deck1, deck2 };
}

/**
 * A ramp, a stone ball, and a chain of standing dominoes. Dominoes are
 * 66 px tall and stand 54 px apart, close enough that each one knocks the
 * next, far enough that the chain reads as a chain.
 */
export function buildDominoes(state) {
  clearPieces(state);
  // Ramp: a static tilted plank the ball rolls down (high on the left,
  // low on the right, so the ball runs toward the dominoes). Its low end
  // sits just before the first domino, low enough that the ball meets the
  // domino's face instead of surfing over its top.
  addBody(state, makeBox(220, 585, 260, 20, 'stone', 0.35, true));
  const ball = spawnBall(state, 105, 430, 'stone', 26);
  const firstX = 360;
  for (let i = 0; i < 12; i++) {
    const x = firstX + i * 54;
    addBody(state, makeBox(x, GROUND_Y - 33, 18, 66, 'wood', 0));
  }
  return { ball };
}

export function buildScene(state, name) {
  if (name === 'tower') return buildTower(state);
  if (name === 'pyramid') return buildPyramid(state);
  if (name === 'bridge') return buildBridge(state);
  if (name === 'dominoes') return buildDominoes(state);
  return buildTower(state);
}

// ---------------------------------------------------------------------------
// Demo plans: scripted moments for the screenshots. `events` run at world
// time `at`; the shot is ready at `captureAt` seconds of simulated time.
// ---------------------------------------------------------------------------

export const DEMOS = {
  // 1-built: a rubber ball smashes into the tower's middle — pieces in motion.
  // The ball is thrown from the left so it hits the column side-on; the shot
  // catches the boxes just as they are knocked flying.
  demo1: {
    scene: 'tower',
    captureAt: 1.8,
    events: [
      { at: 0.3, run: (state) => { const b = spawnBall(state, 350, 100, 'rubber', 30); b.vx = 240; } },
    ],
  },
  // 2-collapse: the domino chain mid-fall, the ramp ball already through.
  // The ball needs ~2.8 s to reach the first domino; the chain then takes
  // ~0.3 s per domino, so 4.2 s catches the middle of the run toppling.
  demo2: {
    scene: 'dominoes',
    captureAt: 4.2,
    events: [],
  },
  // 3-toolbar: the bridge under load — cargo, a dropped stone ball, stays taut.
  demo3: {
    scene: 'bridge',
    captureAt: 1.7,
    events: [
      { at: 0.4, run: (state) => { const b = spawnBall(state, 810, 180, 'stone', 30); b.vx = -30; } },
    ],
  },
  // 4-result: the pyramid settled, star line crossed, height on the HUD.
  demo4: {
    scene: 'pyramid',
    captureAt: 3.6,
    events: [],
  },
};
