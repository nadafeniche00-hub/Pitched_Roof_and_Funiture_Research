// Pure geometry & engine-bridge helpers for the 50 cm snapping plan-boundary & space sketcher.
// All coordinates are in metres; GRID_STEP = 0.5 m (50 cm).
import { sanitizeRoom, itemRects, stairRect } from './engine.js';
import { defOf } from './params.js';
import { countedArea, hallRect, planFromRects, planRoom, sanitizeBrief } from './plans.js';
import { defaultLinks } from './links.js';
import { furnishPlan } from './furnish.js';
import { fitProblems } from './pitchwiseTools.js';
import { checkSketchPlan } from './planCheck.js';
import { watchPlan } from './watcher.js';
import { findCreativeSolutions } from './creativeSolutions.js';
import { WALLS } from './knowledge.js';
import { cleanOutline, depthAt, outlineOf, roomFits, spillOf } from './outline.js';
import { withOutline } from './outlineFit.js';
import { SAG, facetPath } from './curves.js';

export const GRID_STEP = 0.5;
export const MAX_W = 12;
export const MAX_D = 14;
export const MIN_SIZE = 2;
export const MIN_SPACE = 0.5;

/** Snap a metre value to the nearest 50 cm (0.5 m), optionally clamped to [min, max]. */
export function snap50(v, min = 0, max = MAX_D) {
  const s = Math.round(Number(v) / GRID_STEP) * GRID_STEP;
  return +Math.min(max, Math.max(min, s)).toFixed(2);
}

/** Signed shoelace area (m²) of a closed polygon [{x, y}, ...]. */
export function polygonArea(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return +Math.abs(sum / 2).toFixed(2);
}

/** Distance in metres between two points. */
export const edgeLength = (a, b) => +Math.hypot(b.x - a.x, b.y - a.y).toFixed(2);

/** Bounding box { minX, minY, maxX, maxY, width, depth } of a point list. */
export function boundsOfPts(pts) {
  if (!Array.isArray(pts) || !pts.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, depth: 0 };
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  return { minX, minY, maxX, maxY, width: +(maxX - minX).toFixed(2), depth: +(maxY - minY).toFixed(2) };
}

/**
 * Normalize a sketched closed boundary to origin (0, 0), snap all points to 50 cm, and return roof width/depth + area. grid: another step for points that are measured, not sketched (0.01 keeps
 * centimetres: a footprint from a survey, a curve given as facets).
 */
export function normalizeBoundary(rawPts, { grid = GRID_STEP } = {}) {
  if (!Array.isArray(rawPts) || rawPts.length < 3) return null;
  const g = grid > 0 ? grid : GRID_STEP, snap = (v, min, max) => +Math.min(max, Math.max(min, Math.round(Number(v) / g) * g)).toFixed(3);
  const pts = rawPts.map((p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : p)), b0 = boundsOfPts(pts); // shift first, so the clamps to MAX_W and MAX_D count from the outline's own corner
  const snapped = pts.map((p) => ({ x: snap(p.x - (g === GRID_STEP ? 0 : b0.minX), 0, MAX_W), y: snap(p.y - (g === GRID_STEP ? 0 : b0.minY), 0, MAX_D) }));
  const clean = snapped.filter((p, i) => {
    const prev = snapped[(i - 1 + snapped.length) % snapped.length];
    return i === 0 || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-6;
  });
  if (clean.length < 3) return null;
  const b = boundsOfPts(clean);
  if (b.width < MIN_SIZE || b.depth < MIN_SIZE) return null;
  const width = Math.min(MAX_W, Math.max(MIN_SIZE, snap(b.width, MIN_SIZE, MAX_W)));
  const depth = Math.min(MAX_D, Math.max(MIN_SIZE, snap(b.depth, MIN_SIZE, MAX_D)));
  const points = clean.map((p) => ({ x: +(p.x - b.minX).toFixed(3), y: +(p.y - b.minY).toFixed(3) }));
  const area = polygonArea(points);
  if (area < MIN_SIZE * MIN_SIZE * 0.5) return null;
  const isRect = Math.abs(area - width * depth) < 0.05;
  return { points, width, depth, area, isRect };
}

