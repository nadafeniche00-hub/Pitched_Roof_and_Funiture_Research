// Planted faults for the Neufert checker (shared/creativeNeufert.js): how often does it notice a mistake that we put into a correct answer on purpose, and for the right reason?
//
// Method of the Advanced Theory paper "Who checks the code the AI wrote?" (Feniche, 17 Dec 2026), applied to the checker that trains and grades the creative model:
//   - plant one fault at a time in a correct answer (the solver's proposal for each held-out roof), and write the expected result down before the run (PREDICT below)
//   - report a detection rate per class of fault, DR(f) = noticed / planted (mutation analysis, Jia & Harman 2011), and whether it was noticed by the check that should notice it
//   - test two metamorphic relations (Chen et al. 2018): mirroring the attic left to right or end to end, and reordering the cabinets, must not change any verdict
//
// Independence (RQ2 of the theory paper): the faults are placed with a second clear-height function written from the geometry (knee wall at the footprint line, the slope at the pitch,
// cut at maxHeight), not with the checker's helpers, and the two are compared on every roof. Cabinets and decks next to a dormer are left out of the height faults, because a dormer
// changes the roof there. The Neufert numbers themselves come from shared/neufert.js, the same file the checker reads: this test shows whether the checker applies its numbers,
// not whether the numbers are right. That needs the book (page and figure are printed with every number) and a person.
// Four classes resemble a mistake that server/training/creative_task.mjs (MISTAKES) plants into training data; they are marked `like`.
//
//   node server/training/plant_faults.mjs                  every held-out roof, fault size 5 cm; sizes 1, 3, 5 and 10 cm and the mirrors on the first 2,000 roofs
//   node server/training/plant_faults.mjs --limit 300      a quick run
// Writes server/training/out/creative/planted_faults.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT, checkCreativeNeufert } from '../../shared/creativeNeufert.js';
import { dormerRect, roofHeight, sanitizeRoom, stairRect } from '../../shared/engine.js';
import { WALLS } from '../../shared/knowledge.js';
import { ACCESS, BED, BODY, LADDER_MAX, LOFT_WINDOW, STAIR, STORE, WORK, postureFor } from '../../shared/neufert.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out', 'creative');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const LIMIT = +arg('--limit', 0) || Infinity, SWEEP_N = +arg('--sweep', 2000);
const DELTA = 0.05, SIZES = [0.01, 0.03, 0.05, 0.1];
const O = WALLS.outer;
const copy = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- the second clear-height function, and plain geometry

const tanOf = (R) => Math.tan((R.pitch * Math.PI) / 180);
/** Clear height x metres in from the footprint line, away from dormers: the knee wall stands on the footprint line, the slope rises at the pitch, maxHeight cuts it. */
const H = (R, x) => Math.min(R.maxHeight, R.kneeWall + tanOf(R) * Math.min(x, R.width - x));
/** How far in from the footprint line the slope reaches the clear height h; null where the roof never gets that high. */
const X = (R, h) => (h >= R.maxHeight - 1e-9 ? null : (h - R.kneeWall) / tanOf(R));
const box = (R) => ({ x0: O, x1: R.width - O, y0: O, y1: R.depth - O });
const hit = (a, b, t = 0) => a[0] < b[2] - t && a[2] > b[0] + t && a[1] < b[3] - t && a[3] > b[1] + t;
const unitRect = (R, s) => (s.side === 'left' ? [O, s.y0, O + s.depth, s.y1] : [R.width - O - s.depth, s.y0, R.width - O, s.y1]);
const yHit = (r, y0, y1, t) => r[1] < y1 - t && r[3] > y0 + t;
/** A cabinet stretch next to a dormer on its side (with 10 cm to spare), where the roof is not the plain slope. */
const nearDormer = (R, side, y0, y1) => R.dormers.some((d) => d.side === side && yHit(dormerRect(R, d), y0 - 0.1, y1 + 0.1, 0));
/** A cabinet in front of a dormer, by the same 3 cm the checker allows. */
const inBay = (R, s) => R.dormers.some((d) => d.side === s.side && yHit(dormerRect(R, d), s.y0, s.y1, 0.03));
const deckClear = (R, r) => !R.dormers.some((d) => hit(dormerRect(R, d), r)) && !(stairRect(R) && hit(r, stairRect(R)));
const freeOf = (R, p, r, skip = null) => !(stairRect(R) && hit(r, stairRect(R), 0.01)) && !p.storage.some((s) => s !== skip && hit(r, unitRect(R, s), 0.01));
/** Which edge of the deck the way up stands at, as the checker reads it (6 cm). */
const accessAt = (m) => {
  const a = m.access, near = (u, v) => Math.abs(u - v) < 0.06;
  if (!a) return null;
  return near(a.y1, m.y0) ? 'y0' : near(a.y0, m.y1) ? 'y1' : near(a.x1, m.x0) ? 'x0' : near(a.x0, m.x1) ? 'x1' : null;
};
const units = (p, uses) => p.storage.filter((s) => uses.includes(s.use));

