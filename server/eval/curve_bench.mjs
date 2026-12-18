//   node server/eval/curve_bench.mjs [results.json]       polygons with free angles and curved outlines: 10 shapes x 2 roofs x 2 briefs, about 8 minutes, no model or network
//   PW_ROOT=<older checkout> node server/eval/curve_bench.mjs before.json        the same cases on another engine, for example the commit before curves (4e01b2b)
// Results of 18 Dec 2026: docs/report/data/outlines_before.json (4e01b2b) and outlines_after.json (with shared/curves.js).
// The outline comes as exact points to the centimetre, the way an API call or a survey gives it, not snapped to the sketcher's 50 cm grid: curves as many short edges (3 cm off the curve at most),
// one round plan as dense survey points (1 cm). Each plan is judged by outline_bench.mjs's own geometry check against the outline it was planned on, and that outline must lie inside the real curve
// (2 cm at most outside it). lost: the share of the real floor the planned outline leaves out.
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { truth, ROOFS, BRIEFS } from './outline_bench.mjs';
const ROOT = process.env.PW_ROOT || fileURLToPath(new URL('../../', import.meta.url));
const load = (p) => import(pathToFileURL(`${ROOT}/${p}`).href);
const { runFixed } = await load('server/pitchwise.js');
const { sceneOf } = await load('shared/planScene.js');

const PI = Math.PI;
/** The points of an arc around (cx, cy) from a0 to a1, at most tol off the curve (chords, on the circle). */
const arc = (cx, cy, r, a0, a1, tol) => { const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (2 * Math.acos(Math.max(-1, 1 - tol / r))))); return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }); };
const draw = (path, tol) => { const p = path.flatMap((q) => (Array.isArray(q) ? [q] : arc(...q.arc, tol))); return p.filter((q, i) => { const o = p[(i + p.length - 1) % p.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 1e-3; }); };
export const SHAPES = {
  'hexagon, free angles': ['polygon', (W, D) => [[0, 1.35], [2.65, 0], [W - 0.4, 0], [W, D * 0.42], [W - 0.9, D], [0.7, D - 0.35]]],
  'trapezoid, 72° gable': ['polygon', (W, D) => [[0, 0], [W, 0], [W - D / Math.tan((72 * PI) / 180), D], [0, D]]],
  'pentagon, 30° wall': ['polygon', (W, D) => [[0, 0], [W, 0], [W, D - 2.2], [W - 2.2 / Math.tan((30 * PI) / 180), D], [0, D]]],
  'rounded corners, r 2.5 m': ['curve', (W, D) => [{ arc: [2.5, 2.5, 2.5, PI, 1.5 * PI] }, { arc: [W - 2.5, 2.5, 2.5, 1.5 * PI, 2 * PI] }, { arc: [W - 2.5, D - 2.5, 2.5, 0, 0.5 * PI] }, { arc: [2.5, D - 2.5, 2.5, 0.5 * PI, PI] }]],
  'apse, round gable end': ['curve', (W, D) => [[0, 0], [W, 0], { arc: [W / 2, D - W / 2, W / 2, 0, PI] }]],
  'bowed long wall, 1.2 m': ['curve', (W, D) => { const s = 1.2, R = (D * D / 4 + s * s) / (2 * s), a = Math.asin(D / 2 / R); return [[0, 0], [W - s, 0], { arc: [W - R, D / 2, R, -a, a] }, [W - s, D], [0, D]]; }],
  'quarter circle': ['curve', (W, D) => [[0, 0], { arc: [0, 0, Math.min(W, D), 0, PI / 2] }]],
  'round, d 10 m': ['curve', () => [{ arc: [5, 5, 5, 0, 2 * PI] }]],
  'concave bite, r 2.5 m': ['curve', (W, D) => [[0, 0], [W, 0], { arc: [W, D / 2, 2.5, 1.5 * PI, 0.5 * PI] }, [W, D], [0, D]]],
  'round, survey points': ['curve', () => [{ arc: [5, 5, 5, 0, 2 * PI] }], 0.01],
};
const TOL = 0.03; // a curve drawn as points: each chord at most 3 cm off the curve

/** Exact points as an API call gives them: shifted to the origin, centimetres, no grid. */
const boundaryOf = (p) => { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), shift = [x0, y0]; const pts = p.map(([x, y]) => ({ x: +(x - x0).toFixed(3), y: +(y - y0).toFixed(3) })); const w = Math.max(...pts.map((q) => q.x)), d = Math.max(...pts.map((q) => q.y)); let a = 0; pts.forEach((q, i) => { const r = pts[(i + 1) % pts.length]; a += q.x * r.y - r.x * q.y; }); return { points: pts, width: +w.toFixed(2), depth: +d.toFixed(2), area: +Math.abs(a / 2).toFixed(2), isRect: false, shift }; };
const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const dSeg = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); };
const areaOf = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);
/** How far (m) the planned outline reaches outside the real one at most. */
const outside = (plan, given) => { let m = 0; plan.forEach((a, i) => { const b = plan[(i + 1) % plan.length]; for (let t = 0; t <= 1; t += 0.05) { const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; if (!inside(x, y, given)) m = Math.max(m, Math.min(...given.map((c, k) => dSeg(x, y, c, given[(k + 1) % given.length])))); } }); return m; };

