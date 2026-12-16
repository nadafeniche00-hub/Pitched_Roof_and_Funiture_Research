// Creative space under a pitched roof, judged by what a body can do there: eaves storage and mezzanines with Neufert dimensions (shared/neufert.js, page and figure with every number).
//
// Three parts, all pure functions of plain data (browser, Node, tests, training):
//   checkCreativeNeufert(room, proposal)   measures a proposal and says what is wrong with it, and why, with the page
//   solveCreative(room, wish)              the engine's own proposal for a household's wishes (the teacher of the training data, and the yardstick of the reward)
//   rewardCreative(room, wish, proposal)   0 to 1, the verifiable reward for reinforcement learning (server/training/reward_server.mjs)
//
// Difference to shared/roofOptions.js checkCreative (kept, earlier results were measured with it):
//   - cabinets start at the inner face of the outer wall (WALLS.outer, 0.365 m inside the footprint), not at the footprint line
//   - volume is what is left under the slope, not depth x length x height
//   - a cabinet counts only when a person gets in front of it and has the height to use it; a mezzanine only with a way up and the height for its use
//
// A proposal:
//   { storage: [{ use: 'drawers'|'shelves'|'wardrobe'|'bed'|'desk', side: 'left'|'right', y0, y1, depth, height }],
//     mezzanine: { use: 'storage'|'sleep'|'work', x0, x1, y0, y1, deckHeight, access: { type: 'stair'|'alternating'|'steep'|'ladder', x0, x1, y0, y1 } } or null, idea }
// depth is measured from the inner face of the side wall; height of a bed is the top of its mattress, deckHeight the top of the deck.
import { sanitizeRoom, roofHeight, stairRect, dormerRect } from './engine.js';
import { WALLS } from './knowledge.js';
import { depthAt, outlineOf, standsClear } from './outline.js';
import { ACCESS, BED, BODY, GUARD, LADDER_MAX, LOFT_WINDOW, STAIR, STORE, WORK, cite, postureFor } from './neufert.js';

/** Our own limits, NOT from the book. */
export const PROJECT = {
  deckBuildUp: 0.2, // thickness of the mezzanine deck: an assumption, to be replaced by the engineer's number
  minUnit: 0.6, // shortest cabinet
  minDepth: 0.3,
  maxDepth: 1.4,
  minHeight: 0.3,
  deskLength: 1.2,
  bedMaxHeight: 0.6, // top of the mattress of a bed in the eaves
  minDeckWidth: 0.9,
  landing: 0.65, // floor in front of the first step: width of a body (p. 29: 0.625), rounded up to the grid
  centre: 0.1, // a mezzanine is centred on the ridge axis
  lowZone: 1.8, // floor below this clear height is not used for standing (shared/knowledge.js NEUFERT.standing)
  maxUnits: 8,
};
export const USES = ['drawers', 'shelves', 'wardrobe', 'bed', 'desk'];
export const LOFT_USES = ['storage', 'sleep', 'work'];
export const ACCESS_TYPES = ['stair', 'alternating', 'steep', 'ladder'];
export const DEFAULT_WISH = { storage_m3: 4, hang_m: 0, bed: false, desk: false, loft: { use: 'storage', area: 6 } };

const T = 0.02; // tolerance of every comparison, as in roofOptions.js
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const r2 = (v) => Math.round(v * 100) / 100;
const overlap = (a, b, t = 1e-6) => a[0] < b[2] - t && a[2] > b[0] + t && a[1] < b[3] - t && a[3] > b[1] + t;
const ys = (a, b, step = 0.25) => { const n = Math.max(2, Math.ceil((b - a) / step) + 1); return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1)); };

/** The clear inside of the attic floor: the outer walls stand inside the footprint. */
export const inside = (room) => ({ x0: WALLS.outer, x1: room.width - WALLS.outer, y0: WALLS.outer, y1: room.depth - WALLS.outer });
/** On an outline (shared/outline.js) a piece has to stand clear of its real walls too; on a plain rectangle the box says it all. */
const clearOf = (room, r) => { const o = outlineOf(room); return !o || standsClear(o, r, WALLS.outer - T); };
/** The stretches along y, between a and b, where the whole strip from x0 to x1 is floor between the walls: one on a rectangle, as many as there are wings on an outline. */
function openRows(room, x0, x1, a, b) {
  const o = outlineOf(room);
  if (!o) return [[a, b]];
  const xs = ys(x0, x1, 0.2), out = [];
  for (let k = 0, run = null; ; k++) {
    const y = r2(a + k * G);
    if (y > b + 1e-9) break;
    if (xs.every((x) => depthAt(o, x, y) >= WALLS.outer - 1e-6)) { if (run) run[1] = y; else out.push(run = [y, y]); } else run = null;
  }
  return out.filter(([p, q]) => q - p > 0.05);
}
const xAt = (room, side, u) => (side === 'left' ? WALLS.outer + u : room.width - WALLS.outer - u);
/** Lowest clear height along a line parallel to the eaves, u metres from the inner face of the side wall. */
const heightAt = (room, side, u, y0, y1) => Math.min(...ys(y0, y1).map((y) => roofHeight(room, xAt(room, side, u), y)));
const unitRect = (room, s) => (s.side === 'left' ? [WALLS.outer, s.y0, WALLS.outer + s.depth, s.y1] : [room.width - WALLS.outer - s.depth, s.y0, room.width - WALLS.outer, s.y1]);
const frontRect = (room, s, d) => (s.side === 'left' ? [WALLS.outer + s.depth, s.y0, WALLS.outer + s.depth + d, s.y1] : [room.width - WALLS.outer - s.depth - d, s.y0, room.width - WALLS.outer - s.depth, s.y1]);