/**
 * A boundary with curved walls: path items are [x, y] for a corner and { arc: [cx, cy, r, a0, a1] } for an arc (radians, y down, in path order). Each arc becomes straight facets on the floor's side
 * of it (curves.js), points are kept to the centimetre.
 */
export function boundaryFromPath(path, { sag = SAG } = {}) {
  return normalizeBoundary(facetPath(path, { sag }).map(([x, y]) => ({ x, y })), { grid: 0.01 });
}

/** Signed shoelace area (positive = clockwise in screen y-down coords, negative = counter-clockwise). */
export function signedPolygonArea(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Point-to-segment distance for edge tolerance checks. */
function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** True if (x, y) lies inside or within `tol` metres of polygon `pts`. */
export function pointInPolygon(x, y, pts, tol = 0.02) {
  if (!Array.isArray(pts) || pts.length < 3) return true;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (distToSeg(x, y, a.x, a.y, b.x, b.y) <= tol) return true;
  }
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    const hit = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-15) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

/** Exterior wall segments following a boundary polygon, each with an inward-pointing unit normal (nx, ny). */
export function boundaryWallSegments(boundary) {
  const pts = boundary?.points;
  if (!Array.isArray(pts) || pts.length < 3) return [];
  const sign = signedPolygonArea(pts) >= 0 ? 1 : -1; // y-down: CW has positive area, inward normal is (-dy, dx)
  const segs = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;
    const nx = (-dy / len) * sign;
    const ny = (dx / len) * sign;
    const rawDeg = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI) % 90;
    const orthoDelta = Math.min(rawDeg, 90 - rawDeg);
    segs.push({
      index: i + 1,
      a: [a.x, a.y],
      b: [b.x, b.y],
      len: +len.toFixed(2),
      nx,
      ny,
      isDiagonal: orthoDelta > 1.5,
      angleDeg: +Math.abs((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1),
    });
  }
  return segs;
}

/** Clip an axis-aligned segment { vertical, at, from, to } to the interior of a polygon, returning 0..k sub-segments. */
export function clipSegmentToPolygon(seg, pts) {
  if (!Array.isArray(pts) || pts.length < 3) return [seg];
  const { vertical, at, from, to } = seg;
  const cuts = [from, to];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (vertical) {
      const dx = b.x - a.x;
      if (Math.abs(dx) < 1e-6) {
        if (Math.abs(a.x - at) < 0.03) { cuts.push(a.y, b.y); }
      } else {
        const t = (at - a.x) / dx;
        if (t >= -1e-4 && t <= 1 + 1e-4) cuts.push(a.y + t * (b.y - a.y));
      }
    } else {
      const dy = b.y - a.y;
      if (Math.abs(dy) < 1e-6) {
        if (Math.abs(a.y - at) < 0.03) { cuts.push(a.x, b.x); }
      } else {
        const t = (at - a.y) / dy;
        if (t >= -1e-4 && t <= 1 + 1e-4) cuts.push(a.x + t * (b.x - a.x));
      }
    }
  }
  const uniq = [...new Set(cuts.filter((v) => v >= from - 1e-4 && v <= to + 1e-4).map((v) => +Math.max(from, Math.min(to, v)).toFixed(4)))].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < uniq.length; i++) {
    const a = uniq[i], b = uniq[i + 1];
    if (b - a < 0.04) continue;
    const mid = (a + b) / 2;
    const mx = vertical ? at : mid, my = vertical ? mid : at;
    // Skip segments lying directly on an exterior boundary wall (they are already outer walls)
    let onOuter = false;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], q = pts[(k + 1) % pts.length];
      if (distToSeg(mx, my, p.x, p.y, q.x, q.y) <= 0.04 && distToSeg(vertical ? at : a, vertical ? a : at, p.x, p.y, q.x, q.y) <= 0.04 && distToSeg(vertical ? at : b, vertical ? b : at, p.x, p.y, q.x, q.y) <= 0.04) {
        onOuter = true; break;
      }
    }
    if (onOuter) continue;
    if (pointInPolygon(mx, my, pts, 0.01)) {
      const prev = out.at(-1);
      if (prev && Math.abs(prev.to - a) < 0.02) prev.to = b;
      else out.push({ vertical, at, from: a, to: b });
    }
  }
  return out;
}

