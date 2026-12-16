// Attics that are not a rectangle: L, T, U, recess, cut corner. The outline is part of the roof storey, so rooms, doors, windows, furniture and storage are all measured against its walls.
// The checks here do not use shared/outline.js for the verdict: a point-in-polygon test and a distance to the drawn edges, sampled on a grid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { itemRects, sanitizeRoom, wallOpening } from '../../shared/engine.js';
import { defOf } from '../../shared/params.js';
import { normalizeBoundary } from '../../shared/boundary.js';
import { cleanOutline, dropLegs, floorArea, outlineOf, roomFits, shapeOf, trimRect } from '../../shared/outline.js';
import { fitOutline } from '../../shared/outlineFit.js';
import { planRoom } from '../../shared/plans.js';
import { disproved, sceneOf } from '../../shared/planScene.js';
import { runFixed, runQuick } from '../pitchwise.js';

const P = (...a) => a.map(([x, y]) => ({ x, y }));
const ROOF = { width: 8, depth: 10, kneeWall: 1, pitch: 45, maxHeight: 5.5, dormers: [], stair: { x: 3.55, y: 0.5, w: 0.9, d: 2.4 }, windows: [{ wall: 'N', pos: 2, width: 1.2 }, { wall: 'S', pos: 3, width: 1.2 }, { wall: 'S', pos: 6, width: 1.2 }] };
const SHAPES = {
  L: P([0, 0], [8, 0], [8, 5.5], [4.5, 5.5], [4.5, 10], [0, 10]),
  T: P([0, 0], [8, 0], [8, 5], [6, 5], [6, 10], [2, 10], [2, 5], [0, 5]),
  recess: P([0, 0], [8, 0], [8, 10], [0, 10], [0, 6.5], [1.5, 6.5], [1.5, 3.5], [0, 3.5]),
  'cut corner': P([0, 0], [8, 0], [8, 7], [5, 10], [0, 10]),
  'slanted gable': P([0, 0], [8, 0], [8, 7.5], [0, 10]),
};
const L = [[0, 0], [8, 0], [8, 5.5], [4.5, 5.5], [4.5, 10], [0, 10]];

const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].y > y) !== (p[j].y > y) && x < ((p[j].x - p[i].x) * (y - p[i].y)) / (p[j].y - p[i].y) + p[i].x) c = !c; return c; };
const toWall = (x, y, p) => Math.min(...p.map((a, i) => { const b = p[(i + 1) % p.length], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - a.x - t * dx, y - a.y - t * dy); }));

test('an outline: the full rectangle and a crossed one are none, the direction does not matter', () => {
  assert.equal(cleanOutline([[0, 0], [8, 0], [8, 10], [0, 10]], 8, 10), null);
  assert.equal(cleanOutline([[0, 0], [8, 8], [8, 0], [0, 8]], 8, 8), null);
  assert.equal(cleanOutline([[0, 0], [9, 0], [9, 5], [0, 5]], 8, 10), null, 'outside the storey');
  assert.deepEqual(new Set(cleanOutline([...L].reverse(), 8, 10).map(String)), new Set(L.map(String)));
  assert.deepEqual(outlineOf({ outline: L }).edges.map((e) => e.wall).join(''), 'NESESW');
  assert.equal(outlineOf({}), null);
});

test('rooms on an outline: cut to it, L-shaped around a recess, never in two pieces', () => {
  const o = outlineOf({ outline: L });
  assert.ok(Math.abs(floorArea(o, [0, 0, 8, 10]) - 64.25) < 1e-6);
  assert.deepEqual(trimRect(o, [5, 3, 8, 10]), [5, 3, 8, 5.5], 'the part without floor goes');
  assert.ok(roomFits(o, [0, 5.5, 4.5, 10]));
  assert.ok(roomFits(o, [2, 2, 6.5, 7.5]), 'an L-shaped room with wide arms');
  assert.ok(!roomFits(o, [0, 4.6, 8, 10]), 'an arm of 0.9 m is no room');
  assert.ok(!roomFits(o, [5, 6, 8, 10]), 'no floor there');
  const u = outlineOf({ outline: [[0, 0], [8, 0], [8, 10], [5, 10], [5, 6], [3, 6], [3, 10], [0, 10]] });
  assert.equal(shapeOf(u, [0, 6, 8, 10]).whole, false, 'two wings without a link are two rooms');
});

test('a leg too narrow for anything between its walls stays empty, and the note says so', () => {
  const p = [[0, 0], [10, 0], [10, 11], [9, 11], [9, 8], [0, 8]], { outline, cut } = dropLegs(p, 10, 11);
  assert.deepEqual(cut, [{ clear: 0.27, area: 3 }]);
  assert.ok(Math.max(...outline.map((q) => q[1])) === 8);
  assert.equal(dropLegs(L, 8, 10).cut.length, 0);
  const { notes } = fitOutline(sanitizeRoom({ ...ROOF, width: 10, depth: 11 }), normalizeBoundary(p.map(([x, y]) => ({ x, y }))));
  assert.ok(notes.some((n) => /only 0\.27 m wide/.test(n)), notes.join(' '));
});

