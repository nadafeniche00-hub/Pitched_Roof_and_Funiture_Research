// How far could a roof be optimized, and by what? For one roof and one brief: the usable share of the floor now, and after each roof change the designer could make;
// for every change the best layout is searched again by the engine (shared/plans.js) and scored. Nothing here comes from a model.
//   usableShare = counted floor / gross floor, counted by the engine's rule (full above 2.0 m, half between 1.0 and 2.0 m, shared/plans.js countedArea)
//   score       = the best layout's score (scorePlan, 0 to 1) for the same brief
// The changes are the ones a roof can really take: raise the knee wall (Drempel), steepen the pitch, add dormers. Limits: knee wall 1.8 m, pitch 60 degrees, three dormers.
import { sanitizeRoom } from '../../shared/engine.js';
import { countedArea, generatePlans } from '../../shared/plans.js';

export const usableShare = (room) => { const c = countedArea(room, [0, 0, room.width, room.depth]); return c.gross > 0 ? c.counted / c.gross : 0; };
const ridgeOf = (r) => r.kneeWall + (r.width / 2) * Math.tan((r.pitch * Math.PI) / 180);
const dormers = (r, list) => list.map(([side, f]) => ({ side, center: +(r.depth * f).toFixed(1) }));

export const CHANGES = [
  { id: 'knee03', label: 'knee wall +0.3 m', icon: 'ruler', apply: (r) => ({ kneeWall: Math.min(1.8, r.kneeWall + 0.3) }) },
  { id: 'knee06', label: 'knee wall +0.6 m', icon: 'ruler', apply: (r) => ({ kneeWall: Math.min(1.8, r.kneeWall + 0.6) }) },
  { id: 'pitch8', label: 'steeper by 8°', icon: 'trending', apply: (r) => ({ pitch: Math.min(60, r.pitch + 8) }) },
  { id: 'dorm2', label: '2 dormers, both sides', icon: 'building', apply: (r) => ({ dormers: dormers(r, [['left', 0.3], ['right', 0.7]]) }) },
  { id: 'dorm3', label: '3 dormers', icon: 'building', apply: (r) => ({ dormers: dormers(r, [['left', 0.25], ['right', 0.5], ['left', 0.75]]) }) },
  { id: 'knee03dorm2', label: 'knee +0.3 m and 2 dormers', icon: 'cube', apply: (r) => ({ kneeWall: Math.min(1.8, r.kneeWall + 0.3), dormers: dormers(r, [['left', 0.3], ['right', 0.7]]) }) },
];

const best = (room, brief, seed) => {
  const p = generatePlans(room, brief, { seed, keep: 1, tries: 150 })[0];
  return p ? { score: +p.score.toFixed(4), counted_m2: +p.rooms.reduce((a, r) => a + (r.counted || 0), 0).toFixed(1) } : { score: null, counted_m2: null };
};

/** { base: {share, score}, options: [{id, label, roof, share, score, dShare, dScore}], bestOption } */
export function roofOptions(room, brief, { seed = 7 } = {}) {
  const base = { share: +usableShare(room).toFixed(4), ...best(room, brief, seed), ridge: +ridgeOf(room).toFixed(2) };
  const options = CHANGES.map((c) => {
    const patch = c.apply(room);
    const next = sanitizeRoom({ ...room, ...patch, maxHeight: Math.min(6, Math.max(room.maxHeight, ridgeOf({ ...room, ...patch }) + 0.1)) });
    const share = usableShare(next), b = best(next, brief, seed);
    return { id: c.id, label: c.label, icon: c.icon, roof: { width: next.width, depth: next.depth, kneeWall: next.kneeWall, pitch: next.pitch, maxHeight: next.maxHeight, dormers: next.dormers, stair: next.stair },
      share: +share.toFixed(4), score: b.score, counted_m2: b.counted_m2, dShare: +(share - base.share).toFixed(4), dScore: b.score != null && base.score != null ? +(b.score - base.score).toFixed(4) : null };
  });
  const ranked = options.filter((o) => o.score != null).sort((a, b) => b.share + b.score - (a.share + a.score));
  return { base, options, bestOption: ranked[0] && ranked[0].dShare + ranked[0].dScore > 0 ? ranked[0].id : null };
}

