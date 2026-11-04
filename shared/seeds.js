// Real flats as starting layouts: the generator (shared/plans.js) no longer starts only from random slicing trees. For a brief it picks the real flats of the Modified Swiss Dwellings
// (shared/msdExemplars.js, 350 flats written by pipeline/oracle/msd/distill.py) that have the rooms the brief asks for in proportions like its own, reads from each the order in which its rooms lie
// next to each other, and hands that order to the generator as a slicing tree: which rooms are cut apart first, in which direction, and where the cut lies. The generator then scores and refines
// these trees like the random ones, so a real layout only wins when it fits THIS roof better. Every plan that comes from one says which flat it was inspired by.
import { MSD_EXEMPLARS } from './msdExemplars.js';

// the room types of the app in the words of the data: a child room and a study are bedrooms in MSD, a WC a small bath
const GROUP = { bedroom: 'bedroom', child: 'bedroom', study: 'bedroom', living: 'living', kitchen: 'kitchen', bath: 'bath', wc: 'bath', storage: 'storeroom' };

const polyBox = (poly) => poly.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const polyArea = (p) => Math.abs(p.reduce((s, [x1, y1], i) => { const [x2, y2] = p[(i + 1) % p.length]; return s + x1 * y2 - x2 * y1; }, 0)) / 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const PREPARED = MSD_EXEMPLARS.map((ex) => ({ ex, rooms: ex.rooms.map((r) => ({ type: r.type, box: polyBox(r.polygon), area: polyArea(r.polygon) })) }));

/** Pair every room of the brief with a room of the flat of its kind (the bigger with the bigger); null when the flat lacks a kind. Returns { id: roomIndex } with the hall as 'hall'. */
function match(prep, briefRooms) {
  const out = {};
  const groups = [...new Set(briefRooms.map((r) => GROUP[r.type]))];
  for (const g of groups) {
    const want = briefRooms.filter((r) => GROUP[r.type] === g).sort((a, b) => b.area - a.area);
    const have = prep.rooms.map((r, i) => [r, i]).filter(([r]) => r.type === g).sort((a, b) => b[0].area - a[0].area);
    if (have.length < want.length) return null;
    want.forEach((r, i) => { out[r.id] = have[i][1]; });
  }
  const hall = prep.rooms.map((r, i) => [r, i]).filter(([r]) => r.type === 'corridor').sort((a, b) => b[0].area - a[0].area)[0];
  if (!hall) return null;
  out.hall = hall[1];
  return out;
}

/** How unlike the brief a flat is: the mean log-ratio of every room's share of the whole, plus a little for every room of the flat that the brief did not ask for. */
function cost(prep, pairs, briefRooms) {
  const ids = briefRooms.map((r) => r.id);
  const sb = briefRooms.reduce((s, r) => s + r.area, 0), se = ids.reduce((s, id) => s + prep.rooms[pairs[id]].area, 0);
  const c = briefRooms.reduce((s, r) => s + Math.abs(Math.log((r.area / sb) / (prep.rooms[pairs[r.id]].area / se))), 0) / briefRooms.length;
  const dropped = prep.rooms.filter((r, i) => !Object.values(pairs).includes(i) && r.type !== 'balcony').length;
  return c + 0.05 * dropped;
}

/** The slicing tree of a set of rooms: the cut that separates them with the least overlap, then each side again. `items`: { id, box, area } already in the orientation of the footprint. */
function build(items) {
  if (items.length === 1) return { leaf: items[0].id };
  let best = null;
  for (const axis of [0, 1]) {
    const sorted = [...items].sort((a, b) => (a.box[axis] + a.box[axis + 2]) - (b.box[axis] + b.box[axis + 2]));
    const total = Math.max(...sorted.map((i) => i.box[axis + 2])) - Math.min(...sorted.map((i) => i.box[axis]));
    for (let k = 1; k < sorted.length; k++) {
      const A = sorted.slice(0, k), B = sorted.slice(k);
      const edgeA = Math.max(...A.map((i) => i.box[axis + 2])), edgeB = Math.min(...B.map((i) => i.box[axis]));
      const c = Math.max(0, edgeA - edgeB) / total + 0.05 * Math.abs(k - sorted.length / 2) / sorted.length;
      if (!best || c < best.c) best = { c, axis, A, B, edgeA, edgeB, lo: Math.min(...sorted.map((i) => i.box[axis])), total };
    }
  }
  const wa = best.A.reduce((s, i) => s + i.area, 0), wb = best.B.reduce((s, i) => s + i.area, 0);
  const frac = ((best.edgeA + best.edgeB) / 2 - best.lo) / best.total; // where the flat cut it
  return { a: build(best.A), b: build(best.B), axis: best.axis === 0 ? 'x' : 'y', t: clamp(frac - wa / (wa + wb), -0.25, 0.25), flip: 0.5 };
}

/**
 * Starting trees for a brief from the real flats that fit it best. Four trees from each flat: as it lies and mirrored, turned so that its long side follows the long side of the footprint.
 * @returns {{ tree, from: { id, area, floor, split, cost, mirror } }[]} empty when no flat has all the rooms the brief asks for
 */
export function seedTrees(room, brief, { max = 10 } = {}) {
  const rooms = brief.rooms;
  if (!rooms.length || rooms.some((r) => !GROUP[r.type])) return [];
  const ranked = [];
  for (const prep of PREPARED) {
    const pairs = match(prep, rooms);
    if (pairs) ranked.push({ prep, pairs, c: cost(prep, pairs, rooms) });
  }
  ranked.sort((a, b) => a.c - b.c || a.prep.ex.id.localeCompare(b.prep.ex.id));
  const out = [];
  const turn = room.depth > room.width; // the flat's long side lies along x; the footprint's may lie along y
  for (const { prep, pairs, c } of ranked.slice(0, max)) {
    const ids = [...rooms.map((r) => r.id), 'hall'];
    const base = ids.map((id) => ({ id, box: turn ? [prep.rooms[pairs[id]].box[1], prep.rooms[pairs[id]].box[0], prep.rooms[pairs[id]].box[3], prep.rooms[pairs[id]].box[2]] : prep.rooms[pairs[id]].box.slice(), area: prep.rooms[pairs[id]].area }));
    const all = [Math.min(...base.map((i) => i.box[0])), Math.min(...base.map((i) => i.box[1])), Math.max(...base.map((i) => i.box[2])), Math.max(...base.map((i) => i.box[3]))];
    for (const [mx, my] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const items = base.map((i) => ({ ...i, box: [mx ? all[0] + all[2] - i.box[2] : i.box[0], my ? all[1] + all[3] - i.box[3] : i.box[1], mx ? all[0] + all[2] - i.box[0] : i.box[2], my ? all[1] + all[3] - i.box[1] : i.box[3]] }));
      out.push({ tree: build(items), from: { id: prep.ex.id, area: prep.ex.area, floor: prep.ex.source.floor, split: prep.ex.source.split, cost: +c.toFixed(3), mirror: `${mx}${my}` } });
    }
  }
  return out;
}