test('the roof storey on an outline: windows, dormers and the stair go where a wall or floor is, each with a sentence', () => {
  const room = sanitizeRoom({ ...ROOF, dormers: [{ side: 'right', center: 8 }], stair: { x: 6, y: 7, w: 0.9, d: 2.4 } }), b = normalizeBoundary(SHAPES.L), { room: r, notes } = fitOutline(room, b);
  for (const w of r.windows) { const q = wallOpening(r, w); for (const [x, y] of q.slice(0, 2)) assert.ok(toWall(x, y, b.points) < 0.02, 'the window is in an outer wall'); }
  assert.equal(r.windows.length, 3);
  assert.ok(notes.some((n) => /dormer moved/i.test(n)) && notes.some((n) => /stair moved/i.test(n)) && notes.some((n) => /window .* moved/i.test(n)), notes.join(' '));
  assert.ok(inside(r.stair.x + r.stair.w, r.stair.y + r.stair.d, b.points));
  assert.equal(fitOutline(r, b).room, r, 'a room that has its outline stays as it is');
  assert.equal(fitOutline(room, { ...b, isRect: true }).room, room, 'a rectangle changes nothing');
  assert.deepEqual(sanitizeRoom(r).outline, r.outline);
});

for (const [name, pts] of Object.entries(SHAPES)) test(`a plan on an outline holds against the drawn walls: ${name}`, () => {
  const b = normalizeBoundary(pts), { session: s } = runFixed('Two bedrooms, a study and a bathroom', ROOF, { boundary: b, keepSession: true }), plan = s.plans[0], w = s.watches[0], p = b.points;
  assert.ok(w.ok, w.blockers.join('; '));
  assert.equal(plan.rooms.length, 5);
  // every bit of floor is in exactly one room
  let floor = 0, held = 0, twice = 0;
  for (let x = 0.05; x < b.width; x += 0.1) for (let y = 0.05; y < b.depth; y += 0.1) if (inside(x, y, p)) { const n = plan.rooms.filter(({ rect: r }) => x > r[0] && x < r[2] && y > r[1] && y < r[3]).length; floor += 1; held += n > 0; twice += n > 1; }
  assert.ok(held / floor > 0.985, `${held} of ${floor}`);
  assert.ok(twice / floor < 0.005);
  // every room has its own door to the hall, and no door is in an outer wall
  assert.ok(plan.doors.every((d) => d.a === 'hall'), JSON.stringify(plan.doors.map((d) => [d.a, d.b])));
  for (const d of plan.doors) for (const t of [-0.5, 0, 0.5]) { const [x, y] = [d.mid[0] + (d.vertical ? 0 : t * d.width), d.mid[1] + (d.vertical ? t * d.width : 0)]; assert.ok(inside(x, y, p) && toWall(x, y, p) > 0.365 - 0.03, `door ${d.b}`); }
  for (const win of planRoom(s.room, plan).windows) { const q = wallOpening(s.room, win); assert.ok(q.slice(0, 2).every(([x, y]) => toWall(x, y, p) < 0.02), 'window without a wall'); assert.ok(inside((q[2][0] + q[3][0]) / 2, (q[2][1] + q[3][1]) / 2, p)); }
  // no piece stands in an outer wall
  for (const it of s.furnished[0].items.filter((i) => i.placed)) { const r = itemRects(defOf(it), it).body; for (const [x, y] of [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]) assert.ok(inside(x, y, p) && toWall(x, y, p) > 0.365 - 0.08, `${it.type} in ${it.spec.room}`); }
});

test('the drawing for Grounding DINO knows the outline and the windows in its walls', () => {
  const { session: s } = runFixed('Two bedrooms, a study and a bathroom', ROOF, { boundary: normalizeBoundary(SHAPES['cut corner']), keepSession: true }), scene = sceneOf(s.room, s.plans[0], s.furnished[0].items);
  assert.equal(scene.outline.length, 5);
  for (const r of scene.rooms.filter((q) => s.plans[0].daylight[q.id]?.by && q.light)) assert.ok(disproved(scene, `The drawing shows no window in ${r.id}`), r.id);
  assert.equal(sceneOf(sanitizeRoom(ROOF), runFixed('Two bedrooms and a bathroom', ROOF, {}).plans[0], []).outline, undefined);
});

test('the repair loop also works on an outline, and what cannot be planned is said', async () => {
  const u = normalizeBoundary(P([0, 0], [8, 0], [8, 10], [5, 10], [5, 6.5], [3, 6.5], [3, 10], [0, 10]));
  process.env.LOOK_URL = 'http://127.0.0.1:1'; // the built-in search alone: the same on every machine
  const out = await runQuick('Two bedrooms, a study and a bathroom', ROOF, { boundary: u });
  assert.ok(out.ok && out.steps.some((q) => q.tool === 'repair'), 'the repair ran');
  for (const r of out.plans[out.chosen - 1].rooms) assert.ok(roomFits(outlineOf(out.room), r.rect), r.id);
  const none = runFixed('Two bedrooms, a study and a bathroom', { ...ROOF, width: 12, depth: 11 }, { boundary: normalizeBoundary(P([0, 0], [12, 0], [6, 11])) });
  assert.equal(none.ok, false);
});
