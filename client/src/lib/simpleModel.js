// A plan as simple geometry for the pitchWise screen: walls, doors and furniture on the floor, the roof above, and an axonometric projection of it.
// Pure functions of plain data. Heights come from the engine's roofHeight(), furniture from the same catalogue and rectangles as the fit check.
import { itemRects, roofHeight, dormerRect, stairRect } from '@shared/engine.js';
import { defOf, resolveDormer } from '@shared/params.js';
import { WALLS } from '@shared/knowledge.js';
import { outlineOf } from '@shared/outline.js';
import { boundaryWallSegments, clipSegmentToPolygon, clipPolygonToRect } from '@shared/boundary.js';

export const CUT = 1.2; // walls are drawn cut at this height, so the rooms stay visible
const E = 0.011;

/** Partition walls as segments { vertical, at, from, to }: room edges inside the footprint, merged, door openings left out, and clipped to any sketched boundary polygon. */
export function partitions(room, plan, boundary = null) {
  if (!plan) return [];
  const o = outlineOf(room), lines = new Map(); // "v|3.20" -> intervals
  for (const r of plan.rooms) {
    const [x0, y0, x1, y1] = r.rect;
    for (const [vertical, at, from, to, outer] of [[true, x0, y0, y1, x0 < E], [true, x1, y0, y1, x1 > room.width - E], [false, y0, x0, x1, y0 < E], [false, y1, x0, x1, y1 > room.depth - E]]) {
      if (outer) continue;
      const key = `${vertical ? 'v' : 'h'}|${at.toFixed(2)}`;
      if (!lines.has(key)) lines.set(key, { vertical, at, spans: [] });
      lines.get(key).spans.push([from, to]);
    }
  }
  const out = [];
  for (const { vertical, at, spans } of lines.values()) {
    spans.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [a, b] of spans) { const last = merged.at(-1); if (last && a <= last[1] + E) last[1] = Math.max(last[1], b); else merged.push([a, b]); }
    const gaps = (plan.doors || []).filter((d) => d.vertical === vertical && Math.abs((vertical ? d.mid[0] : d.mid[1]) - at) < 0.03)
      .map((d) => { const c = vertical ? d.mid[1] : d.mid[0]; return [c - d.width / 2, c + d.width / 2]; }).sort((a, b) => a[0] - b[0]);
    if (o) for (const e of o.edges) if (!e.angled && (e.wall === 'W' || e.wall === 'E') === vertical && Math.abs(e.at - at) < 0.03) gaps.push([e.lo, e.hi]); // an outer wall of the outline stands there, not a partition
    gaps.sort((a, b) => a[0] - b[0]);
    for (const [a, b] of merged) {
      let from = a;
      for (const [g0, g1] of gaps) {
        if (g1 <= from || g0 >= b) continue;
        if (g0 > from + E) out.push({ vertical, at, from, to: g0 });
        from = Math.max(from, g1);
      }
      if (b > from + E) out.push({ vertical, at, from, to: b });
    }
  }
  const pts = boundary?.points;
  if (Array.isArray(pts) && pts.length >= 3 && !boundary.isRect) {
    return out.flatMap((seg) => clipSegmentToPolygon(seg, pts));
  }
  return out;
}

export function furnitureBoxes(items) {
  return (items || []).filter((it) => it.placed).map((it) => { const def = defOf(it); return { id: it.id, def, rect: itemRects(def, it).body, h: def.h }; });
}

// ---------------------------------------------------------------- faces

const box = ([x0, y0, x1, y1], z0, tops, fill, extra = {}) => { // tops: the height at the four corners, in the order (x0,y0) (x1,y0) (x1,y1) (x0,y1)
  const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const top = c.map(([x, y], i) => [x, y, tops[i]]);
  const sides = c.map(([x, y], i) => { const j = (i + 1) % 4; return { pts: [[x, y, z0], [c[j][0], c[j][1], z0], top[j], top[i]], fill, shade: i % 2 ? 0.72 : 0.86, ...extra }; });
  return [...sides, { pts: top, fill, shade: 1, ...extra }];
};

