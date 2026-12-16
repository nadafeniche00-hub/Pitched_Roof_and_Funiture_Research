// Plan builder: a brief (rooms with wanted areas + links between them) becomes room rectangles under the roof.
//
// Method (deliberately simple and explainable): random slicing trees. A slicing tree cuts the footprint into one rectangle per room;
// the cut positions follow the wanted areas, the stair is never cut through, and the room holding the stair becomes the hall.
// Many seeded trees are scored, the best few are refined by nudging cut positions, and the top different ones are returned.
// Areas are counted by roof height (the same 100 / 50 / 0 % logic as the furniture engine), so a room under the slope is judged
// on what a person can use, not on its floor area.
//
// Pure functions of plain data (browser, Node, tests). Thresholds are planning rules of thumb for exploration, not code requirements.
import { getGrid, mulberry32, stairRect, dormerRect, roofHeight, wallLine, DEFAULT_RULES } from './engine.js';
import { ADJACENCY, LBO, WALLS } from './knowledge.js';
import { defaultLinks } from './links.js';
import { seedTrees } from './seeds.js';
import { DOOR_WIDTH, placeDoor, swingConflicts, boundsOf } from './doors.js';
import { angledSides, clearRun, depthAt, floorArea, outerSides, outlineOf, outlineParts, roomFits, roomWalls, shapeOf, trimRects } from './outline.js';
import { withOutline } from './outlineFit.js';

const EPS = 1e-6;
const RES = 0.1;

// min = narrowest clear width (m), area = default counted area (m2), share = needed counted/gross share, light = needs daylight, sleep = a pass-through is unwelcome
export const ROOM_TYPES = {
  bedroom: { label: 'Bedroom', min: 2.4, minArea: 7, maxAspect: 2.0, area: 14, share: 0.6, light: true, sleep: true },
  child: { label: 'Child room', min: 2.4, minArea: 6, maxAspect: 2.0, area: 12, share: 0.6, light: true, sleep: true },
  living: { label: 'Living room', min: 3.0, minArea: 12, maxAspect: 2.5, area: 28, share: 0.6, light: true, sleep: false },
  kitchen: { label: 'Kitchen', min: 1.8, minArea: 5, maxAspect: 2.5, area: 8, share: 0.6, light: true, sleep: false },
  study: { label: 'Study', min: 2.0, minArea: 4, maxAspect: 2.2, area: 10, share: 0.55, light: true, sleep: false },
  bath: { label: 'Bathroom', min: 1.5, minArea: 2.5, maxAspect: 2.2, area: 4, share: 0.5, light: false, sleep: false },
  wc: { label: 'WC', min: 0.9, minArea: 1.2, maxAspect: 2.5, area: 1.5, share: 0.5, light: false, sleep: false },
  storage: { label: 'Storage', min: 0.8, minArea: 1, maxAspect: 2.8, area: 2.2, share: 0, light: false, sleep: false },
};
// area (the size a new room starts with) is the median of the real rooms of its kind, Modified Swiss Dwellings, net m2 (pipeline/oracle/msd/calibration_results.json): bedroom 14.3, kitchen 8.0, living room 27.6
// (a Swiss living room often includes the dining area), bath 3.8, storage 2.2. The data has no child room, study or WC: a child room is a bedroom of the lower quartile (12.1), a study is no smaller than the
// smallest real bedrooms (5th percentile, 10.0), a WC is the smallest real bathrooms (5th percentile, 1.5). Rounded. A study of 4 m2 or a bedroom of 8 m2 exists in no real plan of the data (bedroom 1st percentile 8.7).
// min (narrowest clear width) and maxAspect (longest proportion, long side over short side) are checked against 127,908 real rooms of 5,372 plans (Modified Swiss Dwellings, pipeline/oracle/msd):
// the old kitchen width of 2.2 m flagged 31 % of real kitchens and the old storage width of 1.2 m 48 % of real storerooms (now 1.8 and 0.8 m); maxAspect is the 95th percentile of real rooms
// (bedroom 1.95, bath 2.2, kitchen 2.46, living 2.45, storage 2.72, hall 3.96), rounded up. Swiss flats, not attics: the lower end of what real plans contain, not a design target.
export const HALL = { label: 'Stair hall', min: 1.2, minArea: 3, maxAspect: 4.0, area: 4, share: 0.4, light: false, sleep: false };
export const THIN = 1.3; // a room longer than maxAspect x THIN is too thin to be a room of its kind (95th percentile of real rooms plus 30 %)

export const typeOf = (t) => (t === 'hall' ? HALL : ROOM_TYPES[t] || ROOM_TYPES.storage);

const EXAMPLE_ROOMS = [
  { id: 'bed', type: 'bedroom', area: 14 },
  { id: 'kid', type: 'child', area: 12 },
  { id: 'bath', type: 'bath', area: 4 },
  { id: 'study', type: 'study', area: 10 },
];
export const EXAMPLE_BRIEF = { rooms: EXAMPLE_ROOMS, links: defaultLinks(EXAMPLE_ROOMS) }; // the wishes that most real flats have (shared/links.js), not one written by hand

/** Keep a brief inside sane ranges. */
export function sanitizeBrief(b = {}) {
  const used = new Set();
  const rooms = (Array.isArray(b.rooms) ? b.rooms : [])
    .slice(0, 8)
    .map((r, i) => {
      let id = String(r?.id || `r${i}`).slice(0, 16);
      if (used.has(id) || id === 'hall') id = `r${i}`;
      used.add(id);
      const type = ROOM_TYPES[r?.type] ? r.type : 'storage';
      const a = Number(r?.area);
      return { id, type, area: Number.isFinite(a) ? Math.min(40, Math.max(2, a)) : ROOM_TYPES[type].area };
    });
  const ids = new Set(rooms.map((r) => r.id));
  const links = (Array.isArray(b.links) ? b.links : [])
    .filter((l) => Array.isArray(l) && ids.has(l[0]) && ids.has(l[1]) && l[0] !== l[1])
    .map((l) => [l[0], l[1], l[2] === 'must' ? 'must' : 'near']);
  return { rooms, links };
}

// ---------------------------------------------------------------- geometry

const area = (r) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const centre = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];

/** Shared wall of two rectangles: { len, mid:[x,y] } or null. */
export function sharedEdge(a, b) {
  const tol = 0.02;
  const ov = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
  if (Math.abs(a[2] - b[0]) < tol || Math.abs(b[2] - a[0]) < tol) {
    const len = ov(a[1], a[3], b[1], b[3]);
    if (len > tol) { const x = Math.abs(a[2] - b[0]) < tol ? a[2] : a[0]; return { len, vertical: true, mid: [x, Math.max(a[1], b[1]) + len / 2] }; }
  }
  if (Math.abs(a[3] - b[1]) < tol || Math.abs(b[3] - a[1]) < tol) {
    const len = ov(a[0], a[2], b[0], b[2]);
    if (len > tol) { const y = Math.abs(a[3] - b[1]) < tol ? a[3] : a[1]; return { len, vertical: false, mid: [Math.max(a[0], b[0]) + len / 2, y] }; }
  }
  return null;
}

/** The share of a rectangle (0..1) where the roof is at least `h` high. */
export function shareAbove(room, r, h) {
  const g = getGrid(room, RES);
  const i0 = Math.max(0, Math.floor(r[0] / RES + EPS)), i1 = Math.min(g.nx, Math.ceil(r[2] / RES - EPS));
  const j0 = Math.max(0, Math.floor(r[1] / RES + EPS)), j1 = Math.min(g.ny, Math.ceil(r[3] / RES - EPS));
  let n = 0, hit = 0;
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { if (g.off && g.off[j * g.nx + i]) continue; n += 1; if (g.h[j * g.nx + i] >= h - EPS) hit += 1; }
  return n ? hit / n : 0;
}

/** Counted and gross area of a rectangle, by roof height (same rule as the furniture engine). */
const EDGE = 0.02; // a room edge or wall end within 2 cm of the footprint line is on it

/** The room as a person can use it: the layout rectangle minus the outer wall on a footprint edge and half a partition wall on every other edge (WALLS, shared/knowledge.js). */
export function netRect(room, r) {
  const { outer: to, inner: ti } = WALLS, o = outlineOf(room);
  if (o) { const on = new Set(outerSides(o, r).map((s) => s.side)), t = (side) => (on.has(side) ? to : ti / 2); return [r[0] + t('W'), r[1] + t('N'), r[2] - t('E'), r[3] - t('S')]; }
  return [r[0] + (r[0] <= EDGE ? to : ti / 2), r[1] + (r[1] <= EDGE ? to : ti / 2), r[2] - (r[2] >= room.width - EDGE ? to : ti / 2), r[3] - (r[3] >= room.depth - EDGE ? to : ti / 2)];
}

/** Where partition walls end on the outer wall: [{ side: 'N' | 'S' | 'W' | 'E', c }], c = position of the partition along that outer wall. On an outline also at = the line of that wall, p = the point. */
export function junctions(room, rects) {
  const o = outlineOf(room);
  if (o) return outlineJunctions(o, rects);
  const seen = new Set(), out = [];
  const add = (side, c) => { const k = side + c.toFixed(2); if (!seen.has(k)) { seen.add(k); out.push({ side, c }); } };
  for (const [x0, y0, x1, y1] of Object.values(rects)) {
    for (const x of [x0, x1]) if (x > EDGE && x < room.width - EDGE) { if (y0 <= EDGE) add('N', x); if (y1 >= room.depth - EDGE) add('S', x); }
    for (const y of [y0, y1]) if (y > EDGE && y < room.depth - EDGE) { if (x0 <= EDGE) add('W', y); if (x1 >= room.width - EDGE) add('E', y); }
  }
  return out;
}

function outlineJunctions(o, rects) {
  const seen = new Set(), out = [];
  for (const r of Object.values(rects)) for (const k of [0, 1]) for (const c of [r[k], r[k + 2]]) for (const e of o.edges) { // a partition on the line c, from one side of the room to the other, meets an outer wall
    const ends = [r[1 - k], r[3 - k]], d = e.b[k] - e.a[k];
    if (Math.abs(d) < 1e-3) continue; // a wall along the partition
    const t = (c - e.a[k]) / d, at = e.a[1 - k] + t * (e.b[1 - k] - e.a[1 - k]);
    if (t * e.len < EDGE || t * e.len > e.len - EDGE || at < ends[0] - EDGE || at > ends[1] + EDGE) continue;
    const key = `${e.wall}|${at.toFixed(2)}|${c.toFixed(2)}`;
    if (!seen.has(key)) { seen.add(key); out.push({ side: e.wall, c, at, p: k ? [at, c] : [c, at], ...(e.angled ? { angled: true } : {}) }); }
  }
  return out;
}

