// The outline of a roof storey that is not a plain rectangle: L, T, U, Z, a recess, a cut corner, a slanted gable.
// room.outline = [[x, y], ...] in metres, inside [0, width] x [0, depth], clockwise on the plan (y down). No outline = the rectangle, and nothing in here is used.
// The outer walls (WALLS.outer) stand INSIDE the outline, along every edge of it. Rooms stay rectangles in the plan; the floor of a room is its rectangle cut by the outline: at an angled wall a room with a
// slanted side, around a recess an L-shaped room (shapeOf), as long as every arm of it is wide enough.
// Pure geometry on plain data (browser, Node, tests). What a window, a stair or a dormer does on an outline is in outlineFit.js.
import { WALLS } from './knowledge.js';
import { drawsCurve, simplifyOutline } from './curves.js';

const EDGE = 0.02; // a room edge within 2 cm of a wall line is on it
const SPILL = 0.02; // m2 of a room outside the outline that counts as rounding
const MIN_FLOOR = 0.6; // a room at an angled wall or around a recess keeps at least this share of its rectangle
const MIN_ARM = 1.4; // m between the wall lines: the narrowest arm of an L-shaped room, about 1 m clear
const MIN_MAIN = 0.6; // the largest rectangle in an L-shaped room holds at least this share of its floor

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const signedArea = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;

/**
 * Points ([x, y] or { x, y }) -> a clean outline, or null when it is the full rectangle, crosses itself, or is no polygon inside the storey. A curve given as many points (more than 40, or short edges that
 * turn little by little) is first reduced to straight facets on the floor's side of it (curves.js), so its walls are long enough for windows.
 */
export function cleanOutline(raw, width, depth) {
  if (!Array.isArray(raw) || raw.length < 3 || raw.length > 2000) return null;
  if (raw.length > 40 || drawsCurve(raw)) raw = simplifyOutline(raw).map(([x, y]) => [Math.min(width, Math.max(0, x)), Math.min(depth, Math.max(0, y))]); // a corner on the fitted curve can lie a few cm past the given points
  if (raw.length > 40) return null;
  let p = raw.map((q) => (Array.isArray(q) ? [+q[0], +q[1]] : [+q?.x, +q?.y]).map((v) => +v.toFixed(3)));
  if (!p.flat().every(num) || p.some(([x, y]) => x < -EDGE || y < -EDGE || x > width + EDGE || y > depth + EDGE)) return null;
  p = p.map(([x, y]) => [Math.min(width, Math.max(0, x)), Math.min(depth, Math.max(0, y))]);
  for (let again = true; again && p.length >= 3;) { // double points and points in the middle of a straight wall go
    const n = p.length, k = p.findIndex((b, i) => { const a = p[(i + n - 1) % n], c = p[(i + 1) % n]; return Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-3 || Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 1e-4; });
    again = k >= 0;
    if (again) p.splice(k, 1);
  }
  if (p.length < 3) return null;
  const area = signedArea(p);
  if (Math.abs(area) < 2 || Math.abs(Math.abs(area) - width * depth) < 0.05) return null;
  if (area < 0) p.reverse();
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < p.length; i++) for (let j = i + 2; j < p.length; j++) {
    if (i === 0 && j === p.length - 1) continue;
    const [a, b, c, d] = [p[i], p[i + 1], p[j], p[(j + 1) % p.length]];
    if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return null;
  }
  return p;
}