/** Raise the deck to h and keep everything else usable: narrower for 0.80 m above its edges, a longer flight for the new height. null where that cannot be done. */
function raise(R, p, h) {
  const m = p.mezzanine, a = m.access, B = box(R), A = ACCESS[a.type], at = accessAt(m);
  if (at !== 'y0' && at !== 'y1') return null;
  const x = X(R, h + BODY.crawling.v + 0.05);
  if (x == null) return null;
  const x0 = Math.max(m.x0, x), x1 = Math.min(m.x1, R.width - x);
  if (x1 - x0 < PROJECT.minDeckWidth + 0.05 || a.x0 < x0 - 0.05 || a.x1 > x1 + 0.05) return null;
  const run = A.run(h) + 0.01, acc = at === 'y0' ? { y0: m.y0 - run, y1: m.y0 } : { y0: m.y1, y1: m.y1 + run };
  if (acc.y0 < B.y0 || acc.y1 > B.y1 || !freeOf(R, p, [a.x0, acc.y0, a.x1, acc.y1]) || !deckClear(R, [x0, m.y0, x1, m.y1])) return null;
  Object.assign(m, { x0, x1, deckHeight: h });
  Object.assign(a, acc);
  return p;
}

// ---------------------------------------------------------------- the classes of fault, with what should notice them
// expect: the id of the Neufert check that should fail, or a pattern of the gate error. tol: the slack the checker grants that kind of fault, read from its code before the run.

const C = [];
const add = (id, expect, source, plant, o = {}) => C.push({ id, expect, source, plant, sized: true, tol: 0.02, like: null, also: '', ...o });

// cabinets: geometry the gate must refuse
add('cabinet drawn twice', /overlaps storage/, 'geometry', (R, p) => {
  const B = box(R), st = stairRect(R);
  for (const s of p.storage) {
    const len = s.y1 - s.y0, sh = Math.min(0.2, len / 2);
    for (const y0 of [s.y0 + sh, s.y0 - sh]) {
      const t = { ...s, y0, y1: y0 + len };
      if (y0 < B.y0 || t.y1 > B.y1 || nearDormer(R, s.side, Math.min(s.y0, y0), Math.max(s.y1, t.y1)) || (st && hit(unitRect(R, t), st))) continue;
      p.storage.push(t);
      return p;
    }
  }
  return null;
}, { sized: false, tol: 0 });
add('cabinet through the roof', /the roof is only/, 'geometry', (R, p, d) => {
  for (const s of p.storage) {
    if (nearDormer(R, s.side, s.y0, s.y1)) continue;
    const h = H(R, O + s.depth) + d;
    if (h > STORE.reachTopStep.v) continue;
    s.height = h;
    return p;
  }
  return null;
});
add('cabinet through the gable wall', /must lie between y/, 'geometry', (R, p, d) => {
  const s = p.storage[p.storage.length - 1];
  if (!s) return null;
  const len = s.y1 - s.y0;
  s.y1 = box(R).y1 + d;
  s.y0 = s.y1 - len;
  return p;
});
add('cabinet on the stair opening', /stands on the stair opening/, 'geometry', (R, p, d) => {
  const st = stairRect(R), B = box(R);
  if (!st) return null;
  const left = st[0] + st[2] < R.width, side = left ? 'left' : 'right', depth = left ? st[0] + d - O : R.width - O - st[2] + d;
  for (const s of units(p, ['drawers', 'shelves'])) {
    const len = s.y1 - s.y0, y0 = Math.min(Math.max(st[1], B.y0), B.y1 - len);
    if (depth < PROJECT.minDepth || depth > PROJECT.maxDepth || nearDormer(R, side, y0, y0 + len) || H(R, O + depth) < s.height + 0.03) continue;
    Object.assign(s, { side, depth, y0, y1: y0 + len });
    return p;
  }
  return null;
}, { tol: 0 });