/** Room in a cabinet that is cut by the slope, in m3, and the share of its floor below the standing height. */
function unitVolume(room, s) {
  const top = s.use === 'bed' ? s.height - BED.mattress.v : s.use === 'desk' ? 0 : s.height;
  const nu = 8, yy = ys(s.y0, s.y1, 0.5);
  let v = 0, low = 0;
  for (let i = 0; i < nu; i++) {
    const u = ((i + 0.5) / nu) * s.depth;
    for (const y of yy) { const h = roofHeight(room, xAt(room, s.side, u), y); v += Math.max(0, Math.min(top, h)); low += h < PROJECT.lowZone ? 1 : 0; }
  }
  const n = nu * yy.length, area = s.depth * (s.y1 - s.y0);
  return { m3: (v / n) * area, m2: area, low: low / n };
}

/**
 * Measure a proposal. { ok, gate, errors, checks, storage, mezzanine, storageM3, hangM, mezzM2, ... }
 *   gate    false when the geometry is impossible (outside the room, through the roof, overlapping, on the stair opening): reward 0, like an overlapping plan in the RLVR paper
 *   checks  every Neufert check that was made: { item, id, pass, need, got, cite, msg }
 *   ok      gate and every check passed
 * Only parts that pass all their checks are counted.
 */
