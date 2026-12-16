// How a partition door sits and opens: one rule for the plan builder (where the door goes), the technical plan (how it is drawn), the furniture (the swing stays
// free) and the checks. Plain data in, plain data out (browser, Node, tests). A door of a plan: { a, b, mid:[x,y], vertical, width }, a = the room on the stair
// side, b = the room behind the door. On an outline that is not a rectangle it also has run: [lo, hi], the stretch of its wall clear of the outer walls.
//
// The rule (Neufert, circulation): a door opens into the room behind it, is hinged next to a wall end so that the open leaf lies against that wall, and nothing
// stands inside its swing. A door in the middle of a wall, opening into the hall, leaves a pocket on each side of the leaf and takes the hall away.
import { NEUFERT, WALLS } from './knowledge.js';

export const DOOR_WIDTH = NEUFERT.doorLeaf;
const END_GAP = 0.25; // the opening starts at least this far from the end of the wall run: the frame and a strip of wall beside it

const EDGE = 0.02;

/** The footprint of a plan, [x0, y0, x1, y1]: the rectangles of all its rooms together. */
export const boundsOf = (rects) => {
  const v = Object.values(rects);
  return v.length ? [Math.min(...v.map((r) => r[0])), Math.min(...v.map((r) => r[1])), Math.max(...v.map((r) => r[2])), Math.max(...v.map((r) => r[3]))] : null;
};

/**
 * The run of the wall two rooms share, along the wall: [lo, hi] (y for a vertical wall, x for a horizontal one). With `bounds` (boundsOf) it is the CLEAR run: an end on the footprint
 * line loses the outer wall (WALLS.outer), every other end half a partition wall, so a door never starts inside a wall.
 */
export const sharedRun = (ra, rb, vertical, bounds = null) => {
  const lo = vertical ? Math.max(ra[1], rb[1]) : Math.max(ra[0], rb[0]);
  const hi = vertical ? Math.min(ra[3], rb[3]) : Math.min(ra[2], rb[2]);
  if (!bounds) return [lo, hi];
  const [bmin, bmax] = vertical ? [bounds[1], bounds[3]] : [bounds[0], bounds[2]];
  return [lo + (lo <= bmin + EDGE ? WALLS.outer : WALLS.inner / 2), hi - (hi >= bmax - EDGE ? WALLS.outer : WALLS.inner / 2)];
};

/**
 * The centre of a door on the wall two rooms share (`edge` = sharedEdge() of the plan builder). A door goes close to the end of the wall that is farther from
 * `away` (the stair), so its leaf can lie against the wall behind it; a wall too short for that keeps the door in the middle. `fits(p)` = the roof is high enough for a door at p: a door that would
 * stand under the slope moves along the wall to where it fits.
 */
export function placeDoor(edge, ra, rb, width = DOOR_WIDTH, away = null, bounds = null, fits = null) {
  const [lo, hi] = edge.run || sharedRun(ra, rb, edge.vertical, bounds);
  const pt = (s) => (edge.vertical ? [edge.mid[0], s] : [s, edge.mid[1]]);
  const a = pt(lo + END_GAP + width / 2), b = pt(hi - END_GAP - width / 2), far = (p) => (away ? Math.hypot(p[0] - away[0], p[1] - away[1]) : 0);
  const first = hi - lo < width + 2 * END_GAP ? edge.mid : !away || far(a) >= far(b) ? a : b;
  if (!fits || fits(first)) return first;
  // under the slope there: the nearest place along the wall where the door has its height
  let best = null;
  for (let s = lo + width / 2; s <= hi - width / 2 + 1e-6; s += 0.05) { const p = pt(+s.toFixed(3)), off = Math.hypot(p[0] - first[0], p[1] - first[1]); if (fits(p) && (!best || off < best.off)) best = { p, off }; }
  return best ? best.p : first;
}

/**
 * The swing of a door. Returns
 *   rect    the square the leaf sweeps, [x0, y0, x1, y1]: the opening times the width of the leaf, on the side of room b
 *   side    +1 / -1: which side of the wall (seen along it, in the direction of increasing x or y) the leaf opens to; +1 = left of that direction
 *   hinge   0 hinged at the start of the opening, 1 at its end: the end nearer to the end of the wall run
 *   into    the id of the room it opens into
 */