/** A wall as short prisms, each as high as the roof allows (up to the cut), so slopes show and the painter's order holds. */
function wallFaces(room, [x0, y0, x1, y1], fill) {
  const alongX = x1 - x0 > y1 - y0, len = alongX ? x1 - x0 : y1 - y0, n = Math.max(1, Math.ceil(len / 0.4)), out = [];
  const hAt = (x, y) => Math.max(0.02, Math.min(CUT, roofHeight(room, Math.min(room.width, Math.max(0, x)), Math.min(room.depth, Math.max(0, y)))));
  for (let k = 0; k < n; k++) {
    const a = (alongX ? x0 : y0) + (len * k) / n, b = (alongX ? x0 : y0) + (len * (k + 1)) / n;
    const r = alongX ? [a, y0, b, y1] : [x0, a, x1, b];
    out.push(...box(r, 0, [hAt(r[0], r[1]), hAt(r[2], r[1]), hAt(r[2], r[3]), hAt(r[0], r[3])], fill, { seamless: true }));
  }
  return out;
}

const cuts = (lo, hi, values) => [...new Set([lo, hi, ...values.filter((v) => v > lo && v < hi)].map((v) => +v.toFixed(3)))].sort((a, b) => a - b);

/** The roof as flat pieces: broken at the ridge, flat ceiling line, dormer edges, AND clipped strictly to any custom boundary polygon. */
export function roofFaces(room, boundary = null) {
  const hasCustom = Array.isArray(boundary?.points) && boundary.points.length >= 3 && !boundary.isRect;
  const tan = Math.tan((room.pitch * Math.PI) / 180), flat = (room.maxHeight - room.kneeWall) / tan, dormers = room.dormers.map((d) => dormerRect(room, d));
  const bx = hasCustom ? boundary.points.map((p) => p.x) : [];
  const by = hasCustom ? boundary.points.map((p) => p.y) : [];
  const xs = cuts(0, room.width, [room.width / 2, flat, room.width - flat, ...dormers.flatMap((r) => [r[0], r[2]]), ...bx]);
  const ys = cuts(0, room.depth, [...dormers.flatMap((r) => [r[1], r[3]]), ...by, ...Array.from({ length: Math.floor(room.depth) }, (_, i) => i + 1)]);
  const out = [];
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const [a, b, c, d] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
    const poly2d = hasCustom ? clipPolygonToRect(boundary.points, [a, c, b, d]) : [[a, c], [b, c], [b, d], [a, d]];
    if (poly2d.length < 3) continue;
    const cx = poly2d.reduce((s, p) => s + p[0], 0) / poly2d.length;
    const cy = poly2d.reduce((s, p) => s + p[1], 0) / poly2d.length;
    const inDormer = dormers.some((r) => cx > r[0] && cx < r[2] && cy > r[1] && cy < r[3]);
    const pts = poly2d.map(([x, y]) => {
      // Nudge slightly toward cell centroid so height lookup lands cleanly on this side of ridge / dormer seam
      const sx = Math.min(room.width, Math.max(0, x + (cx - x) * 1e-4));
      const sy = Math.min(room.depth, Math.max(0, y + (cy - y) * 1e-4));
      return [x, y, roofHeight(room, sx, sy)];
    });
    out.push({ pts, fill: inDormer ? '#e8452c' : '#c9733f', shade: cx < room.width / 2 ? 1 : 0.8 });
  }
  return out;
}

/** Arbitrary wall prism along segment a->b thickened inward along (nx, ny) by `thick`, sliced so top follows roofHeight(). */
function boundaryWallFaces(room, seg, thick, fill) {
  const { a, b, len, nx, ny } = seg;
  const n = Math.max(1, Math.ceil(len / 0.45));
  const out = [];
  const hAt = (x, y) => Math.max(0.02, Math.min(CUT, roofHeight(room, Math.min(room.width, Math.max(0, x)), Math.min(room.depth, Math.max(0, y)))));
  for (let k = 0; k < n; k++) {
    const t0 = k / n, t1 = (k + 1) / n;
    const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
    const p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
    const p2 = [p1[0] + nx * thick, p1[1] + ny * thick];
    const p3 = [p0[0] + nx * thick, p0[1] + ny * thick];
    const quad = [p0, p1, p2, p3];
    const top = quad.map(([x, y]) => [x, y, hAt(x, y)]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      out.push({ pts: [[quad[i][0], quad[i][1], 0], [quad[j][0], quad[j][1], 0], top[j], top[i]], fill, shade: i % 2 ? 0.72 : 0.86, seamless: true });
    }
    out.push({ pts: top, fill, shade: 1, seamless: true });
  }
  return out;
}