/** Detect if any non-adjacent edges of polygon `pts` strictly cross each other. */
function hasSelfIntersection(pts) {
  const n = pts.length;
  if (n < 4) return false;
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const segHit = (a, b, c, d) => {
    const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
    return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segHit(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** Fraction (0..1) of a rectangle [x0, y0, x1, y1] lying outside polygon `pts` (sampled on a 25 cm grid). */
export function rectOutsideFraction(rect, pts) {
  if (!Array.isArray(pts) || pts.length < 3) return 0;
  const [x0, y0, x1, y1] = rect;
  const nx = Math.max(3, Math.ceil((x1 - x0) / 0.25));
  const ny = Math.max(3, Math.ceil((y1 - y0) / 0.25));
  let out = 0, tot = 0;
  for (let i = 0; i < nx; i++) {
    const x = x0 + ((i + 0.5) * (x1 - x0)) / nx;
    for (let j = 0; j < ny; j++) {
      const y = y0 + ((j + 0.5) * (y1 - y0)) / ny;
      tot++;
      if (!pointInPolygon(x, y, pts, 0.02)) out++;
    }
  }
  return tot ? out / tot : 0;
}

/**
 * Exact Sutherland-Hodgman clip of polygon `pts` ([{x,y}, ...]) against convex rectangle [x0, y0, x1, y1].
 * Returns array of [x, y] vertices (or [] if outside / degenerate). Works for concave, L/T/U, and diagonal polygons.
 */
export function clipPolygonToRect(pts, [x0, y0, x1, y1]) {
  if (!Array.isArray(pts) || pts.length < 3) return [];
  const clipEdge = (poly, insideFn, intersectFn) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const curr = poly[i];
      const prev = poly[(i - 1 + poly.length) % poly.length];
      const cIn = insideFn(curr), pIn = insideFn(prev);
      if (cIn) {
        if (!pIn) out.push(intersectFn(prev, curr));
        out.push(curr);
      } else if (pIn) {
        out.push(intersectFn(prev, curr));
      }
    }
    return out;
  };
  let poly = pts.map((p) => [p.x, p.y]);
  poly = clipEdge(poly, (p) => p[0] >= x0 - 1e-6, (a, b) => [x0, a[1] + ((x0 - a[0]) / ((b[0] - a[0]) || 1e-12)) * (b[1] - a[1])]);
  poly = clipEdge(poly, (p) => p[0] <= x1 + 1e-6, (a, b) => [x1, a[1] + ((x1 - a[0]) / ((b[0] - a[0]) || 1e-12)) * (b[1] - a[1])]);
  poly = clipEdge(poly, (p) => p[1] >= y0 - 1e-6, (a, b) => [a[0] + ((y0 - a[1]) / ((b[1] - a[1]) || 1e-12)) * (b[0] - a[0]), y0]);
  poly = clipEdge(poly, (p) => p[1] <= y1 + 1e-6, (a, b) => [a[0] + ((y1 - a[1]) / ((b[1] - a[1]) || 1e-12)) * (b[0] - a[0]), y1]);
  if (poly.length < 3) return [];
  // Remove near-duplicate consecutive vertices & verify positive area
  const clean = poly.filter((p, i) => {
    const prev = poly[(i - 1 + poly.length) % poly.length];
    return Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-4;
  });
  if (clean.length < 3) return [];
  let area2 = 0;
  for (let i = 0; i < clean.length; i++) {
    const a = clean[i], b = clean[(i + 1) % clean.length];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(area2) > 1e-3 ? clean : [];
}

/**
 * Decompose a non-rectangular boundary polygon into disjoint interior rectangles covering the polygon.
 * Returns an array of alternative decompositions (horizontal-first and vertical-first), each a list of [x0, y0, x1, y1] rects.
 */
export function decomposeBoundaryRects(boundary) {
  const pts = boundary?.points;
  if (!Array.isArray(pts) || pts.length < 3) return [];
  const xs = [...new Set(pts.map((p) => +p.x.toFixed(2)))].sort((a, b) => a - b);
  const ys = [...new Set(pts.map((p) => +p.y.toFixed(2)))].sort((a, b) => a - b);
  if (xs.length < 2 || ys.length < 2) return [];

  // Build grid of cells strictly inside the polygon (center + 4 inset corners inside)
  const insideCell = (x0, y0, x1, y1) => {
    if (x1 - x0 < 0.4 || y1 - y0 < 0.4) return false;
    const eps = 0.05;
    const checks = [
      [(x0 + x1) / 2, (y0 + y1) / 2],
      [x0 + eps, y0 + eps], [x1 - eps, y0 + eps],
      [x1 - eps, y1 - eps], [x0 + eps, y1 - eps],
    ];
    return checks.every(([cx, cy]) => pointInPolygon(cx, cy, pts, 0.03));
  };

  // Horizontal-band decomposition: merge contiguous x-runs per y-band, then merge identical x-spans vertically
  const horizRuns = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    let i = 0;
    while (i + 1 < xs.length) {
      if (!insideCell(xs[i], ys[j], xs[i + 1], ys[j + 1])) { i++; continue; }
      let k = i + 1;
      while (k + 1 < xs.length && insideCell(xs[k], ys[j], xs[k + 1], ys[j + 1])) k++;
      horizRuns.push([xs[i], ys[j], xs[k], ys[j + 1]]);
      i = k;
    }
  }
  const mergeVert = (list) => {
    const out = [];
    for (const r of list) {
      const prev = out.find((o) => Math.abs(o[0] - r[0]) < 0.02 && Math.abs(o[2] - r[2]) < 0.02 && Math.abs(o[3] - r[1]) < 0.02);
      if (prev) prev[3] = r[3];
      else out.push([...r]);
    }
    return out;
  };

  // Vertical-band decomposition: merge contiguous y-runs per x-band, then merge identical y-spans horizontally
  const vertRuns = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    let j = 0;
    while (j + 1 < ys.length) {
      if (!insideCell(xs[i], ys[j], xs[i + 1], ys[j + 1])) { j++; continue; }
      let k = j + 1;
      while (k + 1 < ys.length && insideCell(xs[i], ys[k], xs[i + 1], ys[k + 1])) k++;
      vertRuns.push([xs[i], ys[j], xs[i + 1], ys[k]]);
      j = k;
    }
  }
  const mergeHoriz = (list) => {
    const out = [];
    for (const r of list) {
      const prev = out.find((o) => Math.abs(o[1] - r[1]) < 0.02 && Math.abs(o[3] - r[3]) < 0.02 && Math.abs(o[2] - r[0]) < 0.02);
      if (prev) prev[2] = r[2];
      else out.push([...r]);
    }
    return out;
  };

  const hDecomp = mergeVert(horizRuns);
  const vDecomp = mergeHoriz(vertRuns);
  const out = [];
  if (hDecomp.length) out.push(hDecomp);
  if (vDecomp.length && JSON.stringify(vDecomp) !== JSON.stringify(hDecomp)) out.push(vDecomp);
  return out;
}