const MIN_LEG = 1.3; // m from outer face to outer face: between two outer walls only about half a metre is left
/** The outline without the legs that are too narrow for anything between their walls: { outline, cut: [{ clear, area }] }, clear = the width left inside, in m. */
export function dropLegs(p, width, depth) {
  const cut = [];
  let out = p;
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < out.length && !again; i++) {
      const n = out.length, [a, b, c, d] = [0, 1, 2, 3].map((k) => out[(i + k) % n]);
      const u = (q, r) => { const l = Math.hypot(r[0] - q[0], r[1] - q[1]); return [(r[0] - q[0]) / l, (r[1] - q[1]) / l, l]; };
      const [x1, y1, l1] = u(a, b), [x2, y2, l2] = u(b, c), [x3, y3, l3] = u(c, d);
      if (l2 >= MIN_LEG - 1e-6 || x1 * y2 - y1 * x2 < 1e-6 || x2 * y3 - y2 * x3 < 1e-6 || x1 * x3 + y1 * y3 > -0.999) continue;
      const m = Math.min(l1, l3), next = out.slice();
      next[(i + 1) % n] = [b[0] - x1 * m, b[1] - y1 * m];
      next[(i + 2) % n] = [c[0] + x3 * m, c[1] + y3 * m];
      const q = cleanOutline(next, width, depth);
      if (!q) continue;
      cut.push({ clear: +Math.max(0, l2 - 2 * WALLS.outer).toFixed(2), area: +(m * l2).toFixed(1) });
      out = q; again = true;
    }
  }
  return { outline: out, cut };
}

const known = new WeakMap();
/**
 * The walls of the outline of a room, or null for a rectangle:
 *   edges  [{ a, b, len, nx, ny, wall, at, lo, hi }]  n = inward normal; wall = 'N' (the room lies below it), 'S', 'W', 'E'; at, lo, hi = its line and its ends, only for a wall that is not angled
 *   cells  [{ r, floor }]  the rectangles between all corner coordinates that hold floor: what the rooms have to tile. floor = the share inside (1, less at an angled wall)
 */
export function outlineOf(room) {
  const p = room?.outline;
  if (!p) return null;
  let o = known.get(p);
  if (o) return o;
  const edges = p.map((a, i) => {
    const b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len, straight = Math.abs(dx) < 1e-3 || Math.abs(dy) < 1e-3;
    const wall = Math.abs(ny) >= Math.abs(nx) ? (ny > 0 ? 'N' : 'S') : nx > 0 ? 'W' : 'E', k = wall === 'N' || wall === 'S' ? 0 : 1;
    return { a, b, len, nx, ny, wall, ...(straight ? { at: a[1 - k], lo: Math.min(a[k], b[k]), hi: Math.max(a[k], b[k]) } : { angled: true }) };
  });
  o = { pts: p, edges, angled: edges.some((e) => e.angled), area: Math.abs(signedArea(p)) };
  const lines = (k) => [...new Set(p.map((q) => q[k]))].sort((a, b) => a - b), xs = lines(0), ys = lines(1);
  o.xs = xs; o.ys = ys; o.cells = [];
  for (let j = 0; j + 1 < ys.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
    const r = [xs[i], ys[j], xs[i + 1], ys[j + 1]], floor = floorArea(o, r) / ((r[2] - r[0]) * (r[3] - r[1]));
    if (floor > 0.02) o.cells.push({ r, i, j, floor: Math.min(1, floor) });
  }
  known.set(p, o);
  return o;
}

/** Distance to the nearest outer edge of the outline: positive inside, negative outside. */
export function depthAt(o, x, y) {
  let best = Infinity, inside = false;
  for (const { a, b, len, nx, ny } of o.edges) {
    const px = x - a[0], py = y - a[1], t = px * ny - py * nx; // ny, -nx = the direction of the edge
    const d = t <= 0 ? Math.hypot(px, py) : t >= len ? Math.hypot(x - b[0], y - b[1]) : Math.abs(px * nx + py * ny);
    if (d < best) best = d;
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside ? best : -best;
}

/** m2 of a rectangle inside the outline (exact). */
export function floorArea(o, r) {
  let poly = o.pts;
  for (let s = 0; s < 4 && poly.length; s++) { // cut by one side of the rectangle after the other
    const k = s % 2, at = r[s], keep = s < 2 ? (q) => q[k] >= at : (q) => q[k] <= at, out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], ia = keep(a), ib = keep(b);
      if (ia) out.push(a);
      if (ia !== ib) { const t = (at - a[k]) / (b[k] - a[k]), q = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; q[k] = at; out.push(q); }
    }
    poly = out;
  }
  return poly.length < 3 ? 0 : Math.abs(signedArea(poly));
}