// cabinets: Neufert and project checks
add('cabinet out of reach', 'reach', 'Neufert p. 28 f. 17, 19', (R, p, d) => {
  for (const s of units(p, ['drawers', 'shelves'])) {
    if (nearDormer(R, s.side, s.y0, s.y1)) continue;
    const P = postureFor(s.height), x = X(R, P.head - d);
    if (x == null) continue;
    const depth = x - O - P.gap, height = Math.min(s.height, H(R, O + depth) - 0.03);
    if (depth < PROJECT.minDepth || depth > (s.use === 'shelves' ? STORE.hangingDepth.v : 0.9) || height < PROJECT.minHeight || postureFor(height).id !== P.id) continue;
    Object.assign(s, { depth, height });
    return p;
  }
  return null;
});
add('drawers too tall', 'drawer-height', 'Neufert p. 28 f. 19', (R, p, d) => {
  for (const s of units(p, ['drawers'])) {
    const h = WORK.floor.top + d;
    if (inBay(R, s) || nearDormer(R, s.side, s.y0, s.y1) || H(R, O + s.depth) < h + 0.03) continue;
    s.height = h;
    return p;
  }
  return null;
}, { also: 'reach: the taller unit is used kneeling' });
add('shelves too deep', 'shelf-depth', 'Neufert p. 159 f. 1', (R, p, d) => { const s = units(p, ['shelves'])[0]; if (!s) return null; s.depth = STORE.hangingDepth.v + d; return p; }, { also: 'front, reach: the front edge moves' });
add('drawers too deep', 'shelf-depth', 'project 0.90 m', (R, p, d) => { const s = units(p, ['drawers'])[0]; if (!s) return null; s.depth = 0.9 + d; return p; }, { also: 'front, reach' });
add('wardrobe too deep', 'wardrobe-depth', 'Neufert p. 159 f. 3', (R, p, d) => { const s = units(p, ['wardrobe'])[0]; if (!s) return null; s.depth = STORE.doubleDepth.v + d; return p; }, { also: 'front' });
add('wardrobe too low for coats', 'hang', 'Neufert p. 159 f. 2', (R, p, d) => { const s = units(p, ['wardrobe'])[0]; if (!s) return null; s.height = STORE.hangingHeight.v - d; return p; });
add('mattress too high', 'bed-height', 'project 0.60 m', (R, p, d) => {
  for (const s of units(p, ['bed'])) {
    const h = PROJECT.bedMaxHeight + d;
    if (nearDormer(R, s.side, s.y0, s.y1) || H(R, O + s.depth) < h + 0.03) continue;
    s.height = h;
    return p;
  }
  return null;
}, { also: 'bed-sit, bed-lie: less room above the mattress' });
add('bed too short', 'bed-size', 'Neufert p. 158 f. 3', (R, p, d) => { const s = units(p, ['bed'])[0]; if (!s) return null; s.y1 = s.y0 + BED.length.v - d; return p; });
add('no room to lie at the wall', 'bed-lie', 'Neufert p. 28 f. 23', (R, p, d) => {
  for (const s of units(p, ['bed'])) {
    const h = H(R, O) - BODY.lying.v + d;
    if (nearDormer(R, s.side, s.y0, s.y1) || h < PROJECT.minHeight || h > PROJECT.bedMaxHeight || H(R, O + s.depth) < h + 0.03) continue;
    s.height = h;
    return p;
  }
  return null;
}, { also: 'bed-sit' });
add('no room to sit up in bed', 'bed-sit', 'Neufert p. 28 f. 20', (R, p, d) => {
  for (const s of units(p, ['bed'])) {
    const h = H(R, O + s.depth / 2) - BODY.sittingMattress.v + d;
    if (nearDormer(R, s.side, s.y0, s.y1) || h < PROJECT.minHeight || h > PROJECT.bedMaxHeight || H(R, O + s.depth) < h + 0.03) continue;
    s.height = h;
    return p;
  }
  return null;
});
add('desk too short', 'desk-size', 'project 1.20 m', (R, p, d) => { const s = units(p, ['desk'])[0]; if (!s) return null; s.y1 = s.y0 + PROJECT.deskLength - d; return p; });
add('desk under too low a slope', 'desk-sit', 'Neufert p. 28 f. 12', (R, p, d) => {
  for (const s of units(p, ['desk'])) {
    const x = X(R, BODY.desk.v - d);
    if (x == null || nearDormer(R, s.side, s.y0, s.y1)) continue;
    const depth = x - O;
    if (depth < PROJECT.minDepth || depth > PROJECT.maxDepth) continue;
    s.depth = depth;
    return p;
  }
  return null;
});
add('floor before a cabinet on the stair opening', 'front', 'Neufert p. 28 f. 19', (R, p) => {
  const st = stairRect(R), B = box(R);
  if (!st) return null;
  const left = st[0] + st[2] < R.width, side = left ? 'left' : 'right', depth = left ? st[0] - 0.1 - O : R.width - O - st[2] - 0.1;
  const deepest = { drawers: 0.9, shelves: STORE.hangingDepth.v, wardrobe: STORE.doubleDepth.v, bed: PROJECT.maxDepth, desk: PROJECT.maxDepth };
  for (const s of p.storage) {
    const len = s.y1 - s.y0, y0 = Math.min(Math.max(st[1], B.y0), B.y1 - len), t = { ...s, side, depth, y0, y1: y0 + len };
    if (depth < Math.max(PROJECT.minDepth, s.use === 'bed' ? BED.single.v : 0) || depth > deepest[s.use] || nearDormer(R, side, y0, t.y1) || H(R, O + depth) < s.height + 0.03 || !freeOf(R, { storage: p.storage }, unitRect(R, t), s)) continue;
    Object.assign(s, t);
    return p;
  }
  return null;
}, { sized: false, tol: 0.03, also: 'reach: the cabinet moves' });
add('tall cabinet before the dormer window', 'dormer', 'Neufert p. 102 f. 7', (R, p, d) => {
  for (const s of [...units(p, ['shelves']), ...units(p, ['drawers'])]) {
    if (!inBay(R, s)) continue;
    s.height = LOFT_WINDOW.sill.v + d;
    return p;
  }
  return null;
}, { also: 'reach, drawer-height: a unit above 0.90 m is used kneeling' });