/** Polygon floor slab (top face + skirt down to -0.2 m) for non-rectangular sketched boundaries. */
function polygonFloorFaces(pts, fill = '#b9b9b2') {
  const sides = pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return { pts: [[p.x, p.y, -0.2], [q.x, q.y, -0.2], [q.x, q.y, 0], [p.x, p.y, 0]], fill, shade: i % 2 ? 0.72 : 0.86 };
  });
  return [...sides, { pts: pts.map((p) => [p.x, p.y, 0]), fill, shade: 1 }];
}

/** The model in three layers, drawn in this order: floor, inside (walls and furniture), roof. `colors` is by room type; `bad` holds the ids of pieces that do not pass the fit check. */
export function modelLayers(room, plan, items, colors, bad = new Set(), boundary = null) {
  const W = room.width, D = room.depth, T = WALLS.inner / 2, O = WALLS.outer;
  const hasCustomBoundary = Array.isArray(boundary?.points) && boundary.points.length >= 3 && !boundary.isRect;
  const flat = (r, z, fill, opacity = 1) => ({ pts: [[r[0], r[1], z], [r[2], r[1], z], [r[2], r[3], z], [r[0], r[3], z]], fill, shade: 1, opacity });
  const floor = hasCustomBoundary
    ? polygonFloorFaces(boundary.points, '#b9b9b2')
    : [...box([0, 0, W, D], -0.2, [0, 0, 0, 0], '#b9b9b2')];
  const floorTop = (plan?.rooms || []).flatMap((r) => {
    if (!hasCustomBoundary) return [flat(r.rect, 0.001, colors[r.type] || '#888', 0.4)];
    const clipped = clipPolygonToRect(boundary.points, r.rect);
    return clipped.length >= 3 ? [{ pts: clipped.map(([x, y]) => [x, y, 0.001]), fill: colors[r.type] || '#888', shade: 1, opacity: 0.4 }] : [];
  });
  const sr = stairRect(room);
  if (sr) floorTop.push(flat(sr, 0.002, '#e8452c', 0.55));
  const outerWalls = hasCustomBoundary
    ? boundaryWallSegments(boundary).flatMap((seg) => boundaryWallFaces(room, seg, O, '#d6d3c8'))
    : [[0, 0, O, D], [W - O, 0, W, D], [O, 0, W - O, O], [O, D - O, W - O, D]].flatMap((r) => wallFaces(room, r, '#d6d3c8'));
  const inside = [
    ...outerWalls,
    ...partitions(room, plan, boundary).flatMap((s) => wallFaces(room, s.vertical ? [s.at - T, s.from, s.at + T, s.to] : [s.from, s.at - T, s.to, s.at + T], '#efede4')),
    ...furnitureBoxes(items).flatMap((f) => box(f.rect, 0, [f.h, f.h, f.h, f.h], bad.has(f.id) ? '#e8452c' : f.def.color)),
  ];
  return { floor, floorTop, inside, roof: roofFaces(room, boundary) };
}

// ---------------------------------------------------------------- projection

/** Axonometric: turned by `angle` (degrees) about the vertical, seen from `tilt` degrees above. Returns [x, y on screen, depth: larger is nearer]. */
export function projector(room, angle, tilt = 34) {
  const a = (angle * Math.PI) / 180, t = (tilt * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return ([x, y, z]) => {
    const u = x - room.width / 2, v = y - room.depth / 2;
    const rx = u * cos - v * sin, ry = u * sin + v * cos;
    return [rx, ry * Math.sin(t) - z * Math.cos(t), ry * Math.cos(t) + z * Math.sin(t)];
  };
}

/** Faces of one layer, lifted by `lift`, projected and sorted back to front. */
export function drawn(faces, project, lift = 0) {
  return faces.map((f) => {
    const p = f.pts.map(([x, y, z]) => project([x, y, z + lift]));
    return { ...f, p, depth: p.reduce((s, q) => s + q[2], 0) / p.length };
  }).sort((a, b) => a.depth - b.depth);
}
