import test from 'node:test';
import assert from 'node:assert/strict';
import {
  snap50, polygonArea, normalizeBoundary, snapSpace, findSpaceOverlaps, evaluateSketchedSpaces,
  boundaryWallSegments, clipSegmentToPolygon, checkBoundaryConstraints, clipPolygonToRect, decomposeBoundaryRects,
} from '../../shared/boundary.js';
import { sanitizeRoom } from '../../shared/engine.js';
import { generatePlans } from '../../shared/plans.js';
import { rankPlansWithWatcher } from '../../shared/watcher.js';
import { PRESETS } from '../../shared/presets.js';

test('snap50 snaps metre coordinates to 50 cm grid increments', () => {
  assert.equal(snap50(0.24), 0);
  assert.equal(snap50(0.26), 0.5);
  assert.equal(snap50(3.74), 3.5);
  assert.equal(snap50(3.76), 4.0);
  assert.equal(snap50(99, 0, 12), 12);
});

test('polygonArea computes exact areas for rectangles and L-shapes', () => {
  assert.equal(polygonArea([{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 10 }, { x: 0, y: 10 }]), 80);
  // L-shape: 8x10 minus 4x5 cutout = 60 m²
  assert.equal(polygonArea([{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 10 }, { x: 0, y: 10 }]), 60);
});

test('normalizeBoundary snaps vertices to 50 cm, shifts to origin, and detects non-rectangular polygons', () => {
  const rect = normalizeBoundary([{ x: 1.1, y: 2.2 }, { x: 9.2, y: 2.1 }, { x: 9.1, y: 12.2 }, { x: 1.0, y: 12.1 }]);
  assert.equal(rect.width, 8);
  assert.equal(rect.depth, 10);
  assert.equal(rect.area, 80);
  assert.equal(rect.isRect, true);

  const lshape = normalizeBoundary([{ x: 1, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 6 }, { x: 5, y: 6 }, { x: 5, y: 11 }, { x: 1, y: 11 }]);
  assert.equal(lshape.width, 8);
  assert.equal(lshape.depth, 10);
  assert.equal(lshape.area, 60);
  assert.equal(lshape.isRect, false);

  assert.equal(normalizeBoundary([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]), null); // smaller than 2x2 m
});

test('snapSpace and findSpaceOverlaps snap rooms to 50 cm and detect overlaps', () => {
  const s1 = snapSpace({ x: 0.1, y: 2.2 }, { x: 4.1, y: 6.2 }, 8, 10);
  assert.deepEqual(s1, { x: 0, y: 2, w: 4, d: 4 });
  assert.equal(snapSpace({ x: 0, y: 0 }, { x: 0.4, y: 0.4 }, 8, 10), null);

  const ov = findSpaceOverlaps([
    { id: 'bed1', x: 0, y: 2, w: 4, d: 4 },
    { id: 'bath1', x: 3, y: 2, w: 3, d: 3 },
  ]);
  assert.equal(ov.length, 1);
  assert.equal(ov[0].area, 3);
});

test('evaluateSketchedSpaces scores and furnishes user-sketched spaces under a pitched roof', () => {
  const room = PRESETS.find((p) => p.id === 'median').room;
  const res = evaluateSketchedSpaces(room, [
    { id: 'hall', type: 'hall', x: 0, y: 0, w: 8, d: 2 },
    { id: 'bedroom1', type: 'bedroom', x: 0, y: 2, w: 4.5, d: 4 },
    { id: 'bath1', type: 'bath', x: 4.5, y: 2, w: 3.5, d: 4 },
    { id: 'study1', type: 'study', x: 0, y: 6, w: 8, d: 4 },
  ]);
  assert.equal(res.ok, true);
  assert.equal(res.engine, 'sketch');
  assert.equal(res.overlaps.length, 0);
  assert.ok(res.layouts[0].score > 0);
  assert.ok(res.layouts[0].furniture.total > 0);
  assert.ok(Array.isArray(res.furnitureItems) && res.furnitureItems.length > 0);
});

test('boundaryWallSegments computes inward normals and clips partition walls cleanly to L-shape boundary', () => {
  const b = normalizeBoundary([
    { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 7 }, { x: 7, y: 7 }, { x: 7, y: 12 }, { x: 0, y: 12 },
  ]);
  const segs = boundaryWallSegments(b);
  assert.equal(segs.length, 6);
  // Top edge (0,0)->(10,0): inward normal points down (+y)
  assert.ok(segs[0].ny > 0.9);
  // Step edge (10,7)->(7,7): inward normal points up (-y)
  assert.ok(segs[2].ny < -0.9);

  // Horizontal partition across y=9 (from x=0 to x=10) must be clipped to x=0..7 inside the L-shape
  const clipped = clipSegmentToPolygon({ vertical: false, at: 9, from: 0, to: 10 }, b.points);
  assert.equal(clipped.length, 1);
  assert.equal(clipped[0].from, 0);
  assert.equal(clipped[0].to, 7);

  // Vertical partition inside the cutout (x=8.5, y=7..12) must be dropped completely
  assert.equal(clipSegmentToPolygon({ vertical: true, at: 8.5, from: 7, to: 12 }, b.points).length, 0);
});