export function checkCreativeNeufert(roomIn, p) {
  const room = sanitizeRoom(roomIn), box = inside(room), st = stairRect(room), bays = room.dormers.map((d) => ({ side: d.side, r: dormerRect(room, d) }));
  const errors = [], checks = [];
  const bad = (item, msg) => errors.push({ item, msg });
  const want = (item, id, got, need, src, msg) => { const pass = got >= need - T; checks.push({ item, id, pass, got: r2(got), need: r2(need), cite: src, msg: pass ? '' : msg(r2(got), r2(need)) }); return pass; };
  const out = { storage: [], mezzanine: null, storageM3: 0, storageM2: 0, hangM: 0, beds: 0, desks: 0, mezzM2: 0, lowShare: 0 };
  if (!p || typeof p !== 'object' || (p.storage != null && !Array.isArray(p.storage))) { bad('proposal', 'needs {"storage":[...],"mezzanine":{...} or null}'); return { ok: false, gate: false, errors, checks, ...out, idea: '' }; }

  // ---- what stands where (geometry)
  const list = (p.storage || []).slice(0, 20), units = [];
  if (list.length > PROJECT.maxUnits) bad('storage', `at most ${PROJECT.maxUnits} units`);
  list.forEach((s, i) => {
    const tag = `storage ${i + 1}`;
    if (!s || !USES.includes(s.use) || !['left', 'right'].includes(s.side) || ![s.y0, s.y1, s.depth, s.height].every(num)) return bad(tag, `needs use (${USES.join(', ')}), side (left, right), y0, y1, depth, height`);
    if (s.y0 < box.y0 - T || s.y1 > box.y1 + T) return bad(tag, `must lie between y ${r2(box.y0)} and ${r2(box.y1)} (inner faces of the gable walls)`);
    if (s.y1 - s.y0 < PROJECT.minUnit - T) return bad(tag, `is only ${r2(s.y1 - s.y0)} m long, at least ${PROJECT.minUnit} m`);
    if (s.depth < PROJECT.minDepth - T || s.depth > PROJECT.maxDepth + T || s.height < PROJECT.minHeight - T || s.height > STORE.reachTopStep.v + T) return bad(tag, `depth must be ${PROJECT.minDepth} to ${PROJECT.maxDepth} m, height ${PROJECT.minHeight} to ${STORE.reachTopStep.v} m`);
    const front = heightAt(room, s.side, s.depth, s.y0, s.y1);
    if (front < s.height - T) return bad(tag, `the roof is only ${front.toFixed(2)} m high at its front edge, the unit is ${s.height} m`);
    const rect = unitRect(room, s);
    if (!clearOf(room, rect)) return bad(tag, 'stands in an outer wall: the outline has no eaves there');
    if (st && overlap(rect, st)) return bad(tag, 'stands on the stair opening');
    const hit = units.find((q) => overlap(rect, q.rect));
    if (hit) return bad(tag, `overlaps ${hit.tag}`);
    units.push({ tag, s, rect });
  });

  const m = p.mezzanine || null;
  let deck = null, way = null;
  if (m) {
    const tag = 'mezzanine', a = m.access;
    if (!LOFT_USES.includes(m.use) || ![m.x0, m.x1, m.y0, m.y1, m.deckHeight].every(num)) bad(tag, `needs use (${LOFT_USES.join(', ')}), x0, x1, y0, y1, deckHeight`);
    else if (m.x1 <= m.x0 || m.y1 <= m.y0 || m.x0 < box.x0 - T || m.x1 > box.x1 + T || m.y0 < box.y0 - T || m.y1 > box.y1 + T) bad(tag, `must lie inside x ${r2(box.x0)} to ${r2(box.x1)}, y ${r2(box.y0)} to ${r2(box.y1)}`);
    else {
      const edge = Math.min(heightAt(room, 'left', m.x0 - WALLS.outer, m.y0, m.y1), heightAt(room, 'right', box.x1 - m.x1, m.y0, m.y1));
      if (edge <= m.deckHeight + T) bad(tag, `the deck at ${m.deckHeight} m goes through the roof, which is ${edge.toFixed(2)} m high at its edge`);
      else if (st && overlap([m.x0, m.y0, m.x1, m.y1], st)) bad(tag, 'covers the stair opening');
      else if (!clearOf(room, [m.x0, m.y0, m.x1, m.y1])) bad(tag, 'reaches into an outer wall of the outline');
      else deck = { m, edge, rect: [m.x0, m.y0, m.x1, m.y1], area: (m.x1 - m.x0) * (m.y1 - m.y0) };
    }
    if (deck && a) {
      const rect = [a.x0, a.y0, a.x1, a.y1];
      if (!ACCESS[a.type] || !rect.every(num) || a.x1 <= a.x0 || a.y1 <= a.y0) bad('access', `needs type (${ACCESS_TYPES.join(', ')}), x0, x1, y0, y1`);
      else if (a.x0 < box.x0 - T || a.x1 > box.x1 + T || a.y0 < box.y0 - T || a.y1 > box.y1 + T) bad('access', 'stands outside the room');
      else if (st && overlap(rect, st, 0.01)) bad('access', 'stands on the stair opening');
      else if (!clearOf(room, rect)) bad('access', 'stands in an outer wall of the outline');
      else if (overlap(rect, deck.rect, 0.03)) bad('access', 'stands under the deck: it must lie outside and touch the edge of the deck');
      else { const hit = units.find((q) => overlap(rect, q.rect, 0.01)); if (hit) bad('access', `overlaps ${hit.tag}`); else way = { a, rect }; }
    }
  }
  const gate = errors.length === 0;

  // ---- can it be used? (Neufert)
  let lowSum = 0, areaSum = 0;
  for (const { tag, s, rect } of units) {
    const n0 = checks.length, h = (u) => heightAt(room, s.side, u, s.y0, s.y1), len = s.y1 - s.y0;
    let strip = WORK.floor.depth;
    if (s.use === 'bed') {
      want(tag, 'bed-size', Math.min(len - BED.length.v, s.depth - BED.single.v), 0, cite(BED.single), () => `a bed needs ${BED.single.v} x ${BED.length.v} m, this is ${r2(s.depth)} x ${r2(len)} m`);
      want(tag, 'bed-height', PROJECT.bedMaxHeight - s.height, 0, 'project', () => `the mattress lies at ${s.height} m, at most ${PROJECT.bedMaxHeight} m in the eaves`);
      want(tag, 'bed-sit', h(s.depth / 2) - s.height, BODY.sittingMattress.v, cite(BODY.sittingMattress), (g, q) => `only ${g} m above the middle of the mattress, sitting up needs ${q} m`);
      want(tag, 'bed-lie', h(0) - s.height, BODY.lying.v, cite(BODY.lying), (g, q) => `only ${g} m above the mattress at the wall, lying needs ${q} m`);
    } else if (s.use === 'desk') {
      want(tag, 'desk-size', len, PROJECT.deskLength, 'project', (g, q) => `a desk of ${g} m is too short, at least ${q} m`);
      want(tag, 'desk-sit', h(s.depth), BODY.desk.v, cite(BODY.desk), (g, q) => `only ${g} m clear height at the front edge of the desk, sitting there needs ${q} m`);
    } else {
      const w = s.use === 'wardrobe' ? WORK.stand : postureFor(s.height);
      strip = w.depth;
      want(tag, 'reach', h(s.depth + w.gap), w.head, cite(w), (g, q) => `a unit ${s.height} m high is used ${w.label}: that needs ${q} m at the head, the roof gives ${g} m`);
      if (s.use === 'wardrobe') {
        want(tag, 'hang', Math.min(s.height, s.depth >= STORE.hangingDepth.v - T ? h(Math.max(0, s.depth - STORE.hangingDepth.v)) : 0), STORE.hangingHeight.v, cite(STORE.hangingHeight), (g, q) => `hanging clothes need ${q} m over ${STORE.hangingDepth.v} m of depth, here ${g} m`);
        want(tag, 'wardrobe-depth', STORE.doubleDepth.v - s.depth, 0, cite(STORE.doubleDepth), () => `a wardrobe is at most ${STORE.doubleDepth.v} m deep, this is ${s.depth} m`);
      } else want(tag, 'shelf-depth', (s.use === 'shelves' ? STORE.hangingDepth.v : 0.9) - s.depth, 0, s.use === 'shelves' ? cite(STORE.hangingDepth) : 'project', () => `${s.use} are at most ${s.use === 'shelves' ? STORE.hangingDepth.v : 0.9} m deep, these are ${s.depth} m`);
      if (s.use === 'drawers') want(tag, 'drawer-height', WORK.floor.top - s.height, 0, cite(WORK.floor), () => `drawers end at ${WORK.floor.top} m, these are ${s.height} m high`);
    }
    const front = frontRect(room, s, strip), others = [...units.filter((q) => q.tag !== tag).map((q) => q.rect), ...(st ? [st] : []), ...(way ? [way.rect] : [])];
    const free = front[0] >= box.x0 - T && front[2] <= box.x1 + T && clearOf(room, front) && !others.some((q) => overlap(front, q, 0.03));
    checks.push({ item: tag, id: 'front', pass: free, got: free ? r2(strip) : 0, need: r2(strip), cite: cite(WORK.floor), msg: free ? '' : `the ${r2(strip)} m of floor in front of it is not free (stair opening, way up or another unit)` });
    const bay = bays.find((q) => q.side === s.side && overlap(rect, q.r, 0.03));
    if (bay) want(tag, 'dormer', LOFT_WINDOW.sill.v - s.height, 0, cite(LOFT_WINDOW.sill), () => `stands ${s.height} m high in front of the dormer window, at most ${LOFT_WINDOW.sill.v} m`);
    const v = unitVolume(room, s), pass = checks.slice(n0).every((c) => c.pass);
    out.storage.push({ ...s, m3: r2(v.m3), m2: r2(v.m2), posture: s.use === 'bed' || s.use === 'desk' ? s.use : (s.use === 'wardrobe' ? WORK.stand : postureFor(s.height)).id, ok: pass });
    if (!pass) continue;
    if (s.use !== 'wardrobe') { lowSum += v.low * v.m2; areaSum += v.m2; } // hanging clothes need the high part, everything else should stand in the low one
    out.storageM3 += v.m3; out.storageM2 += v.m2;
    if (s.use === 'wardrobe') out.hangM += len;
    if (s.use === 'bed') out.beds += 1;
    if (s.use === 'desk') out.desks += 1;
  }
  out.lowShare = areaSum > 0 ? r2(lowSum / areaSum) : 0;

  if (deck) {
    const tag = 'mezzanine', n0 = checks.length, { rect } = deck, h = m.deckHeight, mid = (m.x0 + m.x1) / 2, w = m.x1 - m.x0, len = m.y1 - m.y0, W2 = room.width / 2;
    const over = (x) => Math.min(...ys(m.y0, m.y1).map((y) => roofHeight(room, x, y))) - h;
    want(tag, 'below', h - PROJECT.deckBuildUp, STAIR.clearance.v, cite(STAIR.clearance), (g, q) => `only ${g} m clear under the deck (deck ${PROJECT.deckBuildUp} m thick), ${q} m wanted to walk under it`);
    want(tag, 'centre', PROJECT.centre - Math.abs(mid - W2), 0, 'project', () => `its middle is at x ${r2(mid)}, the ridge at ${r2(W2)}: centre it on the ridge`);
    want(tag, 'edge', deck.edge - h, BODY.crawling.v, cite(BODY.crawling), (g, q) => `only ${g} m free above its long edges, crawling needs ${q} m: make it narrower or lower`);
    want(tag, 'width', w, PROJECT.minDeckWidth, 'project', (g, q) => `is only ${g} m wide, at least ${q} m`);
    if (m.use === 'storage') want(tag, 'kneel', over(W2), BODY.kneeling.v, cite(BODY.kneeling), (g, q) => `only ${g} m under the ridge, kneeling needs ${q} m`);
    if (m.use === 'sleep') {
      want(tag, 'sit-up', over(W2), BED.mattress.v + BODY.sittingMattress.v, `${cite(BED.mattress)}, ${cite(BODY.sittingMattress)}`, (g, q) => `only ${g} m under the ridge, a mattress and a person sitting up need ${q} m`);
      want(tag, 'bed-fits', len, BED.length.v + WORK.floor.depth, cite(BED.length), (g, q) => `is ${g} m long, a bed and the place to kneel before it need ${q} m`);
    }
    if (m.use === 'work') {
      const half = 0.4375; // a person at a desk takes 0.875 m (p. 28 f. 12)
      want(tag, 'sit-work', Math.min(over(W2 - half), over(W2 + half)), BODY.sittingChair.v, cite(BODY.sittingChair), (g, q) => `only ${g} m over a strip 0.88 m wide, sitting on a chair needs ${q} m`);
      want(tag, 'desk-fits', len, 1.5, 'project', (g, q) => `is ${g} m long, a desk and a chair need ${q} m`);
    }
    // the way up
    if (!way) checks.push({ item: 'access', id: 'access', pass: false, got: 0, need: 1, cite: 'Neufert p. 121, 122', msg: 'the mezzanine has no way up: give access with type, x0, x1, y0, y1' });
    else {
      const a = way.a, A = ACCESS[a.type], run0 = A.run(h), near = (u, v) => Math.abs(u - v) < 0.06, inX = a.x0 >= m.x0 - 0.06 && a.x1 <= m.x1 + 0.06, inY = a.y0 >= m.y0 - 0.06 && a.y1 <= m.y1 + 0.06;
      const at = near(a.y1, m.y0) && inX ? 'y0' : near(a.y0, m.y1) && inX ? 'y1' : near(a.x1, m.x0) && inY ? 'x0' : near(a.x0, m.x1) && inY ? 'x1' : null;
      checks.push({ item: 'access', id: 'touch', pass: !!at, got: at ? 1 : 0, need: 1, cite: 'project', msg: at ? '' : 'does not touch an edge of the deck along its whole width' });
      const alongY = at === 'y0' || at === 'y1' || !at, run = alongY ? a.y1 - a.y0 : a.x1 - a.x0, wide = alongY ? a.x1 - a.x0 : a.y1 - a.y0;
      want('access', 'run', run, run0, cite(A), (g, q) => `a ${A.label} to ${h} m is ${q} m long, this is ${g} m`);
      want('access', 'wide', wide, A.width, cite(A), (g, q) => `a ${A.label} is at least ${q} m wide, this is ${g} m`);
      if (a.type === 'ladder') want('access', 'ladder-height', LADDER_MAX - h, 0, cite(A), () => `loft ladders end at ${LADDER_MAX} m, the deck is at ${h} m`);
      const cx = (a.x0 + a.x1) / 2, cy = (a.y0 + a.y1) / 2;
      const [top, foot, land] = at === 'y0' ? [[cx, m.y0], [cx, a.y0], [cx, a.y0 - PROJECT.landing]] : at === 'y1' ? [[cx, m.y1], [cx, a.y1], [cx, a.y1 + PROJECT.landing]] : at === 'x0' ? [[m.x0, cy], [a.x0, cy], [a.x0 - PROJECT.landing, cy]] : at === 'x1' ? [[m.x1, cy], [a.x1, cy], [a.x1 + PROJECT.landing, cy]] : [[cx, cy], [cx, cy], [cx, cy]];
      want('access', 'arrive', roofHeight(room, ...top) - h, A.arrive, cite(A), (g, q) => `only ${g} m above the deck where one steps off, a ${A.label} needs ${q} m`);
      want('access', 'foot', roofHeight(room, ...foot), STAIR.clearance.v, cite(STAIR.clearance), (g, q) => `only ${g} m clear height at its foot, ${q} m wanted`);
      const lr = at === 'y0' || at === 'y1' ? [a.x0, Math.min(foot[1], land[1]), a.x1, Math.max(foot[1], land[1])] : [Math.min(foot[0], land[0]), a.y0, Math.max(foot[0], land[0]), a.y1];
      const freeLand = lr[0] >= box.x0 - T && lr[2] <= box.x1 + T && lr[1] >= box.y0 - T && lr[3] <= box.y1 + T && clearOf(room, lr) && !(st && overlap(lr, st, 0.03)) && !units.some((q) => overlap(lr, q.rect, 0.03));
      checks.push({ item: 'access', id: 'landing', pass: freeLand, got: freeLand ? PROJECT.landing : 0, need: PROJECT.landing, cite: 'project', msg: freeLand ? '' : `no ${PROJECT.landing} m of free floor before its first step` });
    }
    const pass = checks.slice(n0).every((c) => c.pass), open = 2 * (w + len) - (way ? Math.min(way.a.x1 - way.a.x0, way.a.y1 - way.a.y0) : 0);
    out.mezzanine = { use: m.use, x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1, deckHeight: h, access: way ? { type: way.a.type, x0: way.a.x0, x1: way.a.x1, y0: way.a.y0, y1: way.a.y1 } : null, m2: r2(deck.area), edgeFree: r2(deck.edge - h), ridgeFree: r2(over(W2)), guard: h >= GUARD.from.v ? { height: GUARD.height.v, run_m: r2(open), cite: cite(GUARD.height) } : null, ok: pass };
    if (pass) out.mezzM2 = deck.area;
  }
  const failed = checks.filter((c) => !c.pass);
  return {
    ok: gate && failed.length === 0, gate, errors: errors.map((e) => `${e.item}: ${e.msg}`), neufert: failed.map((c) => `${c.item}: ${c.msg} (${c.cite})`), checks, passShare: checks.length ? r2(1 - failed.length / checks.length) : 1,
    ...out, storageM3: r2(out.storageM3), storageM2: r2(out.storageM2), hangM: r2(out.hangM), mezzM2: r2(out.mezzM2), idea: typeof p.idea === 'string' ? p.idea.slice(0, 200) : '',
  };
}