export function doorSwing(door, rects) {
  const w = door.width || DOOR_WIDTH, ra = rects[door.a], rb = rects[door.b];
  const [lo, hi] = door.run || sharedRun(ra, rb, door.vertical, boundsOf(rects));
  const along = door.vertical ? door.mid[1] : door.mid[0], c = door.vertical ? door.mid[0] : door.mid[1];
  const s0 = along - w / 2, s1 = along + w / 2;
  const hinge = s0 - lo <= hi - s1 ? 0 : 1;
  const bPlus = door.vertical ? (rb[0] + rb[2]) / 2 > c : (rb[1] + rb[3]) / 2 > c; // room b lies on the + side of the wall (x for a vertical wall, y for a horizontal one)
  const reach = bPlus ? [c, c + w] : [c - w, c];
  const rect = door.vertical ? [reach[0], s0, reach[1], s1] : [s0, reach[0], s1, reach[1]];
  const side = door.vertical ? (bPlus ? -1 : 1) : (bPlus ? 1 : -1); // the left of "increasing y" is -x, the left of "increasing x" is +y
  return { rect, side, hinge, into: door.b, w };
}

const APPROACH = 0.6; // m of free floor in front of a door that leads on from a room

/** The swing squares of all the doors of a plan. */
export const swingRects = (plan) => freeRects(plan).slice(0, doorsOf(plan).length);
const doorsOf = (plan) => { const ids = new Set((plan.rooms || []).map((r) => r.id)); return (plan.doors || []).filter((d) => ids.has(d.a) && ids.has(d.b)); };

/** Where nothing may stand, ready for the furniture engine (room.swings): the swing squares, and after them the floor in front of every door that is reached through another room. */
export function freeRects(plan) {
  const rects = Object.fromEntries((plan.rooms || []).map((r) => [r.id, r.rect]));
  const doors = doorsOf(plan).map((d) => ({ d, s: doorSwing(d, rects) }));
  return [...doors.map(({ s }) => s.rect), ...doors.filter(({ d }) => d.a !== 'hall').map(({ d, s: { rect: [x0, y0, x1, y1] } }) => (d.vertical
    ? (x0 < d.mid[0] - 0.01 ? [x1, y0, x1 + APPROACH, y1] : [x0 - APPROACH, y0, x0, y1])
    : (y0 < d.mid[1] - 0.01 ? [x0, y1, x1, y1 + APPROACH] : [x0, y0 - APPROACH, x1, y0])))];
}

/**
 * How a bed stands to the doors of its room, 0 = best. The head belongs on a wall perpendicular to the wall with the door: one sees the door from the bed, and nobody walks into its side.
 *   0  head on a perpendicular wall   1  head on the wall opposite the door   2  head on the wall of the door, away from it   3  beside a door (less than BED_OFF from its swing)
 * `doors` = roomDoors() of that room, `body` = the rectangle of the bed, `rot` as in the engine (0 head at y min, 1 x max, 2 y max, 3 x min). Without a door: 0.
 */
export const BED_OFF = 0.5;
export function bedToDoors(doors, body, rot) {
  if (!doors?.length) return 0;
  const gap = (r) => Math.hypot(Math.max(0, r[0] - body[2], body[0] - r[2]), Math.max(0, r[1] - body[3], body[1] - r[3]));
  if (doors.some((d) => gap(d.swing) < BED_OFF - 1e-6)) return 3;
  const d = doors.find((q) => q.entry) || doors[0];
  if ((rot % 2 === 1) !== d.vertical) return 0; // rot 1 and 3: the head is on a vertical wall
  return (rot === 0 || rot === 3) === d.low ? 2 : 1;
}

/** The doors of one room for bedToDoors: their swing (on whichever side of the wall it lies), the direction of their wall, whether that wall is the one at the low end of the room, and which one leads in from the hall side. */
export function roomDoors(plan, id) {
  const rects = Object.fromEntries((plan.rooms || []).map((r) => [r.id, r.rect])), r = rects[id];
  return r ? doorsOf(plan).filter((d) => d.a === id || d.b === id).map((d) => ({
    swing: doorSwing(d, rects).rect, vertical: !!d.vertical, entry: d.b === id, low: Math.abs(d.vertical ? d.mid[0] - r[0] : d.mid[1] - r[1]) < Math.abs(d.vertical ? d.mid[0] - r[2] : d.mid[1] - r[3]),
  })) : [];
}

const overlap = (a, b) => a[0] < b[2] - 1e-6 && b[0] < a[2] - 1e-6 && a[1] < b[3] - 1e-6 && b[1] < a[3] - 1e-6;

/** Pairs of doors whose swings overlap (two leaves in the same corner of the floor), as [i, j] indices into plan.doors. */
export function swingConflicts(plan) {
  const rects = Object.fromEntries((plan.rooms || []).map((r) => [r.id, r.rect]));
  const sw = (plan.doors || []).map((d) => (rects[d.a] && rects[d.b] ? doorSwing(d, rects).rect : null));
  const out = [];
  for (let i = 0; i < sw.length; i++) for (let j = i + 1; j < sw.length; j++) if (sw[i] && sw[j] && overlap(sw[i], sw[j])) out.push([i, j]);
  return out;
}