const out = [];
for (const [rn, room] of Object.entries(ROOFS)) for (const [sn, [group, f, tol]] of Object.entries(SHAPES)) for (const brief of BRIEFS) {
  const raw = f(room.width, room.depth), pts = group === 'curve' ? draw(raw, tol || TOL) : raw, { shift, ...b } = boundaryOf(pts), given = b.points.map((q) => [q.x, q.y]), t0 = Date.now();
  const real = (group === 'curve' ? draw(raw, 0.002) : raw).map(([x, y]) => [x - shift[0], y - shift[1]]); // the curve itself, 2 mm chords
  const r = runFixed(brief, { ...room, width: b.width, depth: b.depth }, { boundary: b, keepSession: true }), s = r.session, ms = Date.now() - t0;
  const base = { group, shape: sn, roof: rn, brief, ms, given: given.length };
  if (!s.plans.length) { out.push({ ...base, bad: ['no plan'] }); console.log(`${rn.padEnd(9)} ${sn.padEnd(26)} ${brief.slice(0, 11)} ${String(ms).padStart(6)} ms NO PLAN`); continue; }
  const planned = s.room.outline || given, items = s.furnished[0]?.items || [], t = truth(s.room, planned.map(([x, y]) => ({ x, y })), s.plans[0], items), w = s.watches[0];
  const off = outside(planned, real), bad = [...t.bad, ...(off > 0.02 ? ['outside the real wall'] : []), ...(s.room.outline ? [] : ['planned as a rectangle'])];
  const c = { ...base, used: s.room.outline ? s.room.outline.length : 0, ok: w.ok, grade: w.grade, score: Math.round(w.compositeScore * 100), missing: w.metrics.missingRooms, fit: [w.metrics.furniturePassed, w.metrics.furnitureTotal], covered: +t.covered.toFixed(3), outside: +off.toFixed(3), lost: +(100 * (1 - areaOf(planned) / areaOf(real))).toFixed(1), windows: (s.room.windows || []).length, blockers: w.blockers || [], bad };
  c.scene = sceneOf(s.room, s.plans[0], items);
  out.push(c);
  console.log(`${rn.padEnd(9)} ${sn.padEnd(26)} ${brief.slice(0, 11)} ${String(ms).padStart(6)} ms pts ${String(c.given).padStart(3)} > ${String(c.used).padStart(2)} ${c.grade} miss ${c.missing} fit ${c.fit.join('/')} win ${c.windows} lost ${c.lost}% ${bad.join(', ') || 'clean'}`);
}
const k = (g) => out.filter((o) => o.group === g), clean = (l) => l.filter((o) => !o.bad.length).length;
console.log(`\npolygons clean ${clean(k('polygon'))} of ${k('polygon').length}, curves clean ${clean(k('curve'))} of ${k('curve').length}, no plan ${out.filter((o) => o.bad.includes('no plan')).length}`);
fs.writeFileSync(process.argv[2] || fileURLToPath(new URL('curve_bench_results.json', import.meta.url)), JSON.stringify({ engine: process.env.PW_ROOT ? 'PW_ROOT' : 'this checkout', date: new Date().toISOString().slice(0, 10), tol: TOL, cases: out }));