// ---------------------------------------------------------------- the engine's own proposal

const G = 0.05; // grid of the proposals
const up = (v) => r2(Math.ceil(v / G - 1e-6) * G), down = (v) => r2(Math.floor(v / G + 1e-6) * G);
const cut = (segs, a, b) => segs.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]].filter(([u, v]) => v - u > 0.05)));

/** Every way to build a mezzanine for one use: [{ m, area }], best first for the wanted area. */
function loftOptions(room, use, area) {
  const box = inside(room), st = stairRect(room), W2 = room.width / 2, out = [];
  const roofX = (x) => { const u = Math.min(x, room.width - x); return Math.min(room.maxHeight, room.roof ? Math.min(...ys(box.y0, box.y1).map((y) => roofHeight(room, x, y))) : room.kneeWall + Math.tan((room.pitch * Math.PI) / 180) * u); };
  const needRidge = use === 'storage' ? BODY.kneeling.v : use === 'sleep' ? BED.mattress.v + BODY.sittingMattress.v : BODY.sittingChair.v, minLen = use === 'sleep' ? BED.length.v + WORK.floor.depth : 1.5;
  for (let deck = 2.2; deck <= 3.0 + 1e-9; deck = r2(deck + 0.1)) {
    if (roofX(W2) - deck < needRidge) break;
    if (use === 'work' && roofX(W2 - 0.4375) - deck < needRidge) break;
    let x0 = up(box.x0);
    while (x0 < W2 && roofX(x0) - deck < BODY.crawling.v) x0 = r2(x0 + G);
    const widest = r2(room.width - 2 * x0);
    if (widest < PROJECT.minDeckWidth) continue;
    const widths = [widest, 0.75 * widest, 0.5 * widest, 2.4, 1.8, 1.4, 1.0].filter((v) => v <= widest + 1e-9).map((v) => down(v / 2) * 2).filter((v) => v >= PROJECT.minDeckWidth);
    for (const w of [...new Set(widths)]) {
      const a = up(W2 - w / 2), b = r2(room.width - a);
      const rows = openRows(room, a, b, up(box.y0), down(box.y1)), segs = st && st[0] < b && st[2] > a ? cut(rows, st[1], st[3]) : rows;
      for (const [s0, s1] of segs) for (const type of ACCESS_TYPES) {
        const A = ACCESS[type];
        if (roofX(W2) - deck < A.arrive || (type === 'ladder' && deck > LADDER_MAX)) continue;
        const run = up(A.run(deck)), ax0 = up(W2 - A.width / 2), ax1 = r2(ax0 + up(A.width)), max = down(s1 - s0 - run - PROJECT.landing);
        if (max < up(minLen) || ax0 < a - G || ax1 > b + G) continue;
        const len = Math.min(max, Math.max(up(minLen), up(area / (b - a))));
        for (const end of ['y0', 'y1']) {
          const y0 = end === 'y0' ? r2(s1 - len) : up(s0), y1 = r2(y0 + len);
          const acc = end === 'y0' ? { y0: r2(y0 - run), y1: y0 } : { y0: y1, y1: r2(y1 + run) };
          out.push({ m: { use, x0: a, x1: b, y0, y1, deckHeight: deck, access: { type, x0: ax0, x1: ax1, ...acc } }, area: (b - a) * len, comfort: ACCESS_TYPES.length - ACCESS_TYPES.indexOf(type) });
        }
      }
    }
  }
  const fit = (o) => 1 - Math.abs(o.area - area) / area + 0.05 * o.comfort - 0.02 * (o.m.deckHeight - 2.2);
  return out.sort((p, q) => fit(q) - fit(p));
}

