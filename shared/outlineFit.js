// A roof storey put on an outline that is not a rectangle (shared/outline.js): its windows, doors, dormers and stair were set for the full rectangle, so the ones that now hang in the air move to the
// nearest place where the building can hold them, or go. Every change is said in a sentence. Pure functions of plain data (browser, Node, tests).
import { dormerRect, roofHeight, stairRect, wallLine } from './engine.js';
import { WALLS } from './knowledge.js';
import { cleanOutline, depthAt, dropLegs, outlineOf, standsClear } from './outline.js';

const EDGE = 0.02, STEP = 0.1;
const r2 = (v) => +v.toFixed(2);
const UPRIGHT = 2.0; // m of height over a stair opening and in a door
const span = (from, to, step = STEP) => (to < from - 1e-6 ? [] : Array.from({ length: Math.floor((to - from) / step + 1e-6) + 1 }, (_, i) => r2(from + i * step)));
const wallWord = { N: 'upper gable', S: 'lower gable', W: 'left side', E: 'right side' };

/** An opening ({ wall, pos, width }) in an outer wall of the outline that faces the same way: where it is, if that wall is still there, otherwise the nearest place. null = nowhere. */
function moveOpening(room, o, d, need, taken) {
  const k = d.wall === 'N' || d.wall === 'S' ? 0 : 1, home = wallLine(room, d), h = d.width / 2, corner = WALLS.outer + h;
  const high = (x, y) => roofHeight(room, x, y), low = Math.min(need, high(...(k ? [home, d.pos] : [d.pos, home]))); // a low window stays a low window
  const stays = o.edges.some((e) => !e.angled && e.wall === d.wall && Math.abs(e.at - home) < EDGE && d.pos - h >= e.lo - EDGE && d.pos + h <= e.hi + EDGE);
  if (stays) return d;
  let best = null;
  const offer = (off, next) => { if (!best || off < best.off - 1e-6) best = { off, next }; };
  for (const e of o.edges) {
    if (e.wall !== d.wall) continue;
    if (!e.angled) {
      const sign = d.wall === 'N' || d.wall === 'W' ? 1 : -1, face = e.at + sign * WALLS.outer;
      for (const pos of span(Math.ceil((e.lo + corner) * 10 - 1e-6) / 10, e.hi - corner)) {
        if (taken.some((q) => !q.line && q.wall === d.wall && Math.abs(wallLine(room, q) - e.at) < EDGE && Math.abs(q.pos - pos) < (q.width + d.width) / 2 + 0.15)) continue;
        if ([pos - h, pos + h].some((p) => high(...(k ? [face, p] : [p, face])) < low - 0.02 || depthAt(o, ...(k ? [face, p] : [p, face])) < WALLS.outer - 0.02)) continue;
        offer(Math.abs(pos - d.pos) + Math.abs(e.at - home), { ...d, pos, at: e.at });
      }
    } else {
      const u = [(e.b[0] - e.a[0]) / e.len, (e.b[1] - e.a[1]) / e.len];
      for (const t of span(corner, e.len - corner)) {
        const line = [t - h, t + h].map((s) => [e.a[0] + u[0] * s, e.a[1] + u[1] * s].map((v) => +v.toFixed(3))), face = line.map(([x, y]) => [x + e.nx * WALLS.outer, y + e.ny * WALLS.outer]), mid = [e.a[0] + u[0] * t, e.a[1] + u[1] * t];
        if (taken.some((q) => q.line && Math.hypot((q.line[0][0] + q.line[1][0]) / 2 - mid[0], (q.line[0][1] + q.line[1][1]) / 2 - mid[1]) < (q.width + d.width) / 2 + 0.15)) continue;
        if (face.some(([x, y]) => high(x, y) < low - 0.02 || depthAt(o, x, y) < WALLS.outer - 0.02)) continue;
        offer(Math.abs(mid[k] - d.pos) + Math.abs(mid[1 - k] - home), { ...d, pos: r2(mid[k]), line });
      }
    }
  }
  return best && best.next;
}