/**
 * Evaluate all architectural warnings for a sketched boundary against the roof, stair, generated/sketched rooms, and placed furniture.
 * Returns { ok, warnings: string[], notes: string[], outsideItemIds: Set<string>, clippedRooms: [{ id, type, outsidePct, outsideM2 }] }. notes = what is fine but worth knowing (angled walls).
 */
export function checkBoundaryConstraints(room, boundary, plan = null, items = []) {
  const pts = boundary?.points;
  const empty = { ok: true, warnings: [], notes: [], outsideItemIds: new Set(), clippedRooms: [] };
  if (!Array.isArray(pts) || pts.length < 3) return empty;

  const warnings = [], notes = [];
  const shape = room?.outline || cleanOutline(pts, room?.width ?? 0, room?.depth ?? 0), o = shape ? outlineOf({ outline: shape }) : null; // null for a rectangle
  const outsideItemIds = new Set();
  const clippedRooms = [];
  const segs = boundaryWallSegments(boundary);

  if (hasSelfIntersection(pts)) {
    warnings.push('Boundary walls cross each other (self-intersecting polygon): redraw the outline cleanly.');
  }

  for (const s of segs) {
    if (s.len < 1.0) {
      warnings.push(`Short boundary wall jog (#${s.index}: ${s.len.toFixed(1)} m): narrow step for a 36.5 cm outer wall.`);
    }
    if (s.isDiagonal) {
      notes.push(`Angled boundary wall (#${s.index}: ${s.angleDeg}°, ${s.len.toFixed(1)} m): the rooms behind it are cut along it, partitions stay at right angles.`);
    }
  }

  // Stair check
  if (room?.stair) {
    const st = room.stair;
    const stOut = rectOutsideFraction([st.x, st.y, st.x + st.w, st.y + st.d], pts);
    if (stOut > 0.05) {
      warnings.push(`Stair opening extends ${Math.round(stOut * 100)}% outside the sketched boundary.`);
    }
  }

  // Room checks
  if (plan?.rooms?.length) {
    for (const r of plan.rooms) {
      if (o && roomFits(o, r.rect)) { if (spillOf(o, r.rect) > 0.05) notes.push(`Room "${r.id}" (${r.type}) is L-shaped around the recess.`); continue; }
      const outFrac = o ? spillOf(o, r.rect) / Math.max(0.01, (r.rect[2] - r.rect[0]) * (r.rect[3] - r.rect[1])) : rectOutsideFraction(r.rect, pts); // what an angled wall cuts off is not outside: the room ends there
      if (outFrac > 0.05) {
        const gross = Math.max(0, (r.rect[2] - r.rect[0]) * (r.rect[3] - r.rect[1]));
        const outM2 = +(gross * outFrac).toFixed(1);
        clippedRooms.push({ id: r.id, type: r.type, outsidePct: Math.round(outFrac * 100), outsideM2: outM2 });
        warnings.push(`Room "${r.id}" (${r.type}) extends ${Math.round(outFrac * 100)}% (${outM2} m²) outside the sketched boundary — partition walls are trimmed to the boundary.`);
      }
    }
  }

  // Furniture checks (placed pieces standing outside the boundary polygon, using exact engine itemRects)
  for (const it of items || []) {
    if (!it?.placed) continue;
    const def = defOf(it);
    const [x0, y0, x1, y1] = itemRects(def, it).body;
    const probes = [[(x0 + x1) / 2, (y0 + y1) / 2], [x0 + 0.03, y0 + 0.03], [x1 - 0.03, y0 + 0.03], [x1 - 0.03, y1 - 0.03], [x0 + 0.03, y1 - 0.03]];
    if (probes.some(([px, py]) => (o ? depthAt(o, px, py) < WALLS.outer - 0.05 : !pointInPolygon(px, py, pts, 0.02)))) { // on an outline the wall itself is no place to stand either
      outsideItemIds.add(it.id);
      warnings.push(`Boundary breach: ${def?.label || it.type} stands outside the sketched boundary.`);
    }
  }

  return { ok: warnings.length === 0, warnings, notes, outsideItemIds, clippedRooms };
}