// ---------------------------------------------------------------- creative space: storage under the eaves and a mezzanine
// A proposal (made by a language model, or by hand) is MEASURED here, never trusted:
//   { storage: [{ side: 'left'|'right', y0, y1, depth, height }], mezzanine: null | { x0, x1, y0, y1, deckHeight }, idea? }
// x runs across the slope (0 to width), y along the ridge (0 to depth), metres. Rules (geometry and ergonomics, not a building-code check: fire, stair and guard rules differ by Land, verify):
//   storage:   depth 0.3 to 0.9 m, height 0.3 to 1.2 m, at least 0.6 m long, under the roof at its inner edge, not on the stair opening, not overlapping its neighbour
//   mezzanine: at least 4 m2, deck 2.1 to 2.6 m above the floor, at least 1.0 m free above the deck along both long edges, not on the stair opening
import { roofHeight, stairRect } from '../../shared/engine.js';

const overlap = (a, b) => a[0] < b[2] - 1e-6 && a[2] > b[0] + 1e-6 && a[1] < b[3] - 1e-6 && a[3] > b[1] + 1e-6;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const sample = (a, b, n = 7) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

export function checkCreative(room, p) {
  const errors = [], st = stairRect(room), W = room.width, D = room.depth;
  const out = { storage: [], mezzanine: null, storageM2: 0, storageM3: 0, mezzM2: 0 };
  const list = Array.isArray(p?.storage) ? p.storage : [];
  const boxes = { left: [], right: [] };
  list.slice(0, 8).forEach((s, i) => {
    const tag = `storage ${i + 1}`;
    if (!['left', 'right'].includes(s?.side) || ![s.y0, s.y1, s.depth, s.height].every(num)) { errors.push(`${tag}: needs side (left or right), y0, y1, depth, height as numbers`); return; }
    const len = s.y1 - s.y0;
    if (s.y0 < -1e-6 || s.y1 > D + 1e-6 || len < 0.6) { errors.push(`${tag}: y0 to y1 must lie inside 0 to ${D} m and be at least 0.6 m long`); return; }
    if (s.depth < 0.3 || s.depth > 0.9 || s.height < 0.3 || s.height > 1.2) { errors.push(`${tag}: depth must be 0.3 to 0.9 m and height 0.3 to 1.2 m`); return; }
    const rect = s.side === 'left' ? [0, s.y0, s.depth, s.y1] : [W - s.depth, s.y0, W, s.y1], xin = s.side === 'left' ? s.depth : W - s.depth;
    const low = Math.min(...sample(s.y0, s.y1).map((y) => roofHeight(room, xin, y)));
    if (low < s.height - 0.02) { errors.push(`${tag}: the roof is only ${low.toFixed(2)} m high at its inner edge, the cabinet is ${s.height} m`); return; }
    if (st && overlap(rect, st)) { errors.push(`${tag}: stands on the stair opening`); return; }
    if (boxes[s.side].some((r) => overlap(rect, r))) { errors.push(`${tag}: overlaps another cabinet on the ${s.side} side`); return; }
    boxes[s.side].push(rect);
    out.storage.push({ side: s.side, y0: s.y0, y1: s.y1, depth: s.depth, height: s.height });
    out.storageM2 += s.depth * len; out.storageM3 += s.depth * len * s.height;
  });
  const m = p?.mezzanine;
  if (m) {
    if (![m.x0, m.x1, m.y0, m.y1, m.deckHeight].every(num)) errors.push('mezzanine: needs x0, x1, y0, y1, deckHeight as numbers');
    else if (m.x0 < -1e-6 || m.x1 > W + 1e-6 || m.y0 < -1e-6 || m.y1 > D + 1e-6 || m.x1 <= m.x0 || m.y1 <= m.y0) errors.push(`mezzanine: must lie inside the footprint 0 to ${W} (x) and 0 to ${D} (y) m`);
    else if (m.deckHeight < 2.1 || m.deckHeight > 2.6) errors.push('mezzanine: deckHeight must be 2.1 to 2.6 m, so that there is headroom below');
    else {
      const area = (m.x1 - m.x0) * (m.y1 - m.y0), rect = [m.x0, m.y0, m.x1, m.y1];
      const free = Math.min(...[m.x0, m.x1].flatMap((x) => sample(m.y0, m.y1).map((y) => roofHeight(room, x, y)))) - m.deckHeight;
      if (area < 4) errors.push(`mezzanine: only ${area.toFixed(1)} m2, at least 4 m2 wanted`);
      else if (free < 1.0 - 0.02) errors.push(`mezzanine: only ${free.toFixed(2)} m free above the deck along its long edges, at least 1.0 m wanted (make it narrower or lower)`);
      else if (st && overlap(rect, st)) errors.push('mezzanine: covers the stair opening');
      else { out.mezzanine = { x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1, deckHeight: m.deckHeight, freeAbove: +free.toFixed(2) }; out.mezzM2 = area; }
    }
  }
  return { ok: errors.length === 0, errors, ...out, storageM2: +out.storageM2.toFixed(1), storageM3: +out.storageM3.toFixed(2), mezzM2: +out.mezzM2.toFixed(1), idea: typeof p?.idea === 'string' ? p.idea.slice(0, 160) : '' };
}

