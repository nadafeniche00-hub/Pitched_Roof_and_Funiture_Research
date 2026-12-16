// Plans with their true contents, as scenes to draw: what Grounding DINO learns to read and what it is tested on. The engine makes them, so every box is exact and no real building or person is in them.
// node server/training/plan_scenes.mjs <how many> <out.jsonl> [seed]
import fs from 'node:fs';
import { mulberry32, sanitizeRoom } from '../../shared/engine.js';
import { furnishPlan } from '../../shared/furnish.js';
import { generatePlans, planRoom } from '../../shared/plans.js';
import { sceneOf } from '../../shared/planScene.js';

const r2 = (v) => +v.toFixed(3);
const TYPES = { bedroom: [10, 16], child: [9, 14], living: [16, 28], kitchen: [7, 11], study: [7, 12], bath: [4, 7], wc: [2, 3], storage: [2, 5] };
export function randomCase(rng) {
  const pick = (a) => a[Math.floor(rng() * a.length)], between = (a, b) => a + rng() * (b - a), width = r2(between(6, 9.5)), depth = r2(between(7.5, 12.5)), dormers = [];
  for (const side of ['left', 'right']) if (rng() < 0.55) dormers.push({ side, center: r2(depth * between(0.25, 0.75)), width: r2(between(1.6, 2.6)), depth: r2(between(1.2, 1.8)), height: 2.3 });
  const room = sanitizeRoom({ width, depth, kneeWall: r2(between(0.6, 1.4)), pitch: Math.round(between(36, 52)), maxHeight: 4.5, windows: ['N', 'S'].flatMap((wall) => (rng() < 0.85 ? [{ wall, pos: r2(width * between(0.3, 0.7)), width: r2(between(0.9, 1.6)) }] : [])), dormers, stair: { x: r2(width / 2 - between(0.2, 0.7)), y: r2(between(0.2, 1.2)), w: 0.9, d: r2(between(2, 2.6)) } });
  const kinds = ['bedroom', 'bath', ...Array.from({ length: 1 + Math.floor(rng() * 3) }, () => pick(Object.keys(TYPES)))], small = 0.5 * width * depth / 45;
  return { room, brief: { rooms: kinds.map((type, i) => ({ id: `${type}${i}`, type, area: Math.max(2, Math.round(between(...TYPES[type]) * Math.min(1, small + 0.3))) })) } };
}

if (process.argv[1]?.endsWith('plan_scenes.mjs')) {
  const [count, file, seed = '1'] = process.argv.slice(2), rng = mulberry32(Number(seed)), out = fs.createWriteStream(file);
  let n = 0, tried = 0;
  while (n < Number(count) && tried < Number(count) * 3) {
    tried += 1;
    const { room, brief } = randomCase(rng);
    let plans = [];
    try { plans = generatePlans(room, brief, { seed: tried, tries: 120, keep: 4, refine: 10, degrade: false, hardTries: 100 }); } catch { continue; }
    for (const plan of plans) { if (n >= Number(count)) break; const f = furnishPlan(planRoom(room, plan), plan, { seed: tried }); out.write(`${JSON.stringify(sceneOf(room, plan, f.items))}\n`); n += 1; }
  }
  out.end(() => console.log(`${n} scenes from ${tried} roofs -> ${file}`));
}