const FALLBACK = { work: ['work', 'sleep', 'storage'], sleep: ['sleep', 'storage'], storage: ['storage'] };
/** The mezzanine this roof allows for a wish: the wanted use, or the next one down when the roof is too low. */
function bestLoft(room, loft, pick = 0, accept = null) {
  if (!loft) return { use: null, options: [], m: null };
  for (const use of FALLBACK[loft.use] || []) {
    const options = loftOptions(room, use, loft.area).filter((o) => !accept || accept(o.m));
    for (let i = 0; i < Math.min(options.length, 12); i++) {
      const o = options[(pick + i) % Math.min(options.length, 12)];
      if (checkCreativeNeufert(room, { storage: [], mezzanine: o.m }).ok) return { use, options, m: o.m, area: o.area };
    }
  }
  return { use: null, options: [], m: null };
}

/** Best cabinet of one kind at one place, by usable volume (a wardrobe, bed or desk: the shallowest that works). */
function fitUnit(room, use, side, y0, y1) {
  let best = null;
  const depths = use === 'wardrobe' ? [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1.0] : use === 'bed' ? [0.9, 1.0, 1.2] : use === 'desk' ? [0.6, 0.7, 0.8] : use === 'shelves' ? [0.35, 0.4, 0.5, 0.6] : [0.45, 0.5, 0.6, 0.7, 0.8, 0.9];
  const bay = room.dormers.some((d) => { const r = dormerRect(room, d); return d.side === side && r[1] < y1 - 0.03 && r[3] > y0 + 0.03; });
  for (const depth of depths) {
    const roof = down(heightAt(room, side, depth, y0, y1));
    const hs = use === 'bed' ? [0.45, 0.4, 0.35] : use === 'desk' ? [0.75] : use === 'wardrobe' ? [Math.min(roof, 2.0)] : use === 'drawers' ? [Math.min(roof, 0.9), 0.6] : [Math.min(roof, 2.0), 1.5, 1.2, 0.9].filter((h) => h <= roof);
    for (const height of hs) {
      if (height < PROJECT.minHeight || (bay && height > LOFT_WINDOW.sill.v)) continue;
      const s = { use, side, y0, y1, depth, height }, c = checkCreativeNeufert(room, { storage: [s], mezzanine: null });
      if (!c.ok) continue;
      if (use === 'wardrobe' || use === 'bed' || use === 'desk') return s;
      const v = c.storage[0].m3 - 0.6 * (1 - c.lowShare) * c.storage[0].m2; // floor high enough to stand on is worth more as floor
      if (!best || v > best.v) best = { v, s };
    }
  }
  return best && best.v > 0.05 ? best.s : null;
}