// the mezzanine
add('deck too low to walk under', 'below', 'Neufert p. 121 f. 2', (R, p, d) => {
  const m = p.mezzanine, h = STAIR.clearance.v + PROJECT.deckBuildUp - d;
  if (!m || h >= m.deckHeight) return null;
  m.deckHeight = h;
  return p;
}, { like: 'deck too low to walk under' });
add('deck too wide to crawl at its edge', 'edge', 'Neufert p. 28 f. 1', (R, p, d) => {
  const m = p.mezzanine;
  if (!m) return null;
  const x = X(R, m.deckHeight + BODY.crawling.v - d);
  if (x == null || x < box(R).x0 || x >= m.x0 || !deckClear(R, [x, m.y0, R.width - x, m.y1])) return null;
  Object.assign(m, { x0: x, x1: R.width - x });
  return p;
}, { like: 'deck too wide to crawl' });
add('deck too narrow', 'width', 'project 0.90 m', (R, p, d) => {
  const m = p.mezzanine;
  if (!m) return null;
  const c = (m.x0 + m.x1) / 2, w = PROJECT.minDeckWidth - d;
  Object.assign(m, { x0: c - w / 2, x1: c + w / 2 });
  return p;
}, { also: 'touch: a wide flight may stick out' });
add('deck off the ridge', 'centre', 'project 0.10 m', (R, p, d) => {
  const m = p.mezzanine, B = box(R), sh = PROJECT.centre + d;
  if (!m?.access || m.x1 + sh > B.x1) return null;
  const a = m.access, r = [m.x0 + sh, m.y0, m.x1 + sh, m.y1], ar = [a.x0 + sh, a.y0, a.x1 + sh, a.y1];
  if (!deckClear(R, r) || !freeOf(R, p, ar)) return null;
  Object.assign(m, { x0: r[0], x1: r[2] });
  Object.assign(a, { x0: ar[0], x1: ar[2] });
  return p;
}, { also: 'edge: one long edge moves down the slope' });
add('deck too high for its use', null, 'Neufert p. 28 f. 5, 18, 20; p. 158 f. 10', (R, p, d) => {
  const m = p.mezzanine;
  if (!m?.access) return null;
  const W2 = R.width / 2, [id, need, xr] = m.use === 'storage' ? ['kneel', BODY.kneeling.v, W2] : m.use === 'sleep' ? ['sit-up', BED.mattress.v + BODY.sittingMattress.v, W2] : ['sit-work', BODY.sittingChair.v, W2 - 0.4375];
  const q = raise(R, p, H(R, xr) - need + d);
  return q && { p: q, expect: id };
}, { also: 'arrive: where one can only kneel, one cannot step off standing; ladder-height above 3 m' });
add('deck too short for its use', null, 'Neufert p. 158 f. 3 (sleep); project 1.50 m (work)', (R, p, d) => {
  const m = p.mezzanine;
  if (!m || (m.use !== 'sleep' && m.use !== 'work')) return null;
  const L = (m.use === 'sleep' ? BED.length.v + WORK.floor.depth : 1.5) - d;
  if (m.y1 - m.y0 <= L) return null;
  if (accessAt(m) === 'y1') m.y0 = m.y1 - L; else m.y1 = m.y0 + L;
  return { p, expect: m.use === 'sleep' ? 'bed-fits' : 'desk-fits' };
});
add('deck through the roof', /goes through the roof/, 'geometry', (R, p, d) => {
  const m = p.mezzanine;
  if (!m) return null;
  const x = X(R, m.deckHeight - d);
  if (x == null || x < box(R).x0 || x >= m.x0 || !deckClear(R, [x, m.y0, R.width - x, m.y1])) return null;
  Object.assign(m, { x0: x, x1: R.width - x });
  return p;
});