test('checkBoundaryConstraints names diagonal walls and raises warnings for short jogs, rooms, and furniture outside boundary', () => {
  // Polygon with a diagonal wall & a short 0.5 m jog
  const diag = normalizeBoundary([
    { x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 5 }, { x: 7.5, y: 5 }, { x: 5, y: 10 }, { x: 0, y: 10 },
  ]);
  const room = { width: 8, depth: 10, stair: { x: 7.1, y: 8, w: 0.9, d: 2 } };
  const plan = { rooms: [{ id: 'living1', type: 'living', rect: [4, 5, 8, 10] }] };
  const items = [{ id: 'living1-sofa-0', type: 'sofa', x: 6.8, y: 8.2, rot: 0, placed: true, spec: { room: 'living1' } }];

  const chk = checkBoundaryConstraints(room, diag, plan, items);
  assert.equal(chk.ok, false);
  assert.ok(chk.warnings.some((w) => /Short boundary wall jog/i.test(w)));
  assert.ok(chk.notes.some((w) => /Angled boundary wall/i.test(w)), 'a wall at an angle is fine: the rooms are cut along it');
  assert.ok(chk.warnings.some((w) => /Stair opening extends/i.test(w)));
  assert.ok(chk.warnings.some((w) => /Room "living1"/i.test(w)));
  assert.ok(chk.warnings.some((w) => /Boundary breach/i.test(w)));
  assert.equal(chk.outsideItemIds.has('living1-sofa-0'), true);
});

test('clipPolygonToRect and decomposeBoundaryRects clip roof cells and tile L-shape polygons cleanly', () => {
  const lPoly = normalizeBoundary([
    { x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 5.5 }, { x: 5.5, y: 5.5 }, { x: 5.5, y: 10 }, { x: 0, y: 10 },
  ]);
  // Cell strictly inside the empty L-shape notch (6..9, 6..10) must clip to empty (zero overhanging roof)
  assert.deepEqual(clipPolygonToRect(lPoly.points, [6, 6, 9, 10]), []);
  // Cell strictly inside the L-shape (0..4, 0..5) stays a 4-vertex quad
  assert.equal(clipPolygonToRect(lPoly.points, [0, 0, 4, 5]).length, 4);
  // Decompositions cover 100% of the L-shape area (74.25 m²)
  const decomps = decomposeBoundaryRects(lPoly);
  assert.ok(decomps.length >= 2);
  for (const rects of decomps) {
    const sum = rects.reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0);
    assert.ok(Math.abs(sum - lPoly.area) < 0.1, `expected sum ${sum} ≈ ${lPoly.area}`);
  }
});

test('generatePlans packs rooms and furniture strictly inside an irregular L-shaped roof boundary', () => {
  const lPoly = normalizeBoundary([
    { x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 5.5 }, { x: 5.5, y: 5.5 }, { x: 5.5, y: 10 }, { x: 0, y: 10 },
  ]);
  const room = sanitizeRoom({ width: lPoly.width, depth: lPoly.depth, kneeWall: 1, pitch: 45, maxHeight: 5.5, dormers: [{ side: 'left', center: 5 }] });
  const brief = {
    rooms: [
      { id: 'bed1', type: 'bedroom', area: 14 },
      { id: 'bed2', type: 'bedroom', area: 14 },
      { id: 'bath', type: 'bath', area: 4 },
      { id: 'study', type: 'study', area: 6 },
    ],
    links: [['bath', 'bed1', 'want']],
  };
  const raw = generatePlans(room, brief, { keep: 3, boundary: lPoly });
  assert.ok(raw.length > 0);
  const top = rankPlansWithWatcher(room, raw, { boundary: lPoly, repairAttempts: 0 })[0];
  assert.equal(top.plan.outsideBoundary, 0, 'no room may spill outside the L-shape');
  assert.equal(top.watch.metrics.walkthroughs, 0, 'zero walk-through rooms');
  assert.equal(top.plan.rooms.length, 5, 'every room is there');
  assert.equal(top.watch.metrics.boundaryBreaches, 0, 'zero furniture pieces outside the L-shape');
  assert.equal(top.watch.ok, true, `expected watcher PASS, got blockers: ${top.watch.blockers.join('; ')}`);
});