/**
 * The engine's proposal for a household: { proposal, check, loftUse, best }.
 *   wish  { storage_m3, hang_m, bed, desk, loft: { use, area } or null }
 *   pick  another solution of the same quality class (variants for training data)
 *   accept(m)  leave out mezzanines that do not suit the floor plan below; walls: [{ side, y }] partitions that end at the eaves, no unit stands across one
 *   blocked    [{ side, y0, y1 }] stretches of the eaves where a bed, a desk or a fixture stands, or a door opens
 */
export function solveCreative(roomIn, wishIn = {}, { pick = 0, full = false, accept = null, walls = [], blocked = [] } = {}) {
  const room = sanitizeRoom(roomIn), wish = { ...DEFAULT_WISH, ...wishIn }, box = inside(room), st = stairRect(room);
  const loft = bestLoft(room, wish.loft, pick, accept), way = loft.m?.access, strip = WORK.floor.depth;
  const segs = {};
  const order = pick % 2 ? ['right', 'left'] : ['left', 'right'];
  for (const side of order) {
    let s = openRows(room, xAt(room, side, 0), xAt(room, side, 0.6 + strip), up(box.y0), down(box.y1));
    const reach = side === 'left' ? [box.x0, box.x0 + 0.6 + strip] : [box.x1 - 0.6 - strip, box.x1];
    for (const r of [st, way ? [way.x0, way.y0, way.x1, way.y1] : null, way ? [way.x0, way.y0 - PROJECT.landing, way.x1, way.y1 + PROJECT.landing] : null]) if (r && r[0] < reach[1] && r[2] > reach[0]) s = cut(s, down(r[1]), up(r[3]));
    for (const w of walls) if (w.side === side) s = cut(s, down(w.y - 0.08), up(w.y + 0.08));
    for (const b of blocked) if (b.side === side) s = cut(s, down(b.y0), up(b.y1));
    const marks = room.dormers.filter((d) => d.side === side).map((d) => dormerRect(room, d));
    for (const r of marks) s = s.flatMap(([a, c]) => [[a, Math.min(c, down(r[1]))], [Math.max(a, up(r[1])), Math.min(c, down(r[3]))], [Math.max(a, up(r[3])), c]].filter(([u, v]) => v - u >= PROJECT.minUnit - 1e-9));
    segs[side] = s.map(([a, c]) => ({ a: r2(a), b: r2(c), bay: marks.some((r) => a < r[3] - 0.03 && c > r[1] + 0.03) }));
  }
  const units = [], place = (use, len, preferBay) => {
    const all = order.flatMap((side) => segs[side].map((g) => ({ side, g }))).filter(({ g }) => g.b - g.a >= len - 1e-9).sort((p, q) => Number(q.g.bay === preferBay) - Number(p.g.bay === preferBay) || (q.g.b - q.g.a) - (p.g.b - p.g.a));
    for (const { side, g } of all) for (const y0 of [g.a, r2(g.b - len)]) {
      const s = fitUnit(room, use, side, y0, r2(y0 + len));
      if (!s || !checkCreativeNeufert(room, { storage: [...units, s], mezzanine: loft.m }).ok) continue;
      units.push(s);
      segs[side] = segs[side].flatMap((q) => (q !== g ? [q] : [[g.a, s.y0], [s.y1, g.b]].filter(([u, v]) => v - u >= PROJECT.minUnit - 1e-9).map(([u, v]) => ({ a: r2(u), b: r2(v), bay: g.bay }))));
      return s;
    }
    return null;
  };
  const got = { hang: false, bed: false, desk: false };
  if (wish.desk) got.desk = !!place('desk', 1.4, true) || !!place('desk', 1.2, true);
  if (wish.hang_m > 0) got.hang = !!place('wardrobe', up(wish.hang_m), false);
  if (wish.bed) got.bed = !!place('bed', BED.length.v, false);
  let v = units.reduce((a, s) => a + unitVolume(room, s).m3, 0);
  const target = full ? Infinity : wish.storage_m3, fill = [];
  for (const side of order) for (const g of segs[side]) {
    const opts = ['drawers', 'shelves'].map((use) => fitUnit(room, use, side, g.a, g.b)).filter(Boolean).map((s) => ({ s, v: unitVolume(room, s).m3 })).sort((p, q) => q.v - p.v);
    if (opts.length) fill.push(opts[Math.min(opts.length - 1, pick % 3 === 2 ? 1 : 0)]);
  }
  fill.sort((p, q) => q.v - p.v);
  for (const f of fill) {
    if (v >= target - 0.05 || units.length >= PROJECT.maxUnits) break;
    let s = f.s;
    if (v + f.v > target) { const len = Math.max(PROJECT.minUnit, up(((target - v) / f.v) * (s.y1 - s.y0))); s = { ...s, y1: r2(Math.min(s.y1, s.y0 + len)) }; }
    if (!checkCreativeNeufert(room, { storage: [...units, s], mezzanine: loft.m }).ok) continue;
    units.push(s); v += unitVolume(room, s).m3;
  }
  const proposal = { storage: units, mezzanine: loft.m };
  return { proposal, check: checkCreativeNeufert(room, proposal), loftUse: loft.use, got };
}