const size = (r) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);

/** m2 of a rectangle where the outline has no floor at all, so no wall that cuts it could explain it: a room there is drawn outside the building. */
export function spillOf(o, r) {
  let on = 0;
  for (const { r: c } of o.cells) on += Math.max(0, Math.min(r[2], c[2]) - Math.max(r[0], c[0])) * Math.max(0, Math.min(r[3], c[3]) - Math.max(r[1], c[1]));
  return Math.max(0, size(r) - on);
}

/** A room rectangle without its empty edges: pulled in on each side to where its floor begins. */
export function trimRect(o, rect) {
  const r = rect.slice();
  if (floorArea(o, r) >= size(r) - 1e-3) return r;
  for (const k of [0, 1]) {
    // where floor can begin: at the corners of the outline, and where an angled wall crosses a side of the rectangle
    const stops = [...(k ? o.ys : o.xs)];
    for (const e of o.edges) if (e.angled) for (const side of [r[1 - k], r[3 - k]]) { const t = (side - e.a[1 - k]) / (e.b[1 - k] - e.a[1 - k]); if (t > 0 && t < 1) stops.push(e.a[k] + t * (e.b[k] - e.a[k])); }
    const inner = stops.filter((c) => c > r[k] + 1e-6 && c < r[k + 2] - 1e-6).sort((a, b) => a - b);
    const strip = (lo, hi) => { const q = r.slice(); q[k] = lo; q[k + 2] = hi; return floorArea(o, q); };
    for (const c of inner) { if (strip(r[k], c) > 1e-3) break; r[k] = c; }
    for (const c of inner.reverse()) { if (c <= r[k] || strip(c, r[k + 2]) > 1e-3) break; r[k + 2] = c; }
  }
  return r.map((v) => +v.toFixed(3));
}

/**
 * What is left of a room rectangle on the outline: { bite, main, arm, whole }. bite = m2 that lie outside (a recess), main = the largest rectangle of floor in it, arm = the width of its narrowest arm,
 * whole = it is one room and not two. Angled walls do not count as a bite.
 */
export function shapeOf(o, r) {
  const bite = spillOf(o, r), whole = { bite: 0, main: r, arm: Math.min(r[2] - r[0], r[3] - r[1]), whole: true };
  if (bite < SPILL) return whole;
  const line = (k) => [r[k], ...(k ? o.ys : o.xs).filter((c) => c > r[k] + 1e-6 && c < r[k + 2] - 1e-6), r[k + 2]], xs = line(0), ys = line(1), nx = xs.length - 1, ny = ys.length - 1;
  const floor = (i, j) => { const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2; return o.cells.some(({ r: c }) => x > c[0] && x < c[2] && y > c[1] && y < c[3]); };
  const on = Array.from({ length: ny }, (_, j) => Array.from({ length: nx }, (_q, i) => floor(i, j))), widest = new Map();
  let main = null;
  for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < ny; j0++) for (let i1 = i0; i1 < nx; i1++) for (let j1 = j0; j1 < ny; j1++) {
    let all = true;
    for (let j = j0; all && j <= j1; j++) for (let i = i0; all && i <= i1; i++) all = on[j][i];
    if (!all) break; // a longer one holds the same hole
    const q = [xs[i0], ys[j0], xs[i1 + 1], ys[j1 + 1]], side = Math.min(q[2] - q[0], q[3] - q[1]);
    if (!main || size(q) > size(main)) main = q;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const key = j * nx + i; if (!(widest.get(key) >= side)) widest.set(key, side); }
  }
  if (!main) return { bite, main: null, arm: 0, whole: false };
  const seen = new Set(), next = [[...widest.keys()][0]];
  while (next.length) { const k = next.pop(); if (seen.has(k) || !widest.has(k)) continue; seen.add(k); const i = k % nx; if (i) next.push(k - 1); if (i < nx - 1) next.push(k + 1); next.push(k - nx, k + nx); }
  return { bite, main, arm: Math.min(...widest.values()), whole: seen.size === widest.size };
}