/** Snap a dragged space rectangle to 50 cm inside a roof footprint [0..W, 0..D]. Returns null if smaller than 1.0 x 1.0 m. */
export function snapSpace(a, b, W, D) {
  const x0 = snap50(Math.min(a.x, b.x), 0, W);
  const x1 = snap50(Math.max(a.x, b.x), 0, W);
  const y0 = snap50(Math.min(a.y, b.y), 0, D);
  const y1 = snap50(Math.max(a.y, b.y), 0, D);
  const w = +(x1 - x0).toFixed(2);
  const d = +(y1 - y0).toFixed(2);
  if (w < MIN_SPACE * 2 || d < MIN_SPACE * 2) return null;
  return { x: x0, y: y0, w, d };
}

/** Return overlapping space pairs [{ a, b, area }] for visual highlighting. */
export function findSpaceOverlaps(spaces) {
  const out = [];
  for (let i = 0; i < spaces.length; i++) {
    const a = spaces[i];
    for (let j = i + 1; j < spaces.length; j++) {
      const b = spaces[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
      if (ox > 0.02 && oy > 0.02) out.push({ a: a.id, b: b.id, area: +(ox * oy).toFixed(2) });
    }
  }
  return out;
}

const r1 = (v) => Math.round(v * 10) / 10;

/** Shrink auto-placed stair hall away from user-sketched spaces so hall walls never slice through a sketched room. */
function fitAutoHall(room, nonHall) {
  const base = hallRect(room).slice();
  const st = stairRect(room);
  const overlapArea = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const stairOverlaps = [];
  for (const s of nonHall) {
    const sr = [s.x, s.y, +(s.x + s.w).toFixed(2), +(s.y + s.d).toFixed(2)];
    if (st && overlapArea(st, sr) > 0.05) {
      stairOverlaps.push(`${s.id} (${s.type}) overlaps the stair opening — move it clear of the stair.`);
    }
    if (overlapArea(base, sr) <= 0.02) continue;
    // Trim whichever side of the hall overlaps `sr` while keeping the stair opening intact when possible
    const options = [];
    if (sr[2] > base[0] && sr[2] < base[2] - 0.8 && (!st || sr[2] <= st[0] + 0.05)) options.push([sr[2], base[1], base[2], base[3]]);
    if (sr[0] < base[2] && sr[0] > base[0] + 0.8 && (!st || sr[0] >= st[2] - 0.05)) options.push([base[0], base[1], sr[0], base[3]]);
    if (sr[3] > base[1] && sr[3] < base[3] - 0.8 && (!st || sr[3] <= st[1] + 0.05)) options.push([base[0], sr[3], base[2], base[3]]);
    if (sr[1] < base[3] && sr[1] > base[1] + 0.8 && (!st || sr[1] >= st[3] - 0.05)) options.push([base[0], base[1], base[2], sr[1]]);
    if (options.length) {
      options.sort((a, b) => ((b[2] - b[0]) * (b[3] - b[1])) - ((a[2] - a[0]) * (a[3] - a[1])));
      base.splice(0, 4, ...options[0].map((v) => +v.toFixed(2)));
    }
  }
  return { hRect: base, stairOverlaps };
}

/** Evaluate & furnish user-sketched spaces directly with the pitched-roof engine (scorePlan + furnishPlan + fitProblems). */
export function evaluateSketchedSpaces(roomIn, spaces, { seed = 1, boundary = null } = {}) {
  const room = withOutline(sanitizeRoom(roomIn), boundary);
  const list = Array.isArray(spaces) ? spaces.filter((s) => s && s.w >= MIN_SPACE && s.d >= MIN_SPACE) : [];
  const overlaps = findSpaceOverlaps(list);
  const nonHall = list.filter((s) => s.type !== 'hall');
  if (!nonHall.length) return { ok: false, overlaps, error: 'Sketch at least one room space to evaluate.' };

  const userHall = list.find((s) => s.type === 'hall');
  const autoHall = userHall ? { hRect: [userHall.x, userHall.y, +(userHall.x + userHall.w).toFixed(2), +(userHall.y + userHall.d).toFixed(2)], stairOverlaps: [] } : fitAutoHall(room, nonHall);
  const hRect = autoHall.hRect;

  const briefRooms = nonHall.map((s) => {
    const rect = [s.x, s.y, +(s.x + s.w).toFixed(2), +(s.y + s.d).toFixed(2)];
    const c = countedArea(room, rect);
    return { id: s.id, type: s.type, area: Math.max(2, +c.counted.toFixed(1)) };
  });
  const brief = sanitizeBrief({ rooms: briefRooms, links: defaultLinks(briefRooms) });
  const rects = { hall: hRect };
  for (const s of nonHall) {
    rects[s.id] = [s.x, s.y, +(s.x + s.w).toFixed(2), +(s.y + s.d).toFixed(2)];
  }

  const plan = planFromRects(room, brief, rects, boundary ? { boundary } : {});
  if (!plan) return { ok: false, overlaps, error: 'Could not evaluate sketched spaces.' };

  const furn = furnishPlan(planRoom(room, plan), plan, { seed });
  const fit = fitProblems(room, plan, furn.items);
  const w = watchPlan(room, plan, { items: furn.items, boundary, seed });
  const creative = findCreativeSolutions(room, plan, furn.items, { boundary });
  const check = checkSketchPlan(
    {
      version: 1,
      footprint: { w: room.width, d: room.depth },
      rooms: [
        { id: 'hall', type: 'hall', x: hRect[0], y: hRect[1], w: +(hRect[2] - hRect[0]).toFixed(2), d: +(hRect[3] - hRect[1]).toFixed(2) },
        ...nonHall.map((s) => ({ id: s.id, type: s.type, x: s.x, y: s.y, w: s.w, d: s.d })),
      ],
    },
    { room },
  );

  const warnings = [
    ...autoHall.stairOverlaps,
    ...plan.findings.filter((f) => f.severity === 'warn').map((f) => f.msg),
    ...overlaps.map((o) => `Sketched spaces ${o.a} and ${o.b} overlap by ${o.area} m².`),
  ];

  const facts = {
    option: 1,
    score: Math.round(plan.score * 100),
    topology: 'sketched-spaces',
    watch: {
      ok: w.ok && overlaps.length === 0 && autoHall.stairOverlaps.length === 0,
      grade: (overlaps.length || autoHall.stairOverlaps.length) && w.ok ? 'C' : w.grade,
      compositeScore: Math.round(w.compositeScore * 100),
      walkthroughs: w.metrics.walkthroughs,
      furniturePassed: w.metrics.furniturePassed,
      furnitureTotal: w.metrics.furnitureTotal,
      blockers: [...autoHall.stairOverlaps, ...overlaps.map((o) => `Spaces ${o.a} and ${o.b} overlap`), ...w.blockers],
      compromises: w.compromises,
    },
    rooms: plan.rooms.filter((r) => r.type !== 'hall').map((r) => ({
      id: r.id,
      type: r.type,
      wantedM2: brief.rooms.find((q) => q.id === r.id)?.area ?? null,
      countedM2: r1(r.counted),
      usableShare: Math.round(r.share * 100),
    })),
    warnings,
    missing: [],
    changes: userHall ? [] : ['Auto-placed stair hall around the stair opening (sketch a Hall space to override).'],
    furniture: { placed: furn.placed, total: furn.total, byRoom: furn.byRoom, passed: fit.passed, problems: fit.problems, seed },
  };

  return {
    ok: true,
    engine: 'sketch',
    model: null,
    note: 'Evaluated directly from your 50 cm sketched spaces.',
    ms: 0,
    steps: [{ by: 'rules', tool: 'sketch_spaces', args: { count: list.length }, ok: true, error: null, why: 'Evaluated user-sketched spaces under the pitched roof' }],
    chosen: 1,
    seed,
    layouts: [facts],
    plans: [plan],
    room,
    brief,
    furnitureItems: furn.items,
    roofSuggestions: null,
    creative,
    state: { brief, seed, chosen: 1 },
    briefChanged: false,
    message: null,
    unverified: [],
    overlaps,
    check,
  };
}