const mid2 = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
/** Is the opening w in the wall where the junction j is? */
const sameWall = (room, j, w) => (w.line || j.angled ? !!w.line && !!j.angled : w.wall === j.side && (j.at === undefined || Math.abs(wallLine(room, w) - j.at) < EDGE));
const hits = (j, w, half) => (w.line ? Math.hypot(...mid2(w.line).map((v, i) => v - j.p[i])) < half + w.width / 2 : j.c + half > w.pos - w.width / 2 && j.c - half < w.pos + w.width / 2);

/** The junctions that fall inside a window opening: the partition would end on the window. `clear` = extra distance kept from the opening, in metres. */
export function windowClashes(room, rects, clear = 0.05) {
  const half = WALLS.inner / 2 + clear;
  return junctions(room, rects).filter((j) => (room.windows || []).some((w) => sameWall(room, j, w) && hits(j, w, half)));
}

export function countedArea(room, r, rules = DEFAULT_RULES, { walls = false } = {}) { // on an outline only the floor between its walls counts; walls: the ground under them too, like the full rectangle of a plain storey
  // each grid cell counts by its own height, weighted by how much of the cell lies inside the rectangle: walls that are not on the 10 cm grid
  // no longer move area from one room to its neighbour (found by comparing with Shapely, COMPAS, TopologicPy and IfcOpenShell)
  const g = getGrid(room, RES);
  const i0 = Math.max(0, Math.floor(r[0] / RES + EPS)), i1 = Math.min(g.nx, Math.ceil(r[2] / RES - EPS));
  const j0 = Math.max(0, Math.floor(r[1] / RES + EPS)), j1 = Math.min(g.ny, Math.ceil(r[3] / RES - EPS));
  const cover = (k, lo, hi) => Math.max(0, Math.min((k + 1) * RES, hi) - Math.max(k * RES, lo)) / RES;
  let counted = 0, gross = 0;
  const off = walls ? g.out : g.off;
  for (let j = j0; j < j1; j++) {
    const wy = cover(j, r[1], r[3]);
    for (let i = i0; i < i1; i++) {
      if (off && off[j * g.nx + i]) continue;
      const w = cover(i, r[0], r[2]) * wy, h = g.h[j * g.nx + i];
      gross += w;
      counted += w * (h >= rules.fullH - EPS ? 1 : h >= rules.halfH - EPS ? rules.halfFactor : 0);
    }
  }
  const cell = RES * RES;
  return { counted: counted * cell, gross: gross * cell };
}

// ---------------------------------------------------------------- daylight

export const HALL_SHARE = 0.2; // a stair hall above this share of the floor is wasted space: a planning rule of thumb
const DOOR_HEAD = 2.0; // m: clear height a door needs
const NEW_WINDOW = { width: 1.0, head: 2.1, gap: 0.15 }; // m: a window to add, the height it needs under the roof, the distance kept from walls and other windows
const touches = (room, wall, r) => (wall === 'N' ? r[1] <= EDGE : wall === 'S' ? r[3] >= room.depth - EDGE : wall === 'W' ? r[0] <= EDGE : r[2] >= room.width - EDGE);

/**
 * Where a room gets its daylight: { by }
 *   'window' | 'dormer'   an opening that is there
 *   'new-gable'           none yet, but a window fits in its gable wall: { wall, pos, width }
 *   'new-roof'            none yet, but a roof window fits in its slope: { side, pos, width, rect }
 *   'none'                neither: an inner room
 * An outer wall alone is not daylight. Until 15 Dec 2026 it counted as such, and rooms without a window passed.
 */
export function daylightOf(room, rect, net = netRect(room, rect)) {
  const o = outlineOf(room), along = (w) => (w.wall === 'N' || w.wall === 'S' ? [rect[0], rect[2]] : [rect[1], rect[3]]);
  const walls = o ? roomWalls(o, rect) : null;
  const seen = (w) => { const [lo, hi] = along(w); if (w.line) return w.line.every((p) => p[0] > rect[0] - 0.1 && p[0] < rect[2] + 0.1 && p[1] > rect[1] - 0.1 && p[1] < rect[3] + 0.1) ? w.width : 0; if (o) return Math.max(0, ...walls.filter((s) => s.side === w.wall && Math.abs(s.at - wallLine(room, w)) < EDGE).map((s) => Math.min(s.hi, w.pos + w.width / 2) - Math.max(s.lo, w.pos - w.width / 2))); return touches(room, w.wall, rect) ? Math.min(hi, w.pos + w.width / 2) - Math.max(lo, w.pos - w.width / 2) : 0; };
  const there = (room.windows || []).filter((w) => seen(w) >= Math.min(0.5, w.width / 2));
  if (there.length) return { by: 'window' };
  const bays = (room.dormers || []).map((d) => dormerRect(room, d));
  if (bays.some((b) => Math.min(b[3], rect[3]) - Math.max(b[1], rect[1]) >= 0.5 && Math.min(b[2], rect[2]) - Math.max(b[0], rect[0]) >= 0.5)) return { by: 'dormer' };
  const { width: w, head, gap } = NEW_WINDOW;
  if (o) { const at = newWallWindow(room, o, rect, net); if (at) return at; }
  let best = null;
  for (const wall of o ? [] : ['N', 'S']) {
    if (!touches(room, wall, rect)) continue;
    const y = wall === 'N' ? net[1] : net[3], mid = (net[0] + net[2]) / 2;
    for (let pos = net[0] + gap + w / 2; pos <= net[2] - gap - w / 2 + EPS; pos += 0.1) {
      const h = Math.min(roofHeight(room, pos - w / 2, y), roofHeight(room, pos + w / 2, y));
      const free = (room.windows || []).every((q) => q.wall !== wall || Math.abs(q.pos - pos) >= (q.width + w) / 2 + gap);
      if (h < head || !free) continue;
      if (!best || h > best.h + EPS || (h > best.h - EPS && Math.abs(pos - mid) < Math.abs(best.pos - mid))) best = { h, wall, pos: +pos.toFixed(2) }; // where the roof is highest: there it disturbs the furniture least (tested on 9 roof and brief pairs)
    }
  }
  if (best) return { by: 'new-gable', wall: best.wall, pos: best.pos, width: w };
  const tan = Math.tan((room.pitch * Math.PI) / 180);
  for (const side of room.pitch >= 15 ? ['left', 'right'] : []) {
    if (o ? !outerSides(o, rect).some((s) => s.side === (side === 'left' ? 'W' : 'E') && Math.abs(s.at - (side === 'left' ? 0 : room.width)) < EDGE) : !touches(room, side === 'left' ? 'W' : 'E', rect)) continue;
    const at = (u) => (side === 'left' ? u : room.width - u), u1 = (head - 0.1 - room.kneeWall) / tan, u0 = Math.max(WALLS.outer, Math.min(u1 - 0.6, (1 - room.kneeWall) / tan));
    if (u1 - u0 < 0.5 || (side === 'left' ? u1 > net[2] : room.width - u1 < net[0])) continue;
    for (let pos = (net[1] + net[3]) / 2, k = 0; k < 40; k += 1, pos = (net[1] + net[3]) / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.15) {
      if (pos - w / 2 < net[1] + gap || pos + w / 2 > net[3] - gap) continue;
      if (bays.some((b) => b[1] < pos + w / 2 + gap && b[3] > pos - w / 2 - gap && b[0] < Math.max(at(u0), at(u1)) && b[2] > Math.min(at(u0), at(u1)))) continue;
      if (roofHeight(room, at(u1), pos) < head - 0.15) continue;
      if (o && [u0, u1].some((u) => [pos - w / 2, pos + w / 2].some((y) => depthAt(o, at(u), y) < 0.2))) continue; // the roof ends with the outline
      return { by: 'new-roof', side, pos: +pos.toFixed(2), width: w, rect: [Math.min(at(u0), at(u1)), pos - w / 2, Math.max(at(u0), at(u1)), pos + w / 2] };
    }
  }
  return { by: 'none' };
}

/** A window to add in an outer wall of an outline: any wall the room touches, also the one of a recess or an angled one, as long as the roof above it is high enough. The highest place wins. */
function newWallWindow(room, o, rect, net) {
  const { width: w, head, gap } = NEW_WINDOW;
  let best = null;
  const offer = (h, off, d) => { if (h >= head && (!best || h > best.h + EPS || (h > best.h - EPS && off < best.off))) best = { h, off, d }; };
  for (const s of roomWalls(o, rect, w)) {
    const k = s.side === 'N' || s.side === 'S' ? 0 : 1, sign = s.side === 'N' || s.side === 'W' ? 1 : -1, face = s.at + sign * WALLS.outer, lo = Math.max(s.lo, net[k]), hi = Math.min(s.hi, net[k + 2]), mid = (lo + hi) / 2;
    const taken = (room.windows || []).filter((q) => !q.line && q.wall === s.side && Math.abs(wallLine(room, q) - s.at) < EDGE);
    for (let pos = lo + gap + w / 2; pos <= hi - gap - w / 2 + EPS; pos += 0.1) {
      if (taken.some((q) => Math.abs(q.pos - pos) < (q.width + w) / 2 + gap)) continue;
      if ([pos - w / 2, pos + w / 2].some((p) => (k ? depthAt(o, face, p) : depthAt(o, p, face)) < WALLS.outer - 0.02)) continue; // the next wall begins there
      offer(Math.min(...[pos - w / 2, pos + w / 2].map((p) => (k ? roofHeight(room, face, p) : roofHeight(room, p, face)))), Math.abs(pos - mid), { by: 'new-gable', wall: s.side, pos: +pos.toFixed(2), width: w, at: s.at });
    }
  }
  for (const { edge: e, a, b, len } of angledSides(o, rect, w + 2 * WALLS.outer)) {
    const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], p = (t) => [a[0] + u[0] * t, a[1] + u[1] * t], taken = (room.windows || []).filter((q) => q.line).map((q) => mid2(q.line));
    for (let t = WALLS.outer + w / 2; t <= len - WALLS.outer - w / 2 + EPS; t += 0.1) {
      const line = [p(t - w / 2), p(t + w / 2)], face = line.map(([x, y]) => [x + e.nx * WALLS.outer, y + e.ny * WALLS.outer]), m = p(t);
      if (taken.some((q) => Math.hypot(q[0] - m[0], q[1] - m[1]) < w + gap) || face.some(([x, y]) => x < net[0] || x > net[2] || y < net[1] || y > net[3] || depthAt(o, x, y) < WALLS.outer - 0.02)) continue;
      offer(Math.min(...face.map(([x, y]) => roofHeight(room, x, y))), Math.abs(t - len / 2), { by: 'new-gable', wall: e.wall, pos: +(e.wall === 'N' || e.wall === 'S' ? m[0] : m[1]).toFixed(2), width: w, line: line.map((q) => q.map((v) => +v.toFixed(3))) });
    }
  }
  return best && best.d;
}

