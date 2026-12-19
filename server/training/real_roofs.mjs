// Test tasks on REAL roofs: the 1,379 gable dwellings of the NRW LoD2 tiles of Detmold (pipeline/data/lod2_gable_dwellings.json, from pipeline/analysis/lod2_roofs.py).
// The pitch, the span and the length are measured, one building at a time, and not clamped to the training range (creative_task.mjs clamps pitch 24-58, width 5.2-10.2, depth 5.5-13).
// What LoD2 does not hold is drawn as in training, with its own seed: the knee wall, the dormers, the stair opening and the household's wishes.
// So this tests the real roof stock, not real attics: nobody measured the inside of these houses.
//
//   node server/training/real_roofs.mjs        -> server/training/out/creative_real/tasks.jsonl (git-ignored), then test_real_roofs.py
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_ROOM, sanitizeRoom } from '../../shared/engine.js';
import { LOFT_USES, creativeTargets, rewardCreative, solveCreative } from '../../shared/creativeNeufert.js';
import { mulberry } from './creative_task.mjs';

const ROOT = new URL('../../', import.meta.url), OUT = new URL('server/training/out/creative_real/', ROOT), SEED = 2027;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const houses = JSON.parse(readFileSync(new URL('pipeline/data/lod2_gable_dwellings.json', ROOT), 'utf8'));
mkdirSync(OUT, { recursive: true });

const rows = houses.map((h, i) => {
  const rng = mulberry(SEED * 1000003 + i * 7919 + 31), uni = (a, b) => a + (b - a) * rng(), pick = (xs) => xs[Math.floor(rng() * xs.length)];
  const pitch = Math.round(h.pitch), width = +(h.span - 0.8).toFixed(1), depth = +(h.len - 0.8).toFixed(1); // inner size, as in training: 0.4 m of wall on each side
  const kneeWall = +uni(0.5, 1.6).toFixed(2), ridge = kneeWall + (width / 2) * Math.tan((pitch * Math.PI) / 180);
  const dormers = Array.from({ length: Math.floor(rng() * 3) + (pitch < 36 ? 1 : 0) }, () => ({ side: pick(['left', 'right']), center: +uni(1.5, Math.max(1.5, depth - 1.5)).toFixed(1) }));
  const full = sanitizeRoom({ ...DEFAULT_ROOM, width, depth, kneeWall, pitch, maxHeight: +clamp(ridge + 0.1, 2.5, 6).toFixed(1), dormers, stair: { x: +clamp(width / 2 - 0.45 + uni(-0.8, 0.8), 0.4, width - 1.3).toFixed(2), y: 0, w: 0.9, d: 2.2 } });
  const room = { width: full.width, depth: full.depth, kneeWall: full.kneeWall, pitch: full.pitch, maxHeight: full.maxHeight, dormers: full.dormers, stair: full.stair };
  const wish = { storage_m3: +uni(1.5, 9).toFixed(1), hang_m: rng() < 0.45 ? pick([1, 1.5, 2, 2.5]) : 0, bed: rng() < 0.3, desk: rng() < 0.35, loft: rng() < 0.85 ? { use: pick(LOFT_USES), area: Math.round(uni(4, 12)) } : null };
  const inRange = pitch >= 24 && pitch <= 58 && width >= 5.2 && width <= 10.2 && depth >= 5.5 && depth <= 13;
  let solution = null, targets = null, ok = false, reward = 0;
  try {
    const s = solveCreative(room, wish); targets = creativeTargets(room, wish); solution = s.proposal; ok = s.check.ok; reward = rewardCreative(room, wish, solution, targets).reward;
  } catch (e) { /* a roof the engine cannot plan: kept, marked */ }
  return { task: `r_${String(i).padStart(4, '0')}`, set: 'test', room, wish, targets, solution, ok, reward, real: { tile: h.tile, zone: h.zone, pitch: h.pitch, span: h.span, len: h.len }, inRange };
});
writeFileSync(new URL('tasks.jsonl', OUT), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
const n = (f) => rows.filter(f).length;
console.log(JSON.stringify({ roofs: rows.length, engineSolvedEveryRule: n((r) => r.ok), inTrainingRange: n((r) => r.inRange), outside: n((r) => !r.inRange), outsideSolved: n((r) => !r.inRange && r.ok), noPlan: n((r) => !r.solution) }));
