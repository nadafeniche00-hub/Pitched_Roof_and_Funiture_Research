// Iteration loop for the furniture layout - a simplified version of the Swalloop loop (Loop Start -> body -> Loop End).
//
//   Loop Start   the current layout (state) and, for Fold, the list of pieces
//   body         one pass: place or move ONE piece to its best position, anchors from the pattern tree respected
//   Loop End     Max iter. and Tolerance as in Swalloop; History = one frame per pass, replayable
//
// Two kinds, as in Swalloop:
//   repeat  improve the layout you have: each pass takes the worst piece (failing, breaking rules) and tries better
//           positions; a move is kept only if the design score goes up. Stops when every piece has been tried without
//           gain, when the gain stays under Tolerance three passes in a row, or at Max iter.
//   fold    build the layout piece by piece (hardest first): one piece per pass, the result is the layout after the last one.
//
// design score = Usable-Space Index - rule penalty (rules.js), so a layout that fits but breaks planning rules loses.
import { CATALOG } from './catalog.js';
import { defOf } from './params.js';
import { DEFAULT_RULES, candidatesFor, evaluate, itemRects, mulberry32, occupancy } from './engine.js';
import { checkLayout, layoutPenalty } from './rules.js';
import { specFilter } from './patterns.js';
import { bedToDoors } from './doors.js';

export const LOOP_KINDS = {
  repeat: { label: 'Repeat', hint: 'Improve the layout piece by piece, keep only moves that raise the score.' },
  fold: { label: 'Fold', hint: 'Build the layout from nothing, one piece per pass, hardest first.' },
};

export function designScore(room, items, { rules, disabled } = {}) {
  const result = evaluate(room, items, { rules });
  const findings = checkLayout(room, items, result, { disabled });
  return { result, findings, index: result.metrics.index, score: result.metrics.index - layoutPenalty(findings) };
}

/** Valid positions of one piece, anchored by its pattern spec; falls back to any position if the anchor cannot be met. */
function positionsFor(room, items, id, rules, jitter) {
  const it = items.find((i) => i.id === id);
  const { g, occ } = occupancy(room, items, id);
  const filter = specFilter(room, it.spec);
  const minRatio = room.roomDoors && it.type.startsWith('bed_') ? rules.fitTolerance : undefined; // a bed in a plan: every place the check calls fine, the head wall is worth more than the last few percent of free side
  const cands = candidatesFor(g, occ, room, it, rules, { filter, jitter, minRatio });
  if (cands.length || !filter) return { cands, relaxed: false };
  return { cands: candidatesFor(g, occ, room, it, rules, { filter: specFilter(room, it.spec, true), jitter }), relaxed: true };
}

const FAR = 0.4; // per metre between a bed and the door, up to 2 m
/** A bed first looks for its place by the door of its room (bedToDoors), and only then for the cheapest one. Other pieces, and rooms without known doors: unchanged. */
function byDoor(room, it, cands, pick = 0) {
  const doors = it.type.startsWith('bed_') && room.roomDoors?.[it.spec?.room];
  if (!doors?.length) return cands;
  const def = defOf(it), gap = (b) => Math.min(...doors.map(({ swing: r }) => Math.hypot(Math.max(0, r[0] - b[2], b[0] - r[2]), Math.max(0, r[1] - b[3], b[1] - r[3]))));
  const rank = new Map(cands.map((c) => { const b = itemRects(def, c.cand).body; return [c, [bedToDoors(doors, b, c.cand.rot), c.cost - FAR * Math.min(gap(b), 2)]]; })); // on the same wall: rather away from the door
  const list = cands.slice().sort((a, b) => rank.get(a)[0] - rank.get(b)[0] || rank.get(a)[1] - rank.get(b)[1]);
  // pick 1, 2, ...: the next places that really are other ones (another head wall, or 80 cm away from those before), for furnishPlan when the first one leaves no room for the rest
  for (let k = 0; k < pick && list.length > 1; k++) {
    const { x, y, rot } = list[0].cand, rest = list.filter((c) => c.cand.rot !== rot || Math.hypot(c.cand.x - x, c.cand.y - y) >= 0.8);
    if (!rest.length) return [];
    list.splice(0, list.length, ...rest);
  }
  return list;
}

const label = (items, id) => defOf(items.find((i) => i.id === id)).label;
const difficulty = (it) => { const d = defOf(it); return d.bodyH * 10 + d.w * d.d; };

/**
 * The loop as a generator: yields frame 0 (the start) and then one frame per pass, so a UI can animate while it runs.
 * Frame: { i, items, score, index, warns, infos, piece, accepted, note }.
 */