/** The roof storey as one plan needs it: its new gable windows added, the windows it has to move taken out. Furniture, checks and drawings use this room. */
export function planRoom(room, plan) {
  const same = (a, b) => a.wall === b.wall && Math.abs(a.pos - b.pos) < 0.02 && a.at === b.at && !a.line === !b.line;
  const gone = plan?.replacedWindows || [], add = Object.values(plan?.daylight || {}).filter((d) => d.by === 'new-gable').map(({ wall, pos, width, at, line }) => ({ wall, pos, width, ...(at === undefined ? {} : { at }), ...(line ? { line } : {}), new: true }));
  const kept = (room.windows || []).filter((w) => w.new || !gone.some((g) => same(g, w)));
  const fresh = add.filter((a) => !kept.some((w) => same(a, w)));
  return fresh.length || kept.length !== (room.windows || []).length ? { ...room, windows: [...kept, ...fresh] } : room;
}

// ---------------------------------------------------------------- slicing tree

function buildTree(ids, rng) {
  if (ids.length === 1) return { leaf: ids[0] };
  const k = 1 + Math.floor(rng() * (ids.length - 1));
  return { a: buildTree(ids.slice(0, k), rng), b: buildTree(ids.slice(k), rng), t: (rng() - 0.5) * 0.16, flip: rng() };
}

const leavesOf = (n, out = []) => { if (n.leaf !== undefined) out.push(n); else { leavesOf(n.a, out); leavesOf(n.b, out); } return out; };
const cutsOf = (n, out = []) => { if (n.leaf === undefined) { out.push(n); cutsOf(n.a, out); cutsOf(n.b, out); } return out; };
const cloneTree = (n) => (n.leaf !== undefined ? { ...n } : { ...n, a: cloneTree(n.a), b: cloneTree(n.b) });

function weight(n, target) { return n.leaf !== undefined ? target[n.leaf] : weight(n.a, target) + weight(n.b, target); }

/** On an outline a cut shares the floor that is there, not the rectangle around it: the place where part a of r has `frac` of the floor. A tree from cutsOnLines() may name a line of the outline instead. */
function floorCut(o, r, along, frac, line) {
  const k = along ? 0 : 1, lo = r[k], hi = r[k + 2];
  if (line !== undefined) {
    const at = (along ? o.xs : o.ys).filter((c) => c > lo + 0.8 && c < hi - 0.8);
    if (at.length) return at[Math.floor(line * at.length)];
  }
  const part = (c) => floorArea(o, along ? [lo, r[1], c, r[3]] : [r[0], lo, r[2], c]), want = frac * floorArea(o, r);
  let a = lo, b = hi;
  for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (part(m) < want) a = m; else b = m; }
  return (a + b) / 2;
}

/** Some cuts of a random tree lie on the lines of the outline, so that rooms end where the building does. */
function cutsOnLines(tree, rng) {
  for (const n of cutsOf(tree)) if (rng() < 0.35) n.line = rng();
  return tree;
}

/** Lay a tree out in a rectangle. `stair` is never crossed by a cut: the cut snaps to its edge. `o` = the outline it lies on, if there is one. */
function layout(n, r, target, stair, out = {}, o = null) {
  if (n.leaf !== undefined) { out[n.leaf] = r; return out; }
  const wa = weight(n.a, target), wb = weight(n.b, target);
  const w = r[2] - r[0], d = r[3] - r[1];
  const along = n.axis ? n.axis === 'x' : (w >= d) === (n.flip >= 0.2); // a tree read from a real flat (shared/seeds.js) says its direction; a random one cuts across the longer side, most of the time
  const frac = Math.min(0.85, Math.max(0.15, wa / (wa + wb) + n.t));
  const lo = along ? r[0] : r[1], hi = along ? r[2] : r[3];
  let c = o ? floorCut(o, r, along, frac, n.line) : lo + frac * (hi - lo);
  if (stair) {
    const s0 = along ? stair[0] : stair[1], s1 = along ? stair[2] : stair[3];
    const o0 = along ? stair[1] : stair[0], o1 = along ? stair[3] : stair[2];
    const r0 = along ? r[1] : r[0], r1 = along ? r[3] : r[2];
    if (o0 < r1 && o1 > r0 && c > s0 && c < s1) {
      const near = c - s0 < s1 - c ? s0 : s1, far = near === s0 ? s1 : s0;
      c = near >= lo + 0.6 && near <= hi - 0.6 ? near : far;
    }
  }
  c = Math.min(hi - 0.6, Math.max(lo + 0.6, c));
  const ra = along ? [r[0], r[1], c, r[3]] : [r[0], r[1], r[2], c];
  const rb = along ? [c, r[1], r[2], r[3]] : [r[0], c, r[2], r[3]];
  layout(n.a, ra, target, stair, out, o);
  layout(n.b, rb, target, stair, out, o);
  return out;
}

// ---------------------------------------------------------------- scoring

const SEVERITY_ORDER = { warn: 0, info: 1 };

/** The name of the outer wall an opening is in. */
export const wallName = (room, d) => (d.line ? 'angled outer wall' : Math.abs(wallLine(room, d) - wallLine(room, { wall: d.wall })) > EDGE || (outlineOf(room) && (d.wall === 'W' || d.wall === 'E')) ? `outer wall on the ${{ N: 'upper', S: 'lower', W: 'left', E: 'right' }[d.wall]} side, at the recess` : `${d.wall === 'N' ? 'upper' : 'lower'} gable wall`);