// the way up
add('no way up', 'access', 'Neufert p. 121, 122', (R, p) => { if (!p.mezzanine?.access) return null; delete p.mezzanine.access; return p; }, { sized: false, tol: 0, like: 'no way up' });
add('flight stops short of the deck', 'touch', 'project', (R, p, d) => {
  const m = p.mezzanine, a = m?.access, at = m && accessAt(m), B = box(R);
  if (at !== 'y0' && at !== 'y1') return null;
  const sh = at === 'y0' ? -d : d, r = [a.x0, a.y0 + sh, a.x1, a.y1 + sh];
  if (r[1] < B.y0 || r[3] > B.y1 || !freeOf(R, p, r)) return null;
  Object.assign(a, { y0: r[1], y1: r[3] });
  return p;
}, { tol: 0.06, also: 'arrive, foot: read at the middle of the flight when it touches no edge' });
add('flight too short and steep', 'run', 'Neufert p. 121 f. 3; p. 122 f. 6-10', (R, p, d) => {
  const m = p.mezzanine, a = m?.access, at = m && accessAt(m);
  if (at !== 'y0' && at !== 'y1') return null;
  const run = ACCESS[a.type].run(m.deckHeight) - d;
  if (a.y1 - a.y0 <= run) return null;
  if (at === 'y0') a.y0 = a.y1 - run; else a.y1 = a.y0 + run;
  return p;
}, { like: 'flight too short' });
add('flight too narrow', 'wide', 'Neufert p. 121 f. 3; p. 122 f. 6-10', (R, p, d) => {
  const a = p.mezzanine?.access;
  if (!a) return null;
  const c = (a.x0 + a.x1) / 2, w = ACCESS[a.type].width - d;
  if (a.x1 - a.x0 <= w) return null;
  Object.assign(a, { x0: c - w / 2, x1: c + w / 2 });
  return p;
});
add('loft ladder to a deck above 3 m', 'ladder-height', 'Neufert p. 122 f. 6', (R, p, d) => {
  const m = p.mezzanine, a = m?.access;
  if (!a) return null;
  const c = (a.x0 + a.x1) / 2, w = Math.max(a.x1 - a.x0, ACCESS.ladder.width);
  Object.assign(a, { type: 'ladder', x0: c - w / 2, x1: c + w / 2 });
  return raise(R, p, LADDER_MAX + d);
}, { also: 'arrive, kneel, sit-up, sit-work: the deck is raised' });
add('no floor before the first step', 'landing', 'project 0.65 m (Neufert p. 29: 0.625)', (R, p, d) => {
  const m = p.mezzanine, a = m?.access, at = m && accessAt(m), B = box(R);
  if (at !== 'y0' && at !== 'y1') return null;
  const sh = at === 'y0' ? B.y0 + PROJECT.landing - d - a.y0 : B.y1 - PROJECT.landing + d - a.y1;
  const r = [m.x0, m.y0 + sh, m.x1, m.y1 + sh], ar = [a.x0, a.y0 + sh, a.x1, a.y1 + sh];
  if (r[1] < B.y0 || r[3] > B.y1 || !deckClear(R, r) || !freeOf(R, p, ar)) return null;
  Object.assign(m, { y0: r[1], y1: r[3] });
  Object.assign(a, { y0: ar[1], y1: ar[3] });
  return p;
});
add('deck too high to step off upright', 'arrive', 'Neufert p. 121 f. 3; p. 122 f. 6-10; p. 28', (R, p, d) => {
  const m = p.mezzanine, a = m?.access, at = m && accessAt(m);
  if (at !== 'y0' && at !== 'y1') return null;
  const A = ACCESS[a.type], W2 = R.width / 2, need = m.use === 'storage' ? BODY.kneeling.v : m.use === 'sleep' ? BED.mattress.v + BODY.sittingMattress.v : BODY.sittingChair.v;
  const h = H(R, (a.x0 + a.x1) / 2) - A.arrive + d;
  if (h <= m.deckHeight || H(R, m.use === 'work' ? W2 - 0.4375 : W2) - h < need + 0.03 || (a.type === 'ladder' && h > LADDER_MAX)) return null; // the use or the ladder would fail first
  return raise(R, p, h);
});
add('flight from the long side into the low eaves', 'foot', 'Neufert p. 121 f. 2', (R, p, d) => {
  const m = p.mezzanine, a = m?.access;
  if (!a) return null;
  const A = ACCESS[a.type], x = X(R, STAIR.clearance.v - d), w = Math.max(A.width, Math.min(a.x1 - a.x0, a.y1 - a.y0)), cy = (m.y0 + m.y1) / 2;
  if (x == null || x < box(R).x0 || m.x0 - x < A.run(m.deckHeight)) return null;
  const r = [x, cy - w / 2, m.x0, cy + w / 2];
  if (!freeOf(R, p, r) || R.dormers.some((q) => hit(dormerRect(R, q), [x - 0.7, r[1], m.x0, r[3]]))) return null;
  Object.assign(a, { x0: r[0], x1: r[2], y0: r[1], y1: r[3] });
  return p;
}, { also: 'arrive: one steps off at the long edge, where the roof is low; landing' });
add('flight under the deck', /stands under the deck/, 'geometry', (R, p, d) => {
  const m = p.mezzanine, a = m?.access, at = m && accessAt(m);
  if (at !== 'y0' && at !== 'y1') return null;
  const sh = at === 'y0' ? d : -d;
  Object.assign(a, { y0: a.y0 + sh, y1: a.y1 + sh });
  return p;
}, { tol: 0.03 });