/** The same creative space by rule, no model: the largest mezzanine the roof allows and cabinets along the free eaves. A baseline for what a model proposes. */
export function creativeSpace(room) {
  const W = room.width, D = room.depth, t = Math.tan((room.pitch * Math.PI) / 180), st = stairRect(room), y0 = st ? Math.min(D - 2, st[3] + 0.2) : 0.4;
  const y1 = D - 0.2, deck = 2.3, xe = (deck + 1.0 - room.kneeWall) / t;
  const proposal = { storage: ['left', 'right'].map((side) => ({ side, y0, y1, depth: 0.6, height: +Math.max(0.3, Math.min(1.0, Math.min(...sample(y0, y1).map((y) => roofHeight(room, side === 'left' ? 0.6 : W - 0.6, y))) - 0.02)).toFixed(2) })), mezzanine: xe <= W / 2 - 0.4 ? { x0: +xe.toFixed(2), x1: +(W - xe).toFixed(2), y0: +(y0 + 0.2).toFixed(2), y1: +y1.toFixed(2), deckHeight: deck } : null };
  return { proposal, ...checkCreative(room, proposal) };
}

/** Every mezzanine a roof allows, ALWAYS centred on the ridge axis (x = width / 2), never off to one side.
 *  Variants: deck height 2.1 / 2.3 / 2.6 m (the higher the deck, the narrower it must be to keep 1.0 m free above its long edges) x length 100 / 75 / 50 % of the free run along the ridge (after the stair opening), centred in that run.
 *  Each variant is measured by checkCreative; a variant that does not work is returned with its reason. */
export function mezzanineOptions(room) {
  const W = room.width, D = room.depth, t = Math.tan((room.pitch * Math.PI) / 180), st = stairRect(room);
  const zy0 = st ? Math.min(D - 2, st[3] + 0.2) : 0.4, zy1 = D - 0.2, zl = zy1 - zy0, out = [];
  for (const deck of [2.1, 2.3, 2.6]) for (const frac of [1, 0.75, 0.5]) {
    const xe = Math.ceil(((deck + 1.0 - room.kneeWall) / t) * 100) / 100, hw = W / 2 - xe, len = zl * frac, y0 = zy0 + (zl - len) / 2;
    const base = { deck, frac };
    if (hw <= 0.3) { out.push({ ...base, ok: false, error: `the roof is too low: 1.0 m above a ${deck} m deck needs ${xe.toFixed(1)} m from the wall, the ridge is at ${(W / 2).toFixed(1)} m` }); continue; }
    const c = checkCreative(room, { storage: [], mezzanine: { x0: +(W / 2 - hw).toFixed(2), x1: +(W / 2 + hw).toFixed(2), y0: +y0.toFixed(2), y1: +(y0 + len).toFixed(2), deckHeight: deck } });
    out.push(c.mezzanine ? { ...base, ok: true, m: c.mezzanine, area: c.mezzM2 } : { ...base, ok: false, error: c.errors[0] });
  }
  return out;
}