/** Score one layout (rects by id). Returns { score, parts, findings, routes, rooms }. */
export function scorePlan(roomIn, brief, rects, opts = {}) {
  const room = withOutline(roomIn, opts.boundary), outline = outlineOf(room);
  const rules = opts.rules || DEFAULT_RULES;
  const ids = ['hall', ...brief.rooms.map((r) => r.id)];
  const kind = Object.fromEntries([['hall', 'hall'], ...brief.rooms.map((r) => [r.id, r.type])]);
  const want = Object.fromEntries([['hall', HALL.area], ...brief.rooms.map((r) => [r.id, r.area])]);
  const label = (id) => (id === 'hall' ? 'Stair hall' : `${typeOf(kind[id]).label} (${id})`);
  const findings = [];
  const rooms = ids.map((id) => {
    const rect = rects[id], net = netRect(room, rect); // judged on the room between the walls, not on the rectangle that includes them
    const { counted, gross } = countedArea(room, net, rules), shape = outline ? shapeOf(outline, rect) : null;
    if (shape?.bite && shape.main) { const m = netRect(room, shape.main); return { id, type: kind[id], rect, net, counted, gross, share: gross > 0 ? counted / gross : 0, w: m[2] - m[0], d: m[3] - m[1], main: shape.main, arm: shape.arm }; } // L-shaped: its largest rectangle has to be a good room by itself
    return { id, type: kind[id], rect, net, counted, gross, share: gross > 0 ? counted / gross : 0, w: net[2] - net[0], d: net[3] - net[1] };
  });

  // 1 area: counted against wanted
  let areaS = 0;
  for (const r of rooms) {
    const err = Math.abs(r.counted - want[r.id]) / want[r.id], aim = opts.aim?.[r.id] ?? want[r.id];
    areaS += Math.min(r.counted, aim) / Math.max(r.counted, aim, 1e-9); // a ratio, so twice too big and ten times too big are not the same
    if (err > 0.3 && r.id !== 'hall') findings.push({ room: r.id, severity: 'warn', msg: `${label(r.id)}: ${r.counted.toFixed(1)} m² counted, wanted ${want[r.id].toFixed(0)} m².` });
  }
  areaS /= rooms.length;

  // 2 shape: not too narrow between the walls, not a corridor
  let shapeS = 0, narrowN = 0;
  for (const r of rooms) {
    const t = typeOf(r.type), hi = Math.max(r.w, r.d), maxA = t.maxAspect || 2.5, ratio = hi / Math.min(r.w, r.d);
    let lo = Math.min(r.w, r.d);
    if (outline?.angled && !r.main && r.gross < 0.98 * r.w * r.d) lo = Math.min(lo, r.gross / hi); // cut by an angled wall: its mean width counts
    const narrow = Math.min(1, lo / t.min), aspect = ratio <= maxA ? 1 : Math.max(0, 1 - (ratio - maxA) / maxA);
    shapeS += narrow * narrow * 0.6 + aspect * 0.4;
    if (ratio > maxA * THIN) narrowN += 1; // too thin for a room of its kind
    if (r.id === 'hall' && r.arm < HALL.min + 0.3) { narrowN += 1; findings.push({ room: r.id, severity: 'warn', msg: `The hall is only ${(r.arm - 0.3).toFixed(2)} m wide beside the recess (rule of thumb: at least ${HALL.min} m).` }); }
    if (lo < t.min || (t.minArea && (outline ? r.gross : r.w * r.d) < t.minArea)) narrowN += 1; // narrower than the rule, or smaller than the provisional minimum area (a planning rule of thumb), between the walls
    if (lo < t.min * 0.9) findings.push({ room: r.id, severity: 'warn', msg: `${label(r.id)} is only ${lo.toFixed(2)} m wide between the walls (rule of thumb: at least ${t.min} m).` });
    else if (ratio > maxA * THIN) findings.push({ room: r.id, severity: 'warn', msg: `${label(r.id)} is long and thin (${hi.toFixed(1)} × ${lo.toFixed(1)} m): 95 % of real rooms of its kind are at most ${maxA}:1.` });
  }
  shapeS /= rooms.length;

  // 3 headroom: enough of the room counts
  let headS = 0, headN = 0;
  for (const r of rooms) {
    const need = typeOf(r.type).share;
    if (need <= 0) continue;
    headN += 1;
    headS += Math.min(1, r.share / need);
    if (r.share < need * 0.8) findings.push({ room: r.id, severity: 'warn', msg: `${label(r.id)}: only ${Math.round(r.share * 100)} % of the floor is usable height.` });
  }
  headS = headN ? headS / headN : 1;

  // 4 access graph: doors are shared walls of at least 0.9 m
  const edges = {};
  const edge = (a, b) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (edges[key] !== undefined) return edges[key];
    let e = sharedEdge(rects[a], rects[b]);
    if (!e || e.len < 0.9) e = null;
    else if (outline) { // the stretch of the shared wall that is clear of the outer walls has to hold the door
      const at = e.vertical ? e.mid[0] : e.mid[1], m = e.vertical ? e.mid[1] : e.mid[0], run = clearRun(outline, e.vertical, at, m - e.len / 2 + WALLS.inner / 2, m + e.len / 2 - WALLS.inner / 2);
      e = run[1] - run[0] < DOOR_WIDTH ? null : { ...e, run, mid: e.vertical ? [at, (run[0] + run[1]) / 2] : [(run[0] + run[1]) / 2, at] };
    }
    return (edges[key] = e);
  };
  const adj = Object.fromEntries(ids.map((a) => [a, ids.filter((b) => b !== a && edge(a, b))]));
  const dist = { hall: 0 }, parent = {}, queue = ['hall'];
  while (queue.length) {
    const a = queue.shift();
    for (const b of adj[a]) if (dist[b] === undefined) { dist[b] = dist[a] + 1; parent[b] = a; queue.push(b); }
  }
  let accessS = 0, walkthroughs = 0, detours = 0;
  const routes = {};
  const NO_PASS = new Set(['bedroom', 'child', ...(outline ? ['study'] : []), 'bath', 'wc', 'storage']); // the wings of an outline tempt the search to put a room behind the study
  // a door sits close to the end of its wall, away from the stair, so the open leaf lies against the wall (shared/doors.js)
  const sr = stairRect(room), away = sr ? [(sr[0] + sr[2]) / 2, (sr[1] + sr[3]) / 2] : null;
  const high = (p) => roofHeight(room, p[0], p[1]) >= DOOR_HEAD;
  const doors = Object.keys(parent).map((id) => {
    const e = edge(parent[id], id), width = Math.min(DOOR_WIDTH, e.len), at = opts.doorAt?.[id];
    if (at !== undefined) { // a repair (planRepair.js) says where along the shared wall: 0 = left or upper end, 1 = right or lower end
      const k = e.vertical ? 1 : 0, p = rects[parent[id]], q = rects[id], lo = (e.run ? e.run[0] : Math.max(p[k], q[k]) + 0.1) + width / 2, hi = (e.run ? e.run[1] : Math.min(p[k + 2], q[k + 2]) - 0.1) - width / 2;
      if (hi > lo) { const c = +(lo + at * (hi - lo)).toFixed(3), mid = e.vertical ? [e.mid[0], c] : [c, e.mid[1]]; if (high(mid)) return { a: parent[id], b: id, mid, vertical: e.vertical, width, ...(e.run ? { run: e.run } : {}) }; }
    }
    return { a: parent[id], b: id, mid: placeDoor(e, rects[parent[id]], rects[id], width, away, boundsOf(rects), high), vertical: e.vertical, width, ...(e.run ? { run: e.run } : {}) };
  });
  for (const d of doors) if (!high(d.mid)) findings.push({ room: d.b, severity: 'warn', rule: 'door-height', msg: `The door to ${label(d.b)} stands under the slope: ${roofHeight(room, d.mid[0], d.mid[1]).toFixed(2)} m high, a door needs ${DOOR_HEAD.toFixed(2)} m.` });
  for (const r of rooms) {
    if (r.id === 'hall') continue;
    if (dist[r.id] === undefined) { findings.push({ room: r.id, severity: 'warn', msg: `${label(r.id)} cannot be reached from the stair.` }); continue; }
    const path = [r.id];
    while (parent[path[0]]) path.unshift(parent[path[0]]);
    const pts = [centre(rects.hall)];
    for (let i = 1; i < path.length; i++) pts.push(edge(path[i - 1], path[i]).mid, centre(rects[path[i]]));
    routes[r.id] = pts;
    const through = path.slice(1, -1).filter((p) => NO_PASS.has(kind[p]));
    let s = dist[r.id] === 1 ? 1 : dist[r.id] === 2 ? 0.7 : 0.4;
    if (through.length) {
      walkthroughs += 1;
      s *= 0.25;
      findings.push({ room: r.id, severity: 'warn', rule: 'walkthrough', msg: `To reach ${label(r.id)} you walk through ${label(through[0])}.` });
    } else if (outline && path.length > 2) { // through the living room or the kitchen: possible, and worth saying
      detours += 1;
      findings.push({ room: r.id, severity: 'info', rule: 'detour', msg: `${label(r.id)} has no door to the hall: the way leads through ${label(path[path.length - 2])}.` });
    }
    accessS += s;
  }
  accessS /= Math.max(1, rooms.length - 1);

  // 5 links asked for in the brief
  let linkS = 1;
  if (brief.links.length) {
    linkS = 0;
    for (const [a, b, strength] of brief.links) {
      const e = sharedEdge(rects[a], rects[b]);
      const ok = e && e.len >= (strength === 'must' ? 0.9 : 0.5);
      linkS += ok ? 1 : strength === 'must' ? 0 : 0.2;
      if (!ok) findings.push({ room: a, severity: strength === 'must' ? 'warn' : 'info', rule: 'link', msg: `${label(a)} and ${label(b)} do not share a wall${strength === 'must' ? ' (required)' : ' (wanted)'}.` });
    }
    linkS /= brief.links.length;
  }

  // 6 daylight: a window or a dormer that is there counts in full, a window that would have to be added counts half and is named
  let lightS = 0, lightN = 0, newWindows = 0, dark = 0;
  const daylight = {};
  for (const r of rooms) {
    if (!typeOf(r.type).light) continue;
    lightN += 1;
    const d = daylight[r.id] = daylightOf(room, r.rect, r.net);
    if (d.by === 'window' || d.by === 'dormer') { lightS += 1; continue; }
    if (d.by === 'none') { dark += 1; findings.push({ room: r.id, severity: 'warn', rule: 'no-daylight', msg: `${label(r.id)} has no window, and no place for one.` }); continue; }
    newWindows += 1;
    lightS += 0.5;
    findings.push({ room: r.id, severity: 'warn', rule: 'new-window', msg: `${label(r.id)} has no window yet. It needs a new ${d.by === 'new-gable' ? `window in the ${wallName(room, d)}` : `roof window in the ${d.side} slope`}, about ${d.width.toFixed(1)} m wide.` });
  }
  lightS = lightN ? lightS / lightN : 1;

  // the hall: every square metre of it is missing in a room
  const hallShare = rooms[0].gross / Math.max(1e-9, rooms.reduce((s, r) => s + r.gross, 0));
  if (hallShare > HALL_SHARE) findings.push({ room: 'hall', severity: 'warn', rule: 'hall-share', msg: `The stair hall takes ${rooms[0].gross.toFixed(1)} m², ${Math.round(hallShare * 100)} % of the floor (rule of thumb: at most ${Math.round(HALL_SHARE * 100)} %).` });

  // 7 building code and layout graph (shared/knowledge.js): the height rule of a habitable attic room, wanted and unwelcome neighbours, doors that fight over a corner
  for (const r of rooms) {
    if (!typeOf(r.type).light) continue; // bedroom, child room, living room, kitchen, study
    const sh = shareAbove(room, r.net, LBO.atticHeight);
    if (sh < LBO.atticShare) findings.push({ room: r.id, severity: 'warn', rule: 'lbo-height', msg: `${label(r.id)}: only ${Math.round(sh * 100)} % of the floor is ${LBO.atticHeight.toFixed(2)} m or higher (typical attic rule: ${Math.round(LBO.atticShare * 100)} %; check the Landesbauordnung of your state).` });
  }
  const typed = (t) => ids.filter((id) => kind[id] === t);
  for (const rule of ADJACENCY) {
    const as = typed(rule.a), bs = typed(rule.b);
    if (!as.length || !bs.length) continue;
    if (rule.kind === 'want' && !as.some((x) => bs.some((y) => edge(x, y)))) findings.push({ room: as[0], severity: 'info', rule: 'adjacency', msg: `${label(as[0])} shares no wall with the ${typeOf(rule.b).label.toLowerCase()}: ${rule.why}` });
    if (rule.kind === 'avoid') for (const d of doors) if ((kind[d.a] === rule.a && kind[d.b] === rule.b) || (kind[d.a] === rule.b && kind[d.b] === rule.a)) findings.push({ room: d.b, severity: 'info', rule: 'adjacency', msg: `The door between ${label(d.a)} and ${label(d.b)}: ${rule.why}` });
  }
  for (const [i, j] of swingConflicts({ rooms, doors })) findings.push({ room: doors[j].b, severity: 'warn', rule: 'door-swing', msg: `The doors of ${label(doors[i].b)} and ${label(doors[j].b)} swing into the same corner.` });

  const parts = { area: areaS, shape: shapeS, headroom: headS, access: accessS, links: linkS, light: lightS };
  const W = { area: 0.22, shape: 0.18, headroom: 0.14, access: 0.18, links: 0.18, light: 0.1 };
  // a partition wall that ends on a window cannot be built as drawn: the opening would meet the wall
  const clashes = windowClashes(room, rects);
  for (const c of clashes) findings.push({ room: ids[0], severity: 'warn', rule: 'wall-window', msg: `A partition wall meets the ${outline ? wallName(room, { wall: c.side, at: c.at, line: c.angled }) : `${c.side} wall`} at ${c.c.toFixed(2)} m, inside a window.` });
  // a partition that ends inside a dormer cuts its window in two
  const inDormer = junctions(room, rects).filter((j) => (room.dormers || []).some((d) => { const b = dormerRect(room, d); return (j.side === 'W') === (d.side !== 'right') && (j.side === 'W' || j.side === 'E') && (j.at === undefined || Math.abs(j.at - (j.side === 'W' ? 0 : room.width)) < EDGE) && j.c > b[1] + 0.05 && j.c < b[3] - 0.05; }));
  for (const j of inDormer) findings.push({ room: ids[0], severity: 'warn', rule: 'wall-dormer', msg: `A partition wall ends inside the dormer on the ${j.side === 'W' ? 'left' : 'right'}.` });
  const warns = findings.filter((f) => f.severity === 'warn').length;
  let outsideBoundary = 0; // rooms drawn where the building is not
  if (outline) {
    for (const r of rooms) {
      if (!roomFits(outline, r.rect)) outsideBoundary += 1;
    }
  }
  const score = Math.max(0, Object.keys(W).reduce((s, k) => s + W[k] * parts[k], 0) - 0.03 * warns - 0.06 * narrowN - 0.08 * clashes.length - 0.08 * walkthroughs - 0.25 * outsideBoundary
    - 0.05 * inDormer.length - 0.02 * newWindows - 0.1 * dark - 0.6 * Math.max(0, hallShare - 0.15));
  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return { score, parts, findings, routes, doors, rooms, narrow: narrowN, clashes: clashes.length, walkthroughs, outsideBoundary, ...(outline ? { unreachable: rooms.filter((r) => dist[r.id] === undefined).length, detours } : {}), daylight, newWindows, dark, hallShare };
}