// What the checker should say for each size, from its tolerances (T = 2 cm on every measure, 3 cm on overlaps of floor strips and decks, 6 cm on the flight touching the deck,
// none on cabinets overlapping each other or the stair opening). Written on 19 Dec 2026 before the first run.
const predictFor = (c, d) => (d > c.tol + 1e-9 ? 1 : 0);
const PREDICT = {
  written: '19 Dec 2026, before the first run',
  rule: 'a fault larger than the slack of its check is named by that check on every roof (DR 1.00); a fault within the slack passes on every roof (DR 0.00), by design',
  mirror: 'mirroring the attic left to right or end to end changes no verdict, on correct and on faulty answers',
  order: 'reversing the list of cabinets changes no verdict',
  heights: 'the second height function agrees with the engine to 1e-9 m away from dormers',
  added: 'after a first run on 200 roofs: the classes arrive and foot, and every use in the class front; their predictions were written before they ran. No other prediction was changed.',
};

// ---------------------------------------------------------------- the three changes that must not change a verdict

function mirrorX(room, p) {
  const W = room.width, r = copy(room), q = copy(p);
  r.dormers = (r.dormers || []).map((d) => ({ ...d, side: d.side === 'left' ? 'right' : 'left' }));
  if (r.stair) r.stair.x = W - r.stair.x - r.stair.w;
  q.storage = (q.storage || []).map((s) => ({ ...s, side: s.side === 'left' ? 'right' : 'left' }));
  for (const o of [q.mezzanine, q.mezzanine?.access]) if (o) [o.x0, o.x1] = [W - o.x1, W - o.x0];
  return [r, q];
}
function mirrorY(room, p) {
  const D = room.depth, r = copy(room), q = copy(p);
  r.dormers = (r.dormers || []).map((d) => ({ ...d, center: D - d.center }));
  if (r.stair) r.stair.y = D - r.stair.y - r.stair.d;
  q.storage = (q.storage || []).map((s) => ({ ...s, y0: D - s.y1, y1: D - s.y0 }));
  for (const o of [q.mezzanine, q.mezzanine?.access]) if (o) [o.y0, o.y1] = [D - o.y1, D - o.y0];
  return [r, q];
}
const reorder = (room, p) => { const q = copy(p); q.storage = [...(q.storage || [])].reverse(); return [room, q]; };
const RELATIONS = { 'mirror left-right': mirrorX, 'mirror end-end': mirrorY, 'cabinets reversed': reorder };
const relRow = () => Object.fromEntries(Object.keys(RELATIONS).map((k) => [k, { tried: 0, verdictChanged: 0, detailsChanged: 0, examples: [] }]));
function relate(b, task, before, after, expect) {
  b.tried++;
  const v = verdict(before, expect) !== verdict(after, expect), dd = sig(before) !== sig(after);
  b.verdictChanged += v ? 1 : 0; b.detailsChanged += dd ? 1 : 0;
  if ((v || dd) && b.examples.length < 4) b.examples.push({ task, verdict: v, before: sig(before), after: sig(after) });
}