/** What the roof can give for a wish: the yardstick of the reward. Computed once per task. */
export function creativeTargets(room, wishIn = {}) {
  const wish = { ...DEFAULT_WISH, ...wishIn }, s = solveCreative(room, wish), all = solveCreative(room, wish, { full: true });
  return {
    storage_m3: r2(Math.max(0.1, Math.min(wish.storage_m3, Math.max(all.check.storageM3, s.check.storageM3)))), roofMax_m3: all.check.storageM3,
    hang_m: s.got.hang ? wish.hang_m : 0, bed: s.got.bed, desk: s.got.desk,
    low: s.check.lowShare, // 0 where the knee wall is so high that there is no low floor
    loft: s.loftUse ? { use: s.loftUse, area: r2(Math.min(wish.loft.area, s.check.mezzM2)) } : null,
  };
}

/**
 * The verifiable reward, 0 to 1, in the form of the RLVR floor plan paper (Lara et al. 2026, arXiv 2605.14117): an impossible answer scores 0, otherwise the average of the parts.
 *   storage   usable volume against the wanted volume the roof can give. More than wanted is not rewarded
 *   loft      area against the wanted area (1 - relative error, the paper's total area reward), 0 for another use. No mezzanine is right where the roof allows none
 *   wishes    hanging clothes, bed, desk, as far as this roof can give them
 *   neufert   share of the Neufert checks passed
 *   low       share of the storage (without hanging clothes) that stands on floor too low to stand on, against what this roof allows: the point of the exercise
 */
