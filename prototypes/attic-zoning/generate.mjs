// Seeded attic generator + non-AI baseline.   node generate.mjs [count] [seed]
// Writes data/{train,val,test,test_shallow}.jsonl and data/summary.json.
// All attics are SYNTHETIC: the parameter ranges are assumptions, not building statistics.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { BRIEFS, CATALOG, WALK, between, checkLayout, footprint, minHeight, overlaps, rect, roofHeight, useZone } from './layout.mjs';

// mulberry32: same seed, same data
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (v) => Math.round(v * 100) / 100;
const between_ = (rng, lo, hi, step) => round(lo + Math.floor(rng() * (Math.round((hi - lo) / step) + 1)) * step);
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const box = (r) => ({ x0: round(r.x0), y0: round(r.y0), x1: round(r.x1), y1: round(r.y1) });

// Pitches below this are kept out of training and form their own harder test set.
export const SHALLOW_PITCH = 35;

export function makeAttic(rng) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const attic = {
      width: between_(rng, 6, 12, 0.1),
      length: between_(rng, 5, 12, 0.1),
      pitch: between_(rng, 30, 55, 1),
      knee: between_(rng, 0, 1.5, 0.05),
    };
    const ridge = globalThis.Attic.ridge(attic);
    if (ridge < 2.4 || ridge > 6.5) continue;

    // Stair opening along the ridge direction, with a 0.9 x 0.9 landing at one end.
    const sx = round(attic.width / 2 + between_(rng, -1.2, 0.3, 0.1));
    const sy = between_(rng, 0, attic.length - 3.3, 0.1);
    const first = rng() < 0.5; // landing before or after the opening
    const stair = box(rect(sx, first ? sy + 0.9 : sy, 0.9, 2.4));
    const landing = box(rect(sx, first ? sy : sy + 2.4, 0.9, 0.9));
    if (minHeight(attic, landing) < 2.0) continue;

    const obstacles = [{ type: 'stair', ...stair }];
    if (rng() < 0.5) {
      const c = box(rect(between_(rng, 0.8, attic.width - 1.3, 0.1), between_(rng, 0.5, attic.length - 1, 0.1), 0.5, 0.5));
      if (!overlaps(c, stair) && between(c, landing) >= 0.6) obstacles.push({ type: 'chimney', ...c });
    }
    return { ...attic, ridge: round(ridge), landing, obstacles, brief: pick(rng, Object.keys(BRIEFS)) };
  }
  throw new Error('could not sample an attic');
}

// Random-search baseline: place the brief's items one at a time, keep the first valid layout.
// Failure does NOT prove that an attic has no solution.
export function baseline(attic, rng, restarts = 40, tries = 300) {
  for (let r = 0; r < restarts; r++) {
    const items = [];
    for (const type of BRIEFS[attic.brief]) {
      let placed = false;
      for (let t = 0; t < tries && !placed; t++) {
        const item = { type, x: 0, y: 0, rot: pick(rng, [0, 90, 180, 270]) };
        const f = footprint(item), w = f.x1, d = f.y1;
        if (w > attic.width || d > attic.length) continue;
        // favour walls: that is where furniture usually goes
        item.x = rng() < 0.4 ? pick(rng, wallPositions(attic, type, w)) : between_(rng, 0, attic.width - w, 0.1);
        item.y = rng() < 0.4 ? pick(rng, [0, round(attic.length - d)]) : between_(rng, 0, attic.length - d, 0.1);
        if (fits(attic, items, item)) { items.push(item); placed = true; }
      }
      if (!placed) break;
    }
    if (items.length === BRIEFS[attic.brief].length && checkLayout(attic, { items }).valid) return { items };
  }
  return null;
}

// The outermost x positions on each slope where the roof is just high enough.
function wallPositions(attic, type, w) {
  const slope = Math.tan((attic.pitch * Math.PI) / 180);
  const inset = Math.ceil((Math.max(0, CATALOG[type].clear - attic.knee) / slope) * 100) / 100;
  return [inset, Math.max(0, Math.floor((attic.width - inset - w) * 100) / 100)];
}

// Cheap tests before the full check (which includes the walking test).
function fits(attic, items, item) {
  const c = CATALOG[item.type], f = footprint(item), z = useZone(item);
  const room = { x0: 0, y0: 0, x1: attic.width, y1: attic.length };
  const within = (a) => a.x0 >= room.x0 - 1e-6 && a.y0 >= -1e-6 && a.x1 <= room.x1 + 1e-6 && a.y1 <= room.y1 + 1e-6;
  const others = items.map(footprint);
  return within(f) && within(z) && minHeight(attic, f) >= c.clear && minHeight(attic, z) >= c.useHeight &&
    !overlaps(f, attic.landing) &&
    ![...attic.obstacles, ...others].some((o) => overlaps(f, o) || overlaps(z, o)) &&
    !items.some((other) => overlaps(f, useZone(other)));
}

export function makeDataset(count, seed) {
  const rng = random(seed);
  const seen = new Set();
  const attics = [];
  while (attics.length < count) {
    const a = makeAttic(rng);
    // near-identical shells must not land in two different splits
    const key = [Math.round(a.width * 2), Math.round(a.length * 2), Math.round(a.pitch / 2), Math.round(a.knee * 5)].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const id = `attic-${seed}-${String(attics.length).padStart(4, '0')}`;
    const solution = baseline(a, random(seed * 100003 + attics.length));
    const split = a.pitch < SHALLOW_PITCH ? 'test_shallow' : null;
    attics.push({ id, ...a, split, baseline: solution });
  }
  // the attics are already in random order, so slicing gives a random 70 / 15 / 15 split
  const rest = attics.filter((a) => !a.split);
  rest.forEach((a, i) => { a.split = i < rest.length * 0.7 ? 'train' : i < rest.length * 0.85 ? 'val' : 'test'; });
  return attics;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const count = Number(process.argv[2] ?? 400), seed = Number(process.argv[3] ?? 1);
  const attics = makeDataset(count, seed);
  const out = join(fileURLToPath(new URL('.', import.meta.url)), 'data');
  mkdirSync(out, { recursive: true });
  const summary = { synthetic: true, count, seed, walkAssumptions: WALK, splits: {}, briefs: {} };
  const tally = (group, key, solved) => {
    group[key] ??= { attics: 0, baselineSolved: 0 };
    group[key].attics++;
    if (solved) group[key].baselineSolved++;
  };
  for (const a of attics) { tally(summary.splits, a.split, a.baseline); tally(summary.briefs, a.brief, a.baseline); }
  for (const split of ['train', 'val', 'test', 'test_shallow']) {
    // the attic file never contains the baseline answer; answers are stored separately
    const rows = attics.filter((a) => a.split === split);
    writeFileSync(join(out, `${split}.jsonl`), rows.map(({ baseline: _, ...a }) => JSON.stringify(a)).join('\n') + '\n');
  }
  writeFileSync(join(out, 'baseline.jsonl'), attics.filter((a) => a.baseline).map((a) => JSON.stringify({ id: a.id, split: a.split, ...a.baseline })).join('\n') + '\n');
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
}