/** Is this a room that can be built here: inside the building, at an angled wall with enough floor left, around a recess in one piece with arms that are wide enough? */
export function roomFits(o, r) {
  if (r[2] - r[0] <= 0.3 || r[3] - r[1] <= 0.3) return false;
  const floor = floorArea(o, r);
  if (floor < MIN_FLOOR * size(r)) return false;
  const s = shapeOf(o, r);
  return s.bite < SPILL || (s.whole && s.arm >= MIN_ARM && size(s.main) >= MIN_MAIN * floor);
}

function trimAll(o, rects) {
  const out = {};
  for (const [id, r] of Object.entries(rects)) { const t = trimRect(o, r); if (!roomFits(o, t)) return null; out[id] = t; }
  return out;
}

const SNAP = 1.0; // m: a partition this close to the line of an outer wall may move onto it
/** A layout made for the whole rectangle, cut to the outline: every room trimmed, or null when one of them does not fit. Rooms that tile the rectangle tile the outline afterwards. */
export function trimRects(room, rects) {
  const o = outlineOf(room);
  if (!o || !rects) return rects;
  const out = trimAll(o, rects);
  if (out) return out;
  // a partition that misses the corner of a recess by a little leaves a useless strip: put the partitions onto the lines of the outer walls nearby
  const st = room.stair, moved = {};
  const maps = [0, 1].map((k) => { const lines = k ? o.ys : o.xs; return (c) => { const n = lines.reduce((a, b) => (Math.abs(b - c) < Math.abs(a - c) ? b : a)); return Math.abs(n - c) < SNAP ? n : c; }; });
  for (const [id, r] of Object.entries(rects)) {
    const q = r.map((c, e) => maps[e % 2](c));
    if (q[2] - q[0] < 0.8 || q[3] - q[1] < 0.8) return null;
    if (st && id === 'hall' && (q[0] > st.x + 1e-6 || q[1] > st.y + 1e-6 || q[2] < st.x + st.w - 1e-6 || q[3] < st.y + st.d - 1e-6)) return null;
    moved[id] = q;
  }
  return trimAll(o, moved);
}

/** The outer walls on the four sides of a room: [{ side: 'W' | 'N' | 'E' | 'S', at, lo, hi }], at least `min` metres long. Angled walls and the walls of a recess inside the rectangle are not in this list. */
export function outerSides(o, r, min = 0.1) {
  const out = [];
  for (const e of o.edges) {
    if (e.angled) continue;
    const k = e.wall === 'N' || e.wall === 'S' ? 0 : 1, at = r[{ W: 0, N: 1, E: 2, S: 3 }[e.wall]], lo = Math.max(e.lo, r[k]), hi = Math.min(e.hi, r[k + 2]);
    if (Math.abs(at - e.at) < EDGE && hi - lo >= min) out.push({ side: e.wall, at: e.at, lo, hi });
  }
  return out;
}

/** Every straight outer wall of a room, also those of a recess that bites into its rectangle: [{ side, at, lo, hi }]. */
export function roomWalls(o, r, min = 0.1) {
  const out = outerSides(o, r, min);
  for (const e of o.edges) {
    if (e.angled) continue;
    const k = e.wall === 'N' || e.wall === 'S' ? 0 : 1, lo = Math.max(e.lo, r[k]), hi = Math.min(e.hi, r[k + 2]);
    if (e.at > r[1 - k] + EDGE && e.at < r[3 - k] - EDGE && hi - lo >= min) out.push({ side: e.wall, at: e.at, lo, hi });
  }
  return out;
}