/** The stair opening inside the building: where it is, or the nearest place clear of the outer walls with height to stand on both its ends. */
function moveStair(room, o) {
  const s = room.stair, st = stairRect(room);
  if (standsClear(o, st, 0.2)) return s; // up to the inner face of the wall, with the tolerance the rectangle has too
  let best = null;
  for (const turn of s.w === s.d ? [false] : [false, true]) {
    const [w, d] = turn ? [s.d, s.w] : [s.w, s.d];
    for (const x of span(0, room.width - w)) for (const y of span(0, room.depth - d)) {
      const off = Math.hypot(x + w / 2 - s.x - s.w / 2, y + d / 2 - s.y - s.d / 2) + (turn ? 1.5 : 0);
      if (best && off >= best.off) continue;
      if (Math.min(...[[x, y], [x + w, y], [x, y + d], [x + w, y + d]].map(([a, b]) => roofHeight(room, a, b))) < UPRIGHT || !standsClear(o, [x, y, x + w, y + d])) continue;
      best = { off, stair: { x, y, w, d } };
    }
  }
  return best ? best.stair : null;
}

/** A dormer stays on its slope where the outline still has that eaves wall behind its whole width, or slides along it. */
function moveDormer(room, o, d) {
  const fits = (q) => { const r = dormerRect(room, q), x = q.side === 'right' ? room.width : 0, wall = q.side === 'right' ? 'E' : 'W'; return o.edges.some((e) => !e.angled && e.wall === wall && Math.abs(e.at - x) < EDGE && r[1] >= e.lo - EDGE && r[3] <= e.hi + EDGE) && standsClear(o, r, -EDGE); };
  if (fits(d)) return d;
  return span(0, room.depth).map((center) => ({ ...d, center })).filter(fits).sort((a, b) => Math.abs(a.center - d.center) - Math.abs(b.center - d.center))[0] || null;
}

const done = new WeakMap();
/**
 * { room, notes } for a sketched boundary { points, isRect }: the room with its outline, everything in its outer walls put where a wall is. A rectangle, or a room that already has its outline, comes back
 * as it is. A boundary larger than the room makes the room larger.
 */
export function fitOutline(roomIn, boundary) {
  if (roomIn.outline || !boundary || boundary.isRect || !Array.isArray(boundary.points)) return { room: roomIn, notes: [] };
  const cached = done.get(roomIn);
  if (cached?.points === boundary.points) return cached.out;
  const w = Math.max(roomIn.width, ...boundary.points.map((p) => +p.x || 0)), dd = Math.max(roomIn.depth, ...boundary.points.map((p) => +p.y || 0));
  const drawn = cleanOutline(boundary.points, w, dd), { outline, cut } = drawn ? dropLegs(drawn, w, dd) : { outline: null, cut: [] };
  const notes = cut.map((c) => `A part of the outline (${c.area} m²) is only ${c.clear.toFixed(2)} m wide between its walls: no room fits there, so it stays empty.`);
  let out = { room: roomIn, notes };
  if (outline) {
    const plain = { dormers: [], windows: [], doors: [], stair: null, ...roomIn, width: w, depth: dd }, o = outlineOf({ outline }), room = { ...plain, outline };
    room.dormers = plain.dormers.map((d) => {
      const q = moveDormer(plain, o, d);
      if (q !== d) notes.push(q ? `The dormer moved ${Math.abs(q.center - d.center).toFixed(1)} m along the eaves, to where the outline has an outer wall.` : 'A dormer was left out: the outline has no eaves wall for it.');
      return q;
    }).filter(Boolean);
    const low = { ...plain, dormers: room.dormers };
    for (const [list, word, need] of [['windows', 'window', 2.1], ['doors', 'door', UPRIGHT]]) {
      room[list] = [];
      for (const d of plain[list]) {
        const q = moveOpening(low, o, d, need, room[list]);
        if (q !== d) notes.push(q ? `The ${word} of the ${wallWord[d.wall]} wall moved to where the outline has a wall${q.line ? ', an angled one' : ''}.` : `The ${word} of the ${wallWord[d.wall]} wall was left out: the outline has no place for it.`);
        if (q) room[list].push(q);
      }
    }
    if (plain.stair) {
      const s = moveStair(low, o);
      if (s && s !== plain.stair) { notes.push(`The stair moved ${Math.hypot(s.x + s.w / 2 - plain.stair.x - plain.stair.w / 2, s.y + s.d / 2 - plain.stair.y - plain.stair.d / 2).toFixed(1)} m to stand inside the outline: check it against the storey below.`); room.stair = s; }
      if (!s) notes.push('The stair does not fit inside this outline with height to walk: it stays where it was.');
    }
    out = { room, notes };
  }
  done.set(roomIn, { points: boundary.points, out });
  return out;
}

export const withOutline = (room, boundary) => (boundary ? fitOutline(room, boundary).room : room);