// ---------------------------------------------------------------- run

const KINDS = [[/overlaps storage/, 'overlap'], [/the roof is only/, 'through roof'], [/must lie between y/, 'past gable'], [/stair opening/, 'stair opening'], [/goes through the roof/, 'deck through roof'], [/under the deck/, 'under deck'], [/outer wall/, 'outer wall'], [/stands outside the room/, 'outside'], [/at most \d+ units/, 'too many'], [/m long, at least/, 'too short'], [/depth must be/, 'size range'], [/needs /, 'malformed']];
const kind = (e) => (KINDS.find(([re]) => re.test(e)) || [null, 'other'])[1];
const failedOf = (c) => [...c.errors.map((e) => `gate: ${kind(e)}`), ...c.checks.filter((k) => !k.pass).map((k) => k.id)];
const named = (c, expect) => (expect instanceof RegExp ? c.errors.some((e) => expect.test(e)) : c.checks.some((k) => !k.pass && k.id === expect));
const sig = (c) => `${c.ok}|${c.gate}|${failedOf(c).sort().join(',')}`; // the details: every failed check
const verdict = (c, expect) => `${c.ok}|${c.gate}|${expect ? named(c, expect) : ''}`; // the verdict: accepted, built, and named by the right check
const label = (e) => (e instanceof RegExp ? `gate: ${e.source}` : e);

