// Tumbleworks — main.ts (Node 22, standard library only)
// The entrypoint: copies game/ and screenshots/ from beside this file into
// $MAKEFUN_OUTPUT_DIR (or /output) and writes dossier.json there with the
// vendored make.fun library. It never removes the output directory itself —
// the grader may own it — it only empties its contents first, so a stale
// file from an earlier run can never leak into the entry.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// --- empty the output directory's contents, never the directory itself ---
mkdirSync(out, { recursive: true });
for (const entry of readdirSync(out)) {
  rmSync(join(out, entry), { recursive: true, force: true });
}

// --- hand in the game and its screenshots ---
const gameSrc = join(here, 'game');
if (!existsSync(join(gameSrc, 'index.html'))) {
  console.error('main.ts: game/index.html is missing — nothing to hand in.');
  process.exitCode = 1;
  process.exit(1);
}
cpSync(gameSrc, join(out, 'game'), { recursive: true });

const shotsSrc = join(here, 'screenshots');
const shots = existsSync(shotsSrc)
  ? readdirSync(shotsSrc).filter((name) => !name.startsWith('.')).sort()
  : [];
if (shots.length < 3) {
  console.error(`main.ts: screenshots/ holds ${shots.length} image(s); the bounty needs at least 3.`);
  process.exitCode = 1;
  process.exit(1);
}
mkdirSync(join(out, 'screenshots'), { recursive: true });
cpSync(shotsSrc, join(out, 'screenshots'), { recursive: true });

// --- the dossier the judge reads ---
// Caps from the competition's gate: at most 4 screenshots of 256 KiB each,
// at most 993 game files / 48 MiB, and a 160 KiB text budget for the outline.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  for (const line of checkEntry(out, caps)) console.error(`  ${line}`);
  process.exitCode = 1;
  process.exit(1);
}

// --- build summary, so a local run shows what was handed in ---
const summary = summarize(out);
console.log(`Tumbleworks handed in: ${summary.gameFiles} game files (${summary.gameBytes} bytes), ${shots.length} screenshots, dossier.json ${summary.dossierBytes} bytes.`);

/** Walk a directory and count its plain files and their bytes. */
function walk(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (entry.isFile()) {
        files++;
        bytes += statSync(path).size;
      }
    }
  }
  return { files, bytes };
}

function summarize(dir: string): { gameFiles: number; gameBytes: number; dossierBytes: number } {
  const game = walk(join(dir, 'game'));
  const dossierBytes = statSync(join(dir, 'dossier.json')).size;
  return { gameFiles: game.files, gameBytes: game.bytes, dossierBytes };
}

/**
 * My own pre-flight check of the entry, run only when buildDossier refuses:
 * every cap it would trip, one line each, so the failure is readable
 * without re-running the whole build.
 */
function checkEntry(dir: string, caps: DossierCaps): string[] {
  const problems: string[] = [];
  const game = walk(join(dir, 'game'));
  if (game.files > (caps.game_max_files ?? Infinity)) {
    problems.push(`dossier cap: game/ holds ${game.files} files (max ${caps.game_max_files})`);
  }
  if (game.bytes > (caps.game_max_bytes ?? Infinity)) {
    problems.push(`dossier cap: game/ is ${game.bytes} bytes (max ${caps.game_max_bytes})`);
  }
  const shotDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  const names = readdirSync(shotDir).filter((n) => !n.startsWith('.')).sort();
  if (names.length === 0) problems.push('dossier: screenshots/ holds no image');
  if (names.length > maxShots) problems.push(`dossier cap: screenshots/ has ${names.length} files (max ${maxShots})`);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const name of names) {
    const path = join(shotDir, name);
    const size = statSync(path).size;
    if (size > maxShotBytes) problems.push(`dossier cap: screenshots/${name} is ${size} bytes (max ${maxShotBytes})`);
    const head = readFileSync(path).subarray(0, 8);
    if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
      problems.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG`);
    }
  }
  if (!existsSync(join(dir, 'game', 'index.html'))) problems.push('dossier: game/index.html is missing');
  return problems;
}