/** What the brief asks for against what the roof can give: counted m2 of the whole floor. */
export function capacity(room, briefIn, rules = DEFAULT_RULES) {
  const brief = sanitizeBrief(briefIn);
  const have = countedArea(room, [0, 0, room.width, room.depth], rules, { walls: true }).counted;
  const need = brief.rooms.reduce((s, r) => s + r.area, 0) + HALL.area;
  return { need, have, ok: need <= have };
}

// ---------------------------------------------------------------- search

function place(room, brief, tree, target) {
  const stair = stairRect(room);
  const foot = [0, 0, room.width, room.depth], o = outlineOf(room);
  for (let k = 0; k < 4; k++) {
    const rects = layout(tree, foot, target, stair, {}, o);
    if (!stair) return rects;
    const sc = centre(stair);
    const holder = Object.keys(rects).find((id) => rects[id][0] <= sc[0] && sc[0] <= rects[id][2] && rects[id][1] <= sc[1] && sc[1] <= rects[id][3]);
    const h = rects.hall;
    if (holder === 'hall') return h[0] <= stair[0] + EPS && h[1] <= stair[1] + EPS && h[2] >= stair[2] - EPS && h[3] >= stair[3] - EPS ? rects : null;
    const leaves = leavesOf(tree);
    const a = leaves.find((l) => l.leaf === 'hall'), b = leaves.find((l) => l.leaf === holder);
    if (!a || !b) return null;
    a.leaf = holder; b.leaf = 'hall';
  }
  return null;
}

const floorOf = (o, rects) => Object.values(rects).reduce((s, r) => s + floorArea(o, r), 0);
/** After a wall moved: do the rooms still fill the same floor? A side that lies half on an outer wall and half on a partition cannot move, and would leave a gap or an overlap behind. */
const sameFloor = (o, a, b) => !o || Math.abs(floorOf(o, a) - floorOf(o, b)) < 0.02;

/** On an outline the wings differ a lot (width, light, way to the hall), so which room goes where matters as much as the walls: rooms trade places as long as the plan gets better. */
function tradePlaces(room, brief, cur, opts) {
  const ids = brief.rooms.map((r) => r.id);
  for (let round = 0; round < 4; round++) {
    let best = cur;
    const rects = Object.fromEntries(cur.rooms.map((r) => [r.id, r.rect]));
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const next = scorePlan(room, brief, { ...rects, [ids[i]]: rects[ids[j]], [ids[j]]: rects[ids[i]] }, opts);
      if (byValidity(next, best) < 0) best = next;
    }
    if (best === cur) break;
    cur = { ...best, from: cur.from, topology: cur.topology };
  }
  return cur;
}

/** Does this side (0 left, 1 upper, 2 right, 3 lower) of a room lie on an outer wall of the outline? Then it stays when the partitions on the same line move. */
const fixedSide = (o, r, e) => !!o && outerSides(o, r, 0.02).some((s) => s.side === 'WNES'[e]);

/**
 * Generate layouts for a brief. Returns the best `keep` different plans, best first:
 * [{ score, parts, findings, routes, rooms }]. Seeded, so the same inputs give the same plans.
 */
/**
 * A partition wall that ends on a window is slid along the outer wall to the nearer edge of the window (plus the wall's half thickness and a clearance), all the rooms on that wall line
 * moving with it, as long as every room stays at least 0.8 m wide and the stair is not cut. Returns the plan scored again (the first one when nothing can be moved).
 */
function repairWindows(room, brief, cur, opts) {
  let rects = Object.fromEntries(cur.rooms.map((r) => [r.id, r.rect.slice()]));
  let res = cur;
  const st = stairRect(room), o = outlineOf(room);
  const half = WALLS.inner / 2 + 0.07;
  for (let it = 0; it < 6; it++) {
    const clash = windowClashes(room, rects)[0];
    if (!clash) break;
    const win = (room.windows || []).find((w) => sameWall(room, clash, w) && hits(clash, w, half));
    if (!win) break;
    const vertical = clash.side === 'N' || clash.side === 'S'; // the wall line runs along y at x = c (or along x at y = c)
    const [k0, k1] = vertical ? [0, 2] : [1, 3];
    const options = [win.pos - win.width / 2 - half, win.pos + win.width / 2 + half].sort((a, b) => Math.abs(a - clash.c) - Math.abs(b - clash.c));
    let moved = null;
    for (const c2 of options) {
      const next = {};
      let ok = true;
      for (const [id, r] of Object.entries(rects)) {
        const n = r.slice();
        for (const k of [k0, k1]) if (Math.abs(n[k] - clash.c) < 0.011 && !fixedSide(o, r, k)) n[k] = c2;
        if (n[2] - n[0] < 0.8 || n[3] - n[1] < 0.8 || (o && !roomFits(o, n))) ok = false;
        if (st && id !== 'hall' && n[0] < st[2] - EPS && st[0] < n[2] - EPS && n[1] < st[3] - EPS && st[1] < n[3] - EPS) ok = false; // never through the stair
        next[id] = n;
      }
      if (ok && sameFloor(o, rects, next)) { moved = next; break; }
    }
    if (!moved) break;
    rects = moved;
    res = scorePlan(room, brief, rects, opts);
  }
  return res;
}

/**
 * Any layout, also one that no tree describes, gets better by sliding its walls: one wall line at a time, all the rooms on it moving along, as long as no room is under 0.8 m and the stair stays
 * inside the hall. Only steps that make the plan better are kept.
 */
export function slideWalls(roomIn, brief, cur, opts, rng, steps) {
  const room = withOutline(roomIn, opts.boundary), st = stairRect(room), size = [room.width, room.depth], o = outlineOf(room);
  for (let n = 0; n < steps; n++) {
    const k = rng() < 0.5 ? 0 : 1, lines = [...new Set(cur.rooms.flatMap((r) => [r.rect[k], r.rect[k + 2]]).filter((c) => c > EDGE && c < size[k] - EDGE))];
    if (!lines.length) continue;
    const c = lines[Math.floor(rng() * lines.length)], c2 = +(c + (rng() - 0.5) * (n % 3 ? 0.5 : 1.6)).toFixed(2), rects = {};
    let ok = true;
    for (const r of cur.rooms) {
      const q = r.rect.slice();
      for (const e of [k, k + 2]) if (Math.abs(q[e] - c) < 0.011 && !fixedSide(o, r.rect, e)) q[e] = c2;
      if (o && !roomFits(o, q)) ok = false;
      if (q[2] - q[0] < 0.8 || q[3] - q[1] < 0.8 || q[k] < -EPS || q[k + 2] > size[k] + EPS) ok = false;
      if (st && (r.id === 'hall' ? q[0] > st[0] + EPS || q[1] > st[1] + EPS || q[2] < st[2] - EPS || q[3] < st[3] - EPS : q[0] < st[2] - EPS && st[0] < q[2] - EPS && q[1] < st[3] - EPS && st[1] < q[3] - EPS)) ok = false;
      rects[r.id] = q;
    }
    if (!ok || !sameFloor(o, Object.fromEntries(cur.rooms.map((r) => [r.id, r.rect])), rects)) continue;
    const next = scorePlan(room, brief, rects, opts);
    if (byValidity(next, cur) < 0) cur = { ...next, from: cur.from, topology: cur.topology };
  }
  return cur;
}

/** Sort order of the generator: inside custom boundary first, then zero narrow/clashes, then zero walk-throughs, then higher score. */
const byValidity = (a, b) =>
  ((a.outsideBoundary || 0) > 0) - ((b.outsideBoundary || 0) > 0)
  || (a.outsideBoundary || 0) - (b.outsideBoundary || 0)
  || (a.unreachable || 0) - (b.unreachable || 0) // known on an outline only: there a wing can be cut off from the hall
  || (a.narrow > 0 || a.clashes > 0) - (b.narrow > 0 || b.clashes > 0)
  || (a.walkthroughs > 0) - (b.walkthroughs > 0)
  || (a.walkthroughs || 0) - (b.walkthroughs || 0)
  || (a.detours || 0) - (b.detours || 0) // also known on an outline only
  || b.score - a.score;

// ---------------------------------------------------------------- packing on an outline that is not a rectangle (shared/outline.js)

/** Place a slicing tree strictly inside `boundRect`, ensuring `hall` contains `stair` if stair lies in `boundRect`. */
function placeInRect(boundRect, idList, target, stair, rng) {
  if (!idList.length) return {};
  if (idList.length === 1) return { [idList[0]]: boundRect.slice() };
  const tree = buildTree(idList, rng);
  const stIn = stair && stair[0] >= boundRect[0] - EPS && stair[2] <= boundRect[2] + EPS && stair[1] >= boundRect[1] - EPS && stair[3] <= boundRect[3] + EPS ? stair : null;
  for (let k = 0; k < 4; k++) {
    const rects = layout(tree, boundRect, target, stIn);
    if (!stIn || !rects.hall) return rects;
    const sc = centre(stIn);
    const holder = Object.keys(rects).find((id) => rects[id][0] <= sc[0] && sc[0] <= rects[id][2] && rects[id][1] <= sc[1] && sc[1] <= rects[id][3]);
    const h = rects.hall;
    if (holder === 'hall') return h[0] <= stIn[0] + EPS && h[1] <= stIn[1] + EPS && h[2] >= stIn[2] - EPS && h[3] >= stIn[3] - EPS ? rects : null;
    const leaves = leavesOf(tree);
    const a = leaves.find((l) => l.leaf === 'hall'), b = leaves.find((l) => l.leaf === holder);
    if (!a || !b) return null;
    a.leaf = holder; b.leaf = 'hall';
  }
  return null;
}