export function rewardCreative(roomIn, wish, proposal, targets = null) {
  const room = sanitizeRoom(roomIn), t = targets || creativeTargets(room, wish), c = checkCreativeNeufert(room, proposal);
  if (!c.gate) return { reward: 0, parts: null, check: c };
  const storage = Math.min(1, c.storageM3 / t.storage_m3);
  const loft = t.loft ? (c.mezzM2 > 0 && c.mezzanine.use === t.loft.use ? Math.max(0, 1 - Math.abs(c.mezzM2 - t.loft.area) / t.loft.area) : 0) : proposal.mezzanine ? 0 : 1;
  const ask = [t.hang_m > 0 ? Math.min(1, c.hangM / t.hang_m) : null, t.bed ? Math.min(1, c.beds) : null, t.desk ? Math.min(1, c.desks) : null].filter((v) => v != null);
  const wishes = ask.length ? ask.reduce((a, v) => a + v, 0) / ask.length : 1;
  const parts = { storage, loft, wishes, neufert: c.checks.length ? c.passShare : 0, low: !c.storage.some((q) => q.ok) ? 0 : t.low > 0.05 ? Math.min(1, c.lowShare / t.low) : 1 }; // an empty answer passes no check and uses no low floor
  const reward = Object.values(parts).reduce((a, v) => a + v, 0) / 5;
  return { reward: +reward.toFixed(4), parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, +v.toFixed(3)])), check: c };
}