/** The stretches of angled outer wall that cut a room: [{ edge, a, b, len }], a -> b in the direction of the edge. */
export function angledSides(o, r, min = 0.1) {
  const out = [];
  for (const e of o.edges) {
    if (!e.angled) continue;
    let t0 = 0, t1 = 1;
    for (const k of [0, 1]) { const d = e.b[k] - e.a[k], u = (r[k] - e.a[k]) / d, v = (r[k + 2] - e.a[k]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
    if ((t1 - t0) * e.len < min) continue;
    const at = (t) => [e.a[0] + t * (e.b[0] - e.a[0]), e.a[1] + t * (e.b[1] - e.a[1])];
    out.push({ edge: e, a: at(t0), b: at(t1), len: (t1 - t0) * e.len });
  }
  return out;
}

/** A stretch [lo, hi] on the line x = at (vertical) or y = at, shortened at both ends until it is clear of the outer walls. */
export function clearRun(o, vertical, at, lo, hi) {
  const d = (s) => (vertical ? depthAt(o, at, s) : depthAt(o, s, at));
  for (let gap; lo < hi && (gap = WALLS.outer - d(lo)) > 1e-3;) lo += Math.max(0.005, gap); // the distance to a wall cannot shrink faster than one walks
  for (let gap; lo < hi && (gap = WALLS.outer - d(hi)) > 1e-3;) hi -= Math.max(0.005, gap);
  return [lo, hi];
}

/** Does a rectangle stand clear of the outer walls? `min` = the distance it needs from the outline. */
export function standsClear(o, r, min = WALLS.outer, step = 0.1) {
  const nx = Math.max(1, Math.ceil((r[2] - r[0]) / step)), ny = Math.max(1, Math.ceil((r[3] - r[1]) / step));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) if ((i === 0 || j === 0 || i === nx || j === ny) && depthAt(o, r[0] + ((r[2] - r[0]) * i) / nx, r[1] + ((r[3] - r[1]) * j) / ny) < min - 1e-6) return false;
  return true;
}

const masks = new Map();
/** For the grid of the engine: per cell 1 = no floor. wall = the wall itself and everything outside; area = the same for counting (a cell half in a straight wall is weighted by the room, not dropped); out = outside only. */
export function outlineMasks(room, nx, ny, res) {
  const o = outlineOf(room);
  if (!o) return null;
  const key = `${res}|${nx}|${ny}|${o.pts.join(';')}`;
  let m = masks.get(key);
  if (!m) {
    m = { wall: new Uint8Array(nx * ny), area: new Uint8Array(nx * ny), out: new Uint8Array(nx * ny) };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const d = depthAt(o, (i + 0.5) * res, (j + 0.5) * res), k = j * nx + i;
      if (d < WALLS.outer) m.wall[k] = 1;
      if (d < WALLS.outer - res / 2) m.area[k] = 1;
      if (d < 0) m.out[k] = 1;
    }
    masks.set(key, m);
    if (masks.size > 8) masks.delete(masks.keys().next().value);
  }
  return m;
}

/** The outline as disjoint rectangles, once in rows and once in columns: [[[x0, y0, x1, y1], ...], ...]. The cells along an angled wall belong to it. */
export function outlineParts(o) {
  const at = new Map(o.cells.map((c) => [`${c.i},${c.j}`, c])), same = (a, b) => Math.abs(a - b) < 1e-6, ways = [];
  for (const rows of [true, false]) {
    const runs = [], [n, m] = rows ? [o.ys.length - 1, o.xs.length - 1] : [o.xs.length - 1, o.ys.length - 1];
    for (let j = 0; j < n; j++) for (let i = 0, run = null; i < m; i++) {
      const c = at.get(rows ? `${i},${j}` : `${j},${i}`);
      if (!c) { run = null; continue; }
      if (run) run[rows ? 2 : 3] = c.r[rows ? 2 : 3]; else runs.push(run = c.r.slice());
    }
    const parts = [], [k, e] = rows ? [0, 1] : [1, 0]; // runs of the same width that follow each other become one part
    for (const r of runs) { const q = parts.find((p) => same(p[k], r[k]) && same(p[k + 2], r[k + 2]) && same(p[e + 2], r[e])); if (q) q[e + 2] = r[e + 2]; else parts.push(r); }
    if (parts.length && !ways.some((w) => JSON.stringify(w) === JSON.stringify(parts))) ways.push(parts);
  }
  return ways;
}