/** Generate room layouts packed 100% strictly inside a non-rectangular boundary polygon (L-shape, T-shape, U-shape, stepped). */
function polygonCandidates(room, brief, target, rng) {
  const decomps = outlineParts(outlineOf(room));
  const st = stairRect(room);
  const stC = st ? centre(st) : null;
  const out = [];

  for (const subRects of decomps) {
    if (!subRects.length) continue;
    // Find which sub-rectangle holds the stair (or largest if none)
    let mainIdx = stC ? subRects.findIndex((r) => r[0] <= stC[0] + EPS && stC[0] <= r[2] + EPS && r[1] <= stC[1] + EPS && stC[1] <= r[3] + EPS) : -1;
    if (mainIdx < 0) mainIdx = subRects.reduce((best, r, i) => (area(r) > area(subRects[best]) ? i : best), 0);
    const areas = subRects.map((r) => area(r));
    const totArea = areas.reduce((s, a) => s + a, 0) || 1;
    const mainRect = subRects[mainIdx];

    // Also try structured corridor-to-seam L-shape packing when there are 2 sub-rectangles!
    if (subRects.length === 2 && brief.rooms.length >= 2) {
      const otherIdx = 1 - mainIdx;
      const otherRect = subRects[otherIdx];
      const seam = sharedEdge(mainRect, otherRect);
      if (seam && seam.len >= 1.2) {
        for (let t = 0; t < 24; t++) {
          const perm = t === 0 ? [...brief.rooms].sort((a, b) => b.area - a.area) : [...brief.rooms].sort(() => rng() - 0.5);
          const otherTargetArea = area(otherRect);
          const otherRooms = [];
          const mainRooms = [];
          let acc = 0;
          for (const r of perm) {
            const ra = target[r.id] || r.area;
            if ((otherRooms.length === 0 || acc + ra * 0.7 <= otherTargetArea) && perm.length - otherRooms.length > 1) {
              otherRooms.push(r);
              acc += ra;
            } else {
              mainRooms.push(r);
            }
          }
          if (!otherRooms.length || !mainRooms.length) continue;
          const rects = {};
          // Slice otherRect perpendicular to seam so rooms touch seam directly, placing habitable rooms at the gable end (y=0 or y=D) for daylight!
          const sliceOtherAlongY = seam.vertical;
          const orderedOther = sliceOtherAlongY
            ? [...otherRooms].sort((a, b) => {
              const touchesNorth = otherRect[1] < 0.1;
              const la = typeOf(a.type).light ? 1 : 0, lb = typeOf(b.type).light ? 1 : 0;
              return touchesNorth ? lb - la : la - lb;
            })
            : otherRooms;
          const oTot = orderedOther.reduce((s, r) => s + (target[r.id] || r.area), 0) || 1;
          let cur = sliceOtherAlongY ? otherRect[1] : otherRect[0];
          orderedOther.forEach((r, idx) => {
            const span = sliceOtherAlongY ? otherRect[3] - otherRect[1] : otherRect[2] - otherRect[0];
            const next = idx === orderedOther.length - 1 ? (sliceOtherAlongY ? otherRect[3] : otherRect[2]) : cur + (span * (target[r.id] || r.area)) / oTot;
            rects[r.id] = sliceOtherAlongY ? [otherRect[0], cur, otherRect[2], next] : [cur, otherRect[1], next, otherRect[3]];
            cur = next;
          });
          // Inside mainRect, build a corridor hall touching the stair AND the shared seam
          const mW = mainRect[2] - mainRect[0], mD = mainRect[3] - mainRect[1];
          const hw = 1.45 + (t % 3) * 0.25;
          if (seam.vertical && mW >= hw + 1.8) {
            // Seam on right or left edge of mainRect -> corridor hugs the seam side (or center if stair requires)
            const seamOnRight = Math.abs(seam.mid[0] - mainRect[2]) < 0.05;
            const seamY1 = seam.mid[1] + seam.len / 2;
            const hx0 = seamOnRight ? Math.min(st ? st[0] : mainRect[2] - hw, mainRect[2] - hw) : mainRect[0];
            const hx1 = seamOnRight ? mainRect[2] : Math.max(st ? st[2] : mainRect[0] + hw, mainRect[0] + hw);
            if (hx0 >= mainRect[0] + 1.6 || mainRect[2] - hx1 >= 1.6) {
              const hy1 = Math.min(mainRect[3], Math.max(seamY1, st ? st[3] + 0.4 : mainRect[1] + mD * 0.55));
              const hallSpan = hy1 < mainRect[3] - 1.8 && mainRooms.length >= 2 ? hy1 : mainRect[3];
              rects.hall = [hx0, mainRect[1], hx1, hallSpan];
              const sideX0 = seamOnRight ? mainRect[0] : hx1;
              const sideX1 = seamOnRight ? hx0 : mainRect[2];
              const rearRoom = hallSpan < mainRect[3] - 1.8 ? mainRooms[0] : null;
              const sideRoomsRaw = rearRoom ? mainRooms.slice(1) : mainRooms;
              // Put habitable rooms on the north gable (y=0) ahead of windowless wet/service rooms
              const sideRooms = [...sideRoomsRaw].sort((a, b) => Number(typeOf(b.type).light) - Number(typeOf(a.type).light));
              if (rearRoom) rects[rearRoom.id] = [mainRect[0], hallSpan, mainRect[2], mainRect[3]];
              const sTot = sideRooms.reduce((s, r) => s + (target[r.id] || r.area), 0) || 1;
              let sy = mainRect[1];
              sideRooms.forEach((r, idx) => {
                const next = idx === sideRooms.length - 1 ? hallSpan : sy + ((hallSpan - mainRect[1]) * (target[r.id] || r.area)) / sTot;
                rects[r.id] = [sideX0, sy, sideX1, next];
                sy = next;
              });
              if (Object.keys(rects).length === brief.rooms.length + 1) out.push(rects);
            }
          } else if (!seam.vertical && mD >= 2.4 && mW >= hw + 2.4) {
            // Seam on bottom edge of mainRect -> vertical ridge corridor running from stair down to seam!
            const stX0 = st ? st[0] : (mainRect[0] + mainRect[2]) / 2 - 0.45;
            const stX1 = st ? st[2] : (mainRect[0] + mainRect[2]) / 2 + 0.45;
            const seamX0 = seam.mid[0] - seam.len / 2, seamX1 = seam.mid[0] + seam.len / 2;
            const cx = Math.min(seamX1 - 0.95, Math.max(seamX0 + 0.95, (stX0 + stX1) / 2));
            let hx0 = Math.min(stX0, cx - hw / 2);
            let hx1 = Math.max(stX1, cx + hw / 2);
            if (hx0 >= mainRect[0] + 1.4 && mainRect[2] - hx1 >= 1.4) {
              rects.hall = [hx0, mainRect[1], hx1, mainRect[3]];
              const half = Math.ceil(mainRooms.length / 2);
              const leftR = mainRooms.slice(0, half), rightR = mainRooms.slice(half);
              if (leftR.length && rightR.length) {
                const fillWing = (wx0, wx1, list) => {
                  const tot = list.reduce((s, r) => s + (target[r.id] || r.area), 0) || 1;
                  let sy = mainRect[1];
                  list.forEach((r, idx) => {
                    const next = idx === list.length - 1 ? mainRect[3] : sy + ((mainRect[3] - mainRect[1]) * (target[r.id] || r.area)) / tot;
                    rects[r.id] = [wx0, sy, wx1, next];
                    sy = next;
                  });
                };
                fillWing(mainRect[0], hx0, leftR);
                fillWing(hx1, mainRect[2], rightR);
                if (Object.keys(rects).length === brief.rooms.length + 1) out.push(rects);
              }
            }
          }
        }
      }
    }

    // General multi-wing slicing-tree packing inside every sub-rectangle (works for L, T, U, stepped polygons)
    for (let trial = 0; trial < 50; trial++) {
      const perm = [...brief.rooms].sort(() => rng() - 0.5);
      const buckets = subRects.map(() => []);
      const bArea = subRects.map((_, i) => (i === mainIdx ? target.hall : 0));
      for (const r of perm) {
        // Assign room to the sub-rectangle with largest remaining capacity fraction
        let bestI = 0, bestSlack = -1e9;
        for (let i = 0; i < subRects.length; i++) {
          const slack = (areas[i] / totArea) - (bArea[i] / Math.max(totArea, 1));
          if (slack > bestSlack) { bestSlack = slack; bestI = i; }
        }
        buckets[bestI].push(r.id);
        bArea[bestI] += target[r.id] || r.area;
      }
      // Every sub-rectangle must hold at least 1 room (or hall) so the polygon is fully tiled
      if (buckets.some((b, i) => b.length === 0 && i !== mainIdx)) continue;
      const merged = {};
      let ok = true;
      for (let i = 0; i < subRects.length; i++) {
        const list = i === mainIdx ? ['hall', ...buckets[i]] : buckets[i];
        const part = placeInRect(subRects[i], list, target, i === mainIdx ? st : null, rng);
        if (!part) { ok = false; break; }
        Object.assign(merged, part);
      }
      if (ok && Object.keys(merged).length === brief.rooms.length + 1) out.push(merged);
    }
  }
  return out;
}

/**
 * Architectural ridge-spine corridor candidates: places the stair hall as a central corridor running along the ridge
 * (highest ceiling headroom), feeding left-wing rooms, right-wing rooms, and an optional full-width rear gable room so
 * every room has an independent door directly off the hall (zero walk-through bedrooms or bathrooms).
 */