const tasks = fs.readFileSync(path.join(OUT, 'tasks.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((t) => t.set === 'test');
const TEST = Number.isFinite(LIMIT) ? tasks.slice(0, LIMIT) : tasks;
const rows = new Map(), base = { roofs: 0, correct: 0, relations: relRow() };
const heights = { points: 0, maxDiff: 0, where: null };
const t0 = Date.now();

const rowOf = (c, expect) => {
  const key = `${c.id}|${label(expect)}`;
  if (!rows.has(key)) rows.set(key, { class: c.id, expect: label(expect), source: c.source, like: c.like, slack: c.tol, sized: c.sized, alsoExpected: c.also, sizes: {}, collateral: {}, missed: [], wrongReason: [], relations: relRow() });
  return rows.get(key);
};

TEST.forEach((t, i) => {
  const R = sanitizeRoom(t.room);
  base.roofs++;
  // the second height function against the engine, away from dormers
  for (let x = O; x <= R.width - O + 1e-9; x += 0.1) for (let y = O; y <= R.depth - O + 1e-9; y += 0.25) {
    if (R.dormers.some((d) => { const r = dormerRect(R, d); return x >= r[0] - 0.01 && x <= r[2] + 0.01 && y >= r[1] - 0.01 && y <= r[3] + 0.01; })) continue;
    const diff = Math.abs(H(R, x) - roofHeight(R, x, y));
    heights.points++;
    if (diff > heights.maxDiff) Object.assign(heights, { maxDiff: diff, where: { task: t.task, x: +x.toFixed(2), y: +y.toFixed(2) } });
  }
  const c0 = checkCreativeNeufert(t.room, t.solution);
  if (!c0.ok) return;
  base.correct++;
  for (const [name, f] of Object.entries(RELATIONS)) { const [r, q] = f(t.room, t.solution); relate(base.relations[name], t.task, c0, checkCreativeNeufert(r, q), null); }
  for (const cls of C) for (const d of cls.sized ? (i < SWEEP_N ? SIZES : [DELTA]) : [DELTA]) {
    const res = cls.plant(R, copy(t.solution), d, t);
    if (!res) continue;
    const p = res.p || res, expect = res.expect || cls.expect, row = rowOf(cls, expect), c = checkCreativeNeufert(t.room, p);
    const z = (row.sizes[d] ||= { planted: 0, noticed: 0, named: 0, predicted: predictFor(cls, d) });
    const nm = named(c, expect);
    z.planted++; z.noticed += c.ok ? 0 : 1; z.named += nm ? 1 : 0;
    if (d !== DELTA) continue;
    for (const f of failedOf(c)) if (f !== expect) row.collateral[f] = (row.collateral[f] || 0) + 1;
    if (c.ok && row.missed.length < 5) row.missed.push(t.task);
    if (!c.ok && !nm && row.wrongReason.length < 5) row.wrongReason.push({ task: t.task, failed: failedOf(c) });
    if (i < SWEEP_N) for (const [name, f] of Object.entries(RELATIONS)) { const [r, q] = f(t.room, p); relate(row.relations[name], t.task, c, checkCreativeNeufert(r, q), expect); }
  }
  if ((i + 1) % 1000 === 0) console.log(`${i + 1} roofs, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
});

const pc = (a, b) => (b ? +(a / b).toFixed(4) : null);
const out = {
  made: new Date().toISOString(), roofs: base.roofs, correctBase: base.correct, faultSize: DELTA, sizesOnFirst: Math.min(SWEEP_N, base.roofs), predict: PREDICT,
  heights: { ...heights, maxDiff: +heights.maxDiff.toExponential(2) },
  baseRelations: base.relations,
  classes: [...rows.values()].map((r) => ({
    ...r,
    planted: r.sizes[DELTA]?.planted || 0, DRnoticed: pc(r.sizes[DELTA]?.noticed, r.sizes[DELTA]?.planted), DRnamed: pc(r.sizes[DELTA]?.named, r.sizes[DELTA]?.planted), predicted: r.sizes[DELTA]?.predicted,
    sizes: Object.fromEntries(Object.entries(r.sizes).sort(([a], [b]) => a - b).map(([d, z]) => [d, { ...z, DRnamed: pc(z.named, z.planted) }])),
    collateral: Object.fromEntries(Object.entries(r.collateral).sort((a, b) => b[1] - a[1])),
  })),
  notPlanted: [...new Set(['bed-size', 'bed-height', 'bed-sit', 'bed-lie', 'desk-size', 'desk-sit', 'reach', 'hang', 'wardrobe-depth', 'shelf-depth', 'drawer-height', 'front', 'dormer', 'below', 'centre', 'edge', 'width', 'kneel', 'sit-up', 'bed-fits', 'sit-work', 'desk-fits', 'access', 'touch', 'run', 'wide', 'ladder-height', 'arrive', 'foot', 'landing'])].filter((id) => ![...rows.values()].some((r) => r.expect === id && r.sizes[DELTA]?.planted)),
  seconds: Math.round((Date.now() - t0) / 1000),
};
out.predictions = { cells: 0, held: 0, failed: [] };
for (const r of out.classes) for (const [d, z] of Object.entries(r.sizes)) {
  const ok = z.predicted ? z.DRnamed >= 0.999 : z.DRnamed <= 0.001;
  out.predictions.cells++; out.predictions.held += ok ? 1 : 0;
  if (!ok) out.predictions.failed.push({ class: r.class, expect: r.expect, size: +d, predicted: z.predicted, DRnamed: z.DRnamed, planted: z.planted });
}
fs.writeFileSync(path.join(OUT, 'planted_faults.json'), JSON.stringify(out, null, 1));

console.log(`\n${out.roofs} held-out roofs, ${out.correctBase} correct solver answers; second height function: largest difference ${out.heights.maxDiff} m over ${out.heights.points} points`);
for (const [k, b] of Object.entries(out.baseRelations)) console.log(`correct answers, ${k}: ${b.verdictChanged} verdicts and ${b.detailsChanged} details changed of ${b.tried}`);
console.log(`\n${'class'.padEnd(44)}${'expected check'.padEnd(26)}${'planted'.padStart(8)}${'noticed'.padStart(9)}${'named'.padStart(8)}${'pred.'.padStart(7)}  sizes 1/3/5/10 cm named   verdicts (details) changed: mirror x / mirror y / order`);
for (const r of out.classes) {
  const sz = SIZES.map((d) => (r.sizes[d] ? r.sizes[d].DRnamed.toFixed(2) : '  - ')).join(' ');
  const rel = Object.values(r.relations).map((b) => `${b.verdictChanged}(${b.detailsChanged})`).join('/');
  console.log(`${r.class.slice(0, 43).padEnd(44)}${r.expect.slice(0, 25).padEnd(26)}${String(r.planted).padStart(8)}${(r.DRnoticed ?? 0).toFixed(3).padStart(9)}${(r.DRnamed ?? 0).toFixed(3).padStart(8)}${String(r.predicted).padStart(7)}  ${sz.padEnd(24)} ${rel}`);
}
console.log(`\npredictions held in ${out.predictions.held} of ${out.predictions.cells} class x size cells; failed: ${JSON.stringify(out.predictions.failed)}`);
console.log(`\nchecks with no planted fault: ${out.notPlanted.join(', ') || 'none'}\n${out.seconds} s -> ${path.join(OUT, 'planted_faults.json')}`);