export function* loopSteps(room, items, opts = {}) {
  const rules = { ...DEFAULT_RULES, ...(opts.rules || {}) };
  const disabled = opts.disabled || [];
  const rng = mulberry32(opts.seed ?? 1);
  const maxIter = opts.maxIter ?? 20;
  const tolerance = opts.tolerance ?? 0.002;
  const measure = (its) => designScore(room, its, { rules, disabled });
  const frame = (i, its, m, extra) => ({
    i, items: its, score: m.score, index: m.index,
    warns: m.findings.filter((f) => f.severity === 'warn').length,
    infos: m.findings.filter((f) => f.severity === 'info').length,
    ...extra,
  });

  const fold = opts.kind === 'fold';
  let cur = items.filter((it) => CATALOG[it.type]).map((it) => ({ ...it, placed: fold ? false : it.placed }));
  let m = measure(cur);
  yield frame(0, cur, m, { piece: null, accepted: true, note: fold ? 'Start: nothing placed' : 'Start' });

  if (fold) {
    const first = (it) => (room.roomDoors && it.type.startsWith('bed_') ? 1 : 0); // in a plan with doors the head wall of the bed decides the rest of the bedroom
    const order = cur.slice().sort((a, b) => first(b) - first(a) || difficulty(b) - difficulty(a)).map((it) => it.id);
    const rectsHit = (a, b) => a[0] < b[2] - 1e-4 && b[0] < a[2] - 1e-4 && a[1] < b[3] - 1e-4 && b[1] < a[3] - 1e-4;
    for (let pass = 1; pass <= Math.min(maxIter, order.length); pass++) {
      const id = order[pass - 1];
      const { cands: found, relaxed } = positionsFor(room, cur, id, rules, null);
      const cands = byDoor(room, cur.find((it) => it.id === id), found, opts.bedPick);
      if (cands.length) {
        // Prefer the cheapest candidate whose body does not block any already-placed piece's front/back/side clearance zone
        const prevZones = cur.filter((p) => p.placed).flatMap((p) => {
          const r = itemRects(defOf(p), p);
          return [r.front, r.back, r.sideA, r.sideB].filter(Boolean);
        });
        const def = defOf(cur.find((it) => it.id === id));
        const chosen = cands.find((c) => {
          const body = itemRects(def, c.cand).body;
          return !prevZones.some((z) => rectsHit(body, z));
        }) || cands[0];
        cur = cur.map((it) => (it.id === id ? { ...chosen.cand, placed: true } : it));
      }
      m = measure(cur);
      const note = !cands.length ? `${label(cur, id)}: no position left` : relaxed ? `${label(cur, id)} placed - anchor could not be met` : `${label(cur, id)} placed`;
      yield frame(pass, cur, m, { piece: id, accepted: cands.length > 0, note });
    }
    return;
  }

  const tried = new Set();
  let quiet = 0;
  const rank = (it) => {
    const r = m.result.items.find((x) => x.id === it.id);
    const base = !it.placed ? 3 : { fail: 2, warn: 1, ok: 0 }[r.status];
    return base * 10 + m.findings.filter((f) => f.itemId === it.id).length;
  };
  for (let pass = 1; pass <= maxIter; pass++) {
    const pool = cur.filter((it) => !tried.has(it.id)).sort((a, b) => rank(b) - rank(a));
    if (!pool.length) return; // every piece tried without gain: converged
    const target = pool[0];
    const { cands } = positionsFor(room, cur, target.id, rules, () => rng() * 0.3);
    let best = null;
    for (const c of cands.slice(0, 6)) {
      const next = cur.map((it) => (it.id === target.id ? { ...c.cand, placed: true } : it));
      const s = measure(next);
      if (!best || s.score > best.s.score) best = { next, s };
    }
    if (best && best.s.score > m.score + 1e-9) {
      const gain = best.s.score - m.score;
      cur = best.next;
      m = best.s;
      tried.clear();
      quiet = gain < tolerance ? quiet + 1 : 0;
      yield frame(pass, cur, m, { piece: target.id, accepted: true, note: `${label(cur, target.id)} moved (+${gain.toFixed(3)})` });
      if (quiet >= 3) return;
    } else {
      tried.add(target.id);
      yield frame(pass, cur, m, { piece: target.id, accepted: false, note: `${label(cur, target.id)}: no better position` });
    }
  }
}

/** Run the whole loop. `best` is the index of the highest-scoring frame. */
export function runLoop(room, items, opts = {}) {
  const frames = [...loopSteps(room, items, opts)];
  let best = 0;
  frames.forEach((f, i) => { if (f.score > frames[best].score) best = i; });
  return { frames, best, count: frames.length - 1, stopped: frames.length - 1 >= (opts.maxIter ?? 20) ? 'max' : 'converged' };
}
