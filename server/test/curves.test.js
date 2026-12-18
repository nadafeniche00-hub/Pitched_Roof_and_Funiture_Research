// Curved outlines: facets on the floor's side of the curve, dense points reduced to them, nothing changes for sketches with right or 45° corners.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arcFacets, drawsCurve, facetPath, simplifyOutline, SAG } from '../../shared/curves.js';
import { cleanOutline } from '../../shared/outline.js';
import { boundaryFromPath, normalizeBoundary } from '../../shared/boundary.js';
import { runFixed } from '../pitchwise.js';

const PI = Math.PI;
const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const dSeg = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); };
/** How far the outline p reaches outside the outline truth at most, in m. */
const reachOut = (p, truth) => { let m = 0; p.forEach((a, i) => { const b = p[(i + 1) % p.length]; for (let t = 0; t <= 1; t += 0.05) { const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; if (!inside(x, y, truth)) m = Math.max(m, Math.min(...truth.map((c, k) => dSeg(x, y, c, truth[(k + 1) % truth.length])))); } }); return m; };
const edgeMin = (p) => Math.min(...p.map((a, i) => Math.hypot(p[(i + 1) % p.length][0] - a[0], p[(i + 1) % p.length][1] - a[1])));
const fine = (path) => facetPath(path, { sag: 0.001 });

test('a convex arc becomes chords: corners on the curve, the middle of each within SAG of it', () => {
  const f = arcFacets(5, 5, 5, 0, PI);
  assert.ok(f.length >= 6 && f.length <= 9, `${f.length} points`);
  for (const [x, y] of f) assert.ok(Math.abs(Math.hypot(x - 5, y - 5) - 5) < 0.002);
  for (let i = 0; i + 1 < f.length; i++) { const m = [(f[i][0] + f[i + 1][0]) / 2, (f[i][1] + f[i + 1][1]) / 2]; assert.ok(5 - Math.hypot(m[0] - 5, m[1] - 5) <= SAG + 1e-3); }
});

test('facets never reach past the curve, convex or concave, and are long enough for a window', () => {
  const shapes = {
    round: [{ arc: [5, 5, 5, 0, 2 * PI] }],
    apse: [[0, 0], [8, 0], { arc: [4, 6, 4, 0, PI] }],
    'concave bite': [[0, 0], [10, 0], { arc: [10, 6, 2.5, 1.5 * PI, 0.5 * PI] }, [10, 12], [0, 12]],
  };
  for (const [name, path] of Object.entries(shapes)) {
    const f = facetPath(path), t = fine(path);
    assert.ok(reachOut(f, t) < 0.01, `${name}: ${reachOut(f, t)} m outside`);
    assert.ok(edgeMin(f) > 0.8, `${name}: shortest facet ${edgeMin(f)}`);
  }
});

test('a curve given as many points is reduced to facets inside it; more than 40 points is no longer a silent rectangle', () => {
  const t = fine([{ arc: [5, 5, 5, 0, 2 * PI] }]);
  assert.ok(t.length > 100 && drawsCurve(t));
  const s = simplifyOutline(t);
  assert.ok(s.length <= 40 && s.length >= 10, `${s.length} facets`);
  assert.ok(reachOut(s, t) < 0.01);
  const o = cleanOutline(t, 10, 10);
  assert.ok(o && o.length === s.length, 'the engine keeps the round outline');
  const bite = fine([[0, 0], [10, 0], { arc: [10, 6, 2.5, 1.5 * PI, 0.5 * PI] }, [10, 12], [0, 12]]);
  assert.ok(reachOut(simplifyOutline(bite), bite) < 0.01, 'a concave curve: the facets stay on the floor side');
});

test('sketches with right or 45° corners are not curves and stay as they are', () => {
  const L = [[0, 0], [8, 0], [8, 5.5], [4.5, 5.5], [4.5, 10], [0, 10]], cut = [[0, 0], [8, 0], [8, 7], [5, 10], [0, 10]];
  assert.equal(drawsCurve(L), false);
  assert.equal(drawsCurve(cut), false);
  assert.deepEqual(cleanOutline(L, 8, 10), L);
  assert.deepEqual(normalizeBoundary([{ x: 1.1, y: 2.2 }, { x: 9.2, y: 2.1 }, { x: 9.1, y: 12.2 }, { x: 1.0, y: 12.1 }]).points, [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 10 }, { x: 0, y: 10 }]);
});

test('measured points keep their centimetres with grid 0.01; arcs come in as a path', () => {
  const b = normalizeBoundary([{ x: 0.37, y: 1.21 }, { x: 9.12, y: 1.21 }, { x: 9.12, y: 11.4 }, { x: 0.37, y: 11.4 }], { grid: 0.01 });
  assert.deepEqual([b.width, b.depth], [8.75, 10.19]);
  const r = boundaryFromPath([{ arc: [5, 5, 5, 0, 2 * PI] }]);
  assert.ok(r && !r.isRect && r.points.length >= 10 && r.width <= 10 && r.depth <= 10);
});

test('a quarter-circle attic gets a plan with windows on its curved wall', () => {
  const room = { width: 8, depth: 8, kneeWall: 1, pitch: 45, maxHeight: 5.5, dormers: [], stair: { x: 1, y: 1, w: 0.9, d: 2.4 }, windows: [{ wall: 'N', pos: 2, width: 1.2 }, { wall: 'S', pos: 3, width: 1.2 }, { wall: 'E', pos: 3, width: 1.2 }] };
  const pts = [[0, 0], ...fine([[0, 0], { arc: [0, 0, 8, 0, PI / 2] }]).slice(1)].map(([x, y]) => ({ x: +x.toFixed(3), y: +y.toFixed(3) }));
  const { session: s } = runFixed('Two bedrooms, a study and a bathroom', room, { boundary: { points: pts, width: 8, depth: 8, isRect: false }, keepSession: true });
  assert.ok(s.plans.length, 'a plan');
  assert.ok(s.room.outline.length < 20, `${s.room.outline.length} facets`);
  assert.ok(s.room.windows.some((w) => w.line), 'a window in the curved wall');
});