function spineCandidates(room, brief, target, rng) {
  const W = room.width, D = room.depth;
  const st = stairRect(room);
  const rooms = brief.rooms;
  if (rooms.length < 2 || W < 4.4 || D < 4.5) return [];

  const out = [];
  const sliceY = (x0, x1, y0, y1, list) => {
    const tot = list.reduce((s, r) => s + (target[r.id] || r.area), 0) || 1;
    let cur = y0;
    const res = {};
    list.forEach((r, i) => {
      const next = i === list.length - 1 ? y1 : cur + ((y1 - y0) * (target[r.id] || r.area)) / tot;
      res[r.id] = [x0, cur, x1, next];
      cur = next;
    });
    return res;
  };
  const sliceX = (x0, x1, y0, y1, list, forcedSplit = null) => {
    if (list.length === 2 && forcedSplit !== null && forcedSplit > x0 + 0.9 && forcedSplit < x1 - 0.9) {
      return { [list[0].id]: [x0, y0, forcedSplit, y1], [list[1].id]: [forcedSplit, y0, x1, y1] };
    }
    const tot = list.reduce((s, r) => s + (target[r.id] || r.area), 0) || 1;
    let cur = x0;
    const res = {};
    list.forEach((r, i) => {
      const next = i === list.length - 1 ? x1 : cur + ((x1 - x0) * (target[r.id] || r.area)) / tot;
      res[r.id] = [cur, y0, next, y1];
      cur = next;
    });
    return res;
  };

  // Gable window forbidden x-intervals so corridor/rear walls never end inside a window
  const winSpans = (wall) => (room.windows || [])
    .filter((w) => w.wall === wall)
    .map((w) => [w.pos - w.width / 2 - 0.14, w.pos + w.width / 2 + 0.14]);
  const nWins = winSpans('N');
  const sWins = winSpans('S');
  const clearOf = (x, spans, dir) => {
    let v = x;
    for (const [lo, hi] of spans) {
      if (v > lo && v < hi) v = dir < 0 ? lo : hi;
    }
    return v;
  };

  // Corridor x-bounds centered on the stair opening (or ridge)
  const stX0 = st ? st[0] : W / 2 - 0.45, stX1 = st ? st[2] : W / 2 + 0.45;
  const stY1 = st ? st[3] : 2.2;
  const minWing = W >= 7.0 ? 1.8 : 1.55;

  const tryConfig = (hx0In, hx1In, hy1, leftList, rightList, rearList, rearSplit = null) => {
    // Snap corridor walls clear of N gable windows (and S windows if full-depth)
    const fullDepth = rearList.length === 0;
    let hx0 = clearOf(hx0In, nWins, -1);
    let hx1 = clearOf(hx1In, nWins, +1);
    if (fullDepth) {
      hx0 = clearOf(hx0, sWins, -1);
      hx1 = clearOf(hx1, sWins, +1);
    }
    if (hx0 < minWing || W - hx1 < minWing || hy1 < Math.max(2.4, stY1 + 0.25)) return;
    if (st && (hx0 > stX0 + 0.01 || hx1 < stX1 - 0.01 || hy1 < stY1 - 0.01)) return;
    const rects = { hall: [hx0, 0, hx1, hy1] };
    if (leftList.length) Object.assign(rects, sliceY(0, hx0, 0, fullDepth ? D : hy1, leftList));
    if (rightList.length) Object.assign(rects, sliceY(hx1, W, 0, fullDepth ? D : hy1, rightList));
    if (rearList.length) {
      if (hy1 >= D - 1.6) return;
      let split = rearSplit;
      if (rearList.length === 2) {
        const a0 = target[rearList[0].id] || rearList[0].area;
        const a1 = target[rearList[1].id] || rearList[1].area;
        const ideal = (W * a0) / (a0 + a1);
        // Clamp split inside [hx0 + 0.94, hx1 - 0.94] so BOTH rear rooms get a >= 0.9 m direct door to the hall!
        if (hx1 - hx0 >= 1.90) {
          split = Math.max(hx0 + 0.95, Math.min(hx1 - 0.95, split ?? ideal));
          // Avoid ending the rear partition inside an S gable window when possible
          const sHit = sWins.find(([lo, hi]) => split > lo && split < hi);
          if (sHit) {
            if (sHit[0] >= hx0 + 0.94) split = sHit[0];
            else if (sHit[1] <= hx1 - 0.94) split = sHit[1];
          }
        }
      }
      Object.assign(rects, sliceX(0, W, hy1, D, rearList, split));
    }
    if (Object.keys(rects).length !== rooms.length + 1) return;
    out.push(rects);
  };

  // Architectural priority sort: large habitable rooms first, compact wet/service rooms last
  const isWetOrCompact = (r) => r.type === 'bath' || r.type === 'wc' || r.type === 'storage';
  const sorted = [...rooms].sort((a, b) => Number(isWetOrCompact(a)) - Number(isWetOrCompact(b)) || b.area - a.area);
  const hallWidths = W >= 7.2 ? [1.65, 2.0, 2.35] : [1.45, 1.85, 2.05];
  const shifts = [0, -0.45, 0.45, -0.8, 0.8];

  for (let trial = 0; trial < 24; trial++) {
    const hw = hallWidths[trial % hallWidths.length];
    const sh = shifts[Math.floor(trial / 3) % shifts.length];
    const cx = Math.min(W - minWing - hw / 2, Math.max(minWing + hw / 2, (stX0 + stX1) / 2 + sh));
    let hx0 = Math.min(stX0, cx - hw / 2);
    let hx1 = Math.max(stX1, cx + hw / 2);
    if (hx1 - hx0 < hw) {
      const pad = (hw - (hx1 - hx0)) / 2;
      hx0 = Math.max(minWing, hx0 - pad);
      hx1 = Math.min(W - minWing, hx1 + pad);
    }

    const perm = trial < 4 ? sorted : [...rooms].sort(() => rng() - 0.5);

    // Variant A: Full-depth ridge corridor (wider hall keeps aspect ratio <= 5.0 -> 0 narrow, 0 walk-throughs)
    const half = Math.ceil(perm.length / 2);
    const fullHw = Math.max(hw, +(D / 4.8).toFixed(2));
    if (W - fullHw >= minWing * 2) {
      const fhx0 = Math.max(minWing, Math.min(stX0, (stX0 + stX1) / 2 - fullHw / 2));
      const fhx1 = Math.min(W - minWing, Math.max(stX1, fhx0 + fullHw));
      tryConfig(fhx0, fhx1, D, perm.slice(0, half), perm.slice(half), []);
    }

    // Variant B: T-corridor with 1 rear gable room (largest bedroom/living spans the south gable)
    if (perm.length >= 3) {
      const rearIdx = trial % 3 === 0 ? perm.findIndex((r) => r.type === 'bedroom' || r.type === 'living') : 0;
      const ri = rearIdx >= 0 ? rearIdx : 0;
      const rear = [perm[ri]];
      const rest = perm.filter((_, i) => i !== ri);
      const lh = Math.ceil(rest.length / 2);
      const rearFrac = Math.min(0.45, Math.max(0.28, ((target[rear[0].id] || rear[0].area) / (W * D)) * 1.15));
      tryConfig(hx0, hx1, +(D * (1 - rearFrac)).toFixed(2), rest.slice(0, lh), rest.slice(lh), rear);
    }

    // Variant C: T-corridor with 2 rear gable rooms (both guaranteed >= 0.95 m door wall to the hall!)
    if (perm.length >= 4) {
      const rear = perm.slice(0, 2);
      const rest = perm.slice(2);
      // Put wider/habitable side room in wider wing, compact/wet room in narrower wing
      const restOrdered = rest.length === 2 && hx0 < W - hx1
        ? [rest[1], rest[0]]
        : rest;
      const lh = Math.ceil(restOrdered.length / 2);
      const rearSum = (target[rear[0].id] || rear[0].area) + (target[rear[1].id] || rear[1].area);
      const rearFrac = Math.min(0.54, Math.max(0.36, (rearSum / (W * D)) * 1.05));
      const hy1 = +(D * (1 - rearFrac)).toFixed(2);
      // Ensure corridor spans >= 1.95 m (and clears S window if possible) so both rear rooms get direct doors
      const tHw = Math.max(1.98, hx1 - hx0);
      for (const side of [0, -1, 1]) {
        let tx0 = side === 0 ? Math.min(stX0, (hx0 + hx1) / 2 - tHw / 2)
          : side < 0 ? Math.max(minWing, stX1 - tHw)
            : Math.min(stX0, W - minWing - tHw);
        let tx1 = tx0 + tHw;
        if (tx1 > W - minWing) { tx1 = W - minWing; tx0 = tx1 - tHw; }
        if (tx0 < minWing) { tx0 = minWing; tx1 = tx0 + tHw; }
        // If S window exists, try extending corridor slightly past one side of S window so rear split avoids window clash
        const sW = sWins[0];
        if (sW && side !== 0) {
          if (side > 0 && sW[1] + 0.96 <= W - minWing) tx1 = Math.max(tx1, sW[1] + 0.96);
          if (side < 0 && sW[0] - 0.96 >= minWing) tx0 = Math.min(tx0, sW[0] - 0.96);
        }
        tryConfig(tx0, tx1, hy1, restOrdered.slice(0, lh), restOrdered.slice(lh), rear);
      }
    }
  }
  return out;
}

// what is dropped first when even the minimum areas do not fit the roof: the least important rooms
const DROP_ORDER = ['storage', 'study', 'wc', 'child', 'kitchen', 'living', 'bath', 'bedroom'];

/**
 * A brief that asks for more than the roof gives is made to fit, so the plan is functional and not only drawn: the wanted areas are scaled down towards the minimum areas of their types; if even
 * the minima do not fit, the least important rooms are dropped one by one. Returns { brief, notes }: a plain sentence for every change, shown to the user. opts.fit === false skips it.
 */
export function fitToRoof(roomIn, briefIn, slack = 0.9, boundary = null) {
  const room = withOutline(roomIn, boundary);
  const brief = sanitizeBrief(briefIn);
  const notes = [];
  const have = capacity(room, brief).have;
  const budget = have * slack - HALL.area; // what is left for the rooms: walls, circulation and the hall take the rest
  const minOf = (r) => typeOf(r.type).minArea || 2;
  let rooms = brief.rooms.map((r) => ({ ...r }));
  let links = brief.links;
  while (rooms.length > 1 && rooms.reduce((s, r) => s + minOf(r), 0) > budget) {
    let k = -1, best = 99;
    rooms.forEach((r, i) => { const rank = DROP_ORDER.indexOf(r.type); if (k < 0 || rank < best || (rank === best && r.area < rooms[k].area)) { best = rank; k = i; } });
    const id = rooms[k].id;
    notes.push(`${typeOf(rooms[k].type).label} left out: the roof gives only ${have.toFixed(0)} m² of usable floor.`);
    rooms.splice(k, 1);
    links = links.filter((l) => l[0] !== id && l[1] !== id);
  }
  const want = rooms.reduce((s, r) => s + r.area, 0);
  if (want > budget) {
    const floor = rooms.reduce((s, r) => s + minOf(r), 0), spare = Math.max(1e-9, want - floor);
    const k = Math.max(0, Math.min(1, (budget - floor) / spare));
    rooms = rooms.map((r) => ({ ...r, area: +(minOf(r) + Math.max(0, r.area - minOf(r)) * k).toFixed(1) }));
    notes.push(`The wanted ${want.toFixed(0)} m² were scaled down to ${Math.max(budget, floor).toFixed(0)} m² to fit the roof.`);
  }
  return { brief: { ...brief, rooms, links }, notes };
}

/** Where the floor goes that nobody asked for: to the rooms to live in, in proportion. A WC of 17 m² helps no one. Wanted areas stay as they are in the messages. */
export function aimAreas(room, brief) {
  const spare = 0.85 * countedArea(room, netRect(room, [0, 0, room.width, room.depth])).counted - 6 - brief.rooms.reduce((s, r) => s + r.area, 0);
  const live = brief.rooms.filter((r) => typeOf(r.type).light), sum = live.reduce((s, r) => s + r.area, 0);
  return Object.fromEntries(brief.rooms.map((r) => [r.id, r.area + (spare > 0 && live.includes(r) ? (spare * r.area) / sum : 0)]));
}

export function generatePlans(roomRaw, briefIn, optsIn = {}) {
  let opts = optsIn;
  const roomIn = withOutline(roomRaw, opts.boundary), o = outlineOf(roomIn); // on an outline every layout is cut to it: rooms end at its walls, and what does not fit is thrown away
  // opts.moveWindows: search as if the gables were blank; the windows that no partition hits are put back at the end, the others have to move and the plan says so
  const room = opts.moveWindows ? { ...roomIn, windows: (roomIn.windows || []).filter((w) => w.wall === 'E' || w.wall === 'W') } : roomIn;
  const fit = opts.fit === false ? { brief: sanitizeBrief(briefIn), notes: [] } : fitToRoof(room, briefIn, opts.slack);
  const brief = fit.brief;
  if (!brief.rooms.length) return [];
  const { seed = 1, tries = 300, keep = 3, refine = 40 } = opts;
  const rng = mulberry32(seed);
  const target = { hall: Math.max(HALL.area, (stairRect(room) ? area(stairRect(room)) : 0) + 1.5) };
  opts = { ...opts, aim: aimAreas(room, brief) };
  for (const r of brief.rooms) target[r.id] = opts.aim[r.id] / 0.8; // gross a little above counted
  const ids = ['hall', ...brief.rooms.map((r) => r.id)];
  const pool = [];
  const sample = (n) => {
    for (let i = 0; i < n; i++) {
      const order = [...ids].sort(() => rng() - 0.5);
      const tree = o ? cutsOnLines(buildTree(order, rng), rng) : buildTree(order, rng);
      const aim = o && rng() < 0.5 ? { ...target, hall: target.hall * (1.3 + 1.7 * rng()) } : target; // the wings of an outline often need a longer hall than the stair does
      const rects = trimRects(room, place(room, brief, tree, aim));
      if (!rects) continue;
      pool.push({ tree, aim, ...scorePlan(room, brief, rects, opts) });
    }
  };
  sample(tries);
  // real flats as starting layouts (shared/seeds.js): their trees compete with the random ones and carry the flat they come from
  for (const seed of opts.seeds === false ? [] : seedTrees(room, brief, { max: opts.seedMax ?? 10 })) {
    const rects = trimRects(room, place(room, brief, seed.tree, target));
    if (rects) pool.push({ tree: seed.tree, from: seed.from, ...scorePlan(room, brief, rects, opts) });
  }
  // architectural ridge-spine corridor candidates (central hall under the ridge -> direct door to every room, zero walk-throughs)
  if (opts.spine !== false) {
    for (const spine of spineCandidates(room, brief, target, rng)) {
      const rects = trimRects(room, spine);
      if (rects) pool.push({ tree: null, from: null, topology: 'ridge-spine', ...scorePlan(room, brief, rects, opts) });
    }
  }
  // on an outline: rooms packed wing by wing
  if (o) {
    for (const wings of polygonCandidates(room, brief, target, rng)) {
      const rects = trimRects(room, wings);
      if (rects) pool.push({ tree: null, from: null, topology: 'polygon-fit', ...scorePlan(room, brief, rects, opts) });
    }
  }
  // no layout without a too-small room or a wall on a window yet: look harder before giving up (a brief that cannot fit stays flagged: the findings say which room)
  if (!pool.some((p) => !(p.narrow > 0 || p.clashes > 0))) sample(opts.hardTries ?? tries * 4);
  else if (o && !pool.some((p) => !(p.narrow > 0 || p.clashes > 0 || p.walkthroughs || p.unreachable || p.detours))) sample(opts.hardTries ?? tries * 4); // on an outline: also when no room plan has a door to the hall for every room
  pool.sort(byValidity);
  const sig = (p) => p.rooms.map((r) => centre(r.rect).map((v) => Math.round(v)).join(',')).join('|');
  const takeUnique = (arr, limit) => {
    const picked = [], seenSig = new Set();
    for (const p of arr) {
      const s = sig(p);
      if (seenSig.has(s)) continue;
      seenSig.add(s);
      picked.push(p);
      if (picked.length >= limit) break;
    }
    return picked;
  };
  const spineCap = Math.min(8, Math.max(keep * 2, 6));
  const treeCap = Math.min(12, Math.max(keep * 2, 8));
  const polyCap = o ? Math.max(keep * 3, 10) : 0;
  // Give polygon-fit, ridge-spine corridors, slicing trees, AND real-flat MSD seeds balanced slots into refinement so none starves another
  const nonSpine = pool.filter((p) => p.topology !== 'ridge-spine' && p.topology !== 'polygon-fit');
  const msdSeeds = takeUnique(nonSpine.filter((p) => p.from), 2);
  const topNonSpine = takeUnique(nonSpine, treeCap);
  const best = [
    ...(polyCap ? takeUnique(pool.filter((p) => p.topology === 'polygon-fit'), polyCap) : []),
    ...takeUnique(pool.filter((p) => p.topology === 'ridge-spine'), spineCap),
    ...topNonSpine,
    ...msdSeeds.filter((m) => !topNonSpine.includes(m)),
  ];
  for (let k = 0; k < best.length; k++) {
    let cur = best[k];
    // a layout that still has a room too small or a wall on a window keeps being nudged, up to six times as long: a valid one is worth the time
    if (cur.tree) {
      for (let i = 0; i < refine * ((cur.narrow > 0 || cur.clashes > 0) ? 6 : 1); i++) {
        if (i >= refine && !(cur.narrow > 0 || cur.clashes > 0)) break;
        const tree = cloneTree(cur.tree);
        const cuts = cutsOf(tree);
        if (!cuts.length) break;
        const cut = cuts[Math.floor(rng() * cuts.length)];
        cut.t += (rng() - 0.5) * 0.14;
        const rects = trimRects(room, place(room, brief, tree, cur.aim || target));
        if (!rects) continue;
        const next = { tree, aim: cur.aim, from: cur.from, ...scorePlan(room, brief, rects, opts) };
        if (byValidity(next, cur) < 0) cur = next;
      }
    }
    const fixed = repairWindows(room, brief, cur, opts);
    if (fixed !== cur) { fixed.from = cur.from; fixed.topology = cur.topology; }
    best[k] = slideWalls(room, brief, byValidity(fixed, cur) < 0 ? fixed : cur, opts, rng, refine * 2);
    if (o) { // trade places, then set the walls for the new places; longer while something is still wrong
      const wrong = (p) => p.unreachable || p.walkthroughs || p.narrow || p.clashes || p.detours;
      for (let turn = 0; turn < (wrong(best[k]) ? 3 : 1); turn++) best[k] = slideWalls(room, brief, tradePlaces(room, brief, best[k], opts), opts, rng, refine * 2);
    }
    if (opts.moveWindows) {
      const rects = Object.fromEntries(best[k].rooms.map((r) => [r.id, r.rect])), all = roomIn.windows || [];
      const moved = all.filter((w) => windowClashes({ ...room, windows: [w] }, rects).length);
      const again = scorePlan({ ...room, windows: all.filter((w) => !moved.includes(w)) }, brief, rects, opts);
      for (const w of moved) again.findings.unshift({ room: 'hall', severity: 'warn', rule: 'window-moved', msg: `The window in the ${wallName(room, w)} has to move: a partition wall ends there. The rooms beside it get their own windows.` });
      best[k] = { ...again, score: Math.max(0, again.score - 0.05 * moved.length), from: best[k].from, topology: best[k].topology, replacedWindows: moved };
    }
  }
  best.sort(byValidity);
  const out = [];
  const seen = new Set();
  for (const p of best) {
    const s = sig(p);
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(p);
    if (out.length >= keep) break;
  }
  const bad = (p) => p.narrow > 0 || p.clashes > 0;
  const kept = out.some((p) => !bad(p)) ? out.filter((p) => !bad(p)) : out; // when a functional layout exists, the ones that are not are not offered
  let result = kept.map(({ tree, aim, from, topology, ...rest }) => ({ ...rest, inspiredBy: from || null, topology: topology || 'slicing-tree', adjusted: fit.notes, fitted: { rooms: brief.rooms, links: brief.links } })); // eslint-disable-line no-unused-vars
  // on an outline one search can end with a room behind another one: up to two more from other starts before that stays
  const stuck = (p) => bad(p) || p.unreachable > 0 || p.walkthroughs > 0;
  for (let k = 1; o && k <= 2 && !opts._inner && result.length && stuck(result[0]); k++) {
    const more = generatePlans(room, brief, { ...opts, seed: seed + 101 * k, fit: false, _inner: true });
    result = [...result, ...more.map((p) => ({ ...p, adjusted: fit.notes }))].sort(byValidity).slice(0, keep);
  }
  // still a room too small or a wall on a window after the whole search: a functional plan with a little less is better than a drawn one that is not. In this order: every wanted area 15 % smaller;
  // a gable window moved, so that a partition can end there; then the least important room left out, at most three, each time first with the windows as they are. The plan says what was changed.
  // The first valid layout wins; if none is found the best effort stays, with its warnings.
  if (result.length && bad(result[0]) && !opts._inner && opts.degrade !== false) {
    const attempt = (b, more = {}) => { const p = generatePlans(room, b, { ...opts, fit: false, _inner: true, ...more }); return p.length && !bad(p[0]) ? p : null; };
    const gables = (room.windows || []).some((w) => w.wall === 'N' || w.wall === 'S');
    let b = { ...brief, rooms: brief.rooms.map((r) => ({ ...r, area: Math.max(typeOf(r.type).minArea || 2, +(r.area * 0.85).toFixed(1)) })) };
    const notes = [];
    if (JSON.stringify(b.rooms) !== JSON.stringify(brief.rooms)) notes.push('Every wanted area was reduced by 15 % to get a layout whose rooms are big enough.');
    for (let dropped = 0; dropped <= 3; dropped++) {
      if (dropped) {
        if (b.rooms.length < 2) break;
        let k = -1, rank = 99;
        b.rooms.forEach((r, i) => { const q = DROP_ORDER.indexOf(r.type); if (k < 0 || q < rank || (q === rank && r.area < b.rooms[k].area)) { rank = q; k = i; } });
        const { id, type } = b.rooms[k];
        b = { ...b, rooms: b.rooms.filter((_, i) => i !== k), links: b.links.filter((l) => l[0] !== id && l[1] !== id) };
        notes.push(`${typeOf(type).label} left out: no layout with all the rooms had rooms big enough.`);
      }
      const again = attempt(b) || (gables ? attempt(b, { moveWindows: true }) : null);
      if (again) return again.map((p) => ({ ...p, adjusted: [...fit.notes, ...notes, ...(p.adjusted || [])] }));
    }
  }
  return result;
}

/** Score a layout drawn by hand: `rects` has a rectangle for the hall and for every room of the brief. Returns null until all are placed. */
export function planFromRects(room, briefIn, rects, opts = {}) {
  const brief = sanitizeBrief(briefIn);
  if (!rects.hall || brief.rooms.some((r) => !rects[r.id])) return null;
  return scorePlan(room, brief, rects, opts);
}

/** The fixed hall around the stair opening that the puzzle starts with: the stair plus a landing. */
export function hallRect(room) {
  const s = stairRect(room);
  if (!s) return [Math.max(0, +(room.width / 2 - 0.9).toFixed(2)), 0, Math.min(room.width, +(room.width / 2 + 0.9).toFixed(2)), Math.min(room.depth, 2.4)];
  return [Math.max(0, s[0] - 0.5), Math.max(0, s[1]), Math.min(room.width, s[2] + 0.5), Math.min(room.depth, s[3] + 1)];
}
