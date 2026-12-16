// pitchWise repairs its own plan. The watcher (and Grounding DINO, if its service runs) says what is wrong; a planner says what to change (Qwen, or the built-in search without a model);
// the engine carries the change out, fine-tunes the walls, furnishes again and measures. A try is kept only when the plan gets better. Nobody steps in, and nothing is taken from the planner's word.
// Pure functions of plain data (browser, Node, tests).
import { dormerRect, mulberry32, stairRect } from './engine.js';
import { CATALOG } from './catalog.js';
import { furnishPlan } from './furnish.js';
import { HALL, aimAreas, generatePlans, planRoom, sanitizeBrief, scorePlan, slideWalls, typeOf, wallName, windowClashes } from './plans.js';
import { outerSides, outlineOf, trimRects } from './outline.js';
import { watchPlan } from './watcher.js';

const r1 = (v) => Math.round(v * 10) / 10;
const EPS = 1e-6, GAIN = 0.004; // a smaller gain is noise of the search, not a repair
const ESSENTIAL = { bedroom: ['bed_double', 'bed_single'], child: ['bed_single'], bath: ['toilet', 'basin'], wc: ['toilet'], study: ['desk'], living: ['sofa'] };
const SMALLER = { bed_double: ['bed_single'], wardrobe: ['chest', 'shelf'], chest: ['shelf'] };
export const MAX_TRIES = 5, MAX_MOVES = 4;
export const tryKey = (moves) => JSON.stringify((moves || []).slice(0, MAX_MOVES));

/** What the planner may do, in the words it gets. */
export const MOVES = {
  swap_rooms: '{"do":"swap_rooms","a":"room-id","b":"room-id"}  the two rooms trade places (brings a room to a window, next to another room, or out from under the slope)',
  arrange: '{"do":"arrange","rows":[["id","id"],["hall","id"],["id"]]}  a new arrangement of ALL rooms and the hall, a missing room may be put back this way: rows from the upper to the lower gable, each row from left to right (or "columns": from left to right, each from upper to lower). The engine finds the sizes; the hall goes where the stair is',
  resize_room: '{"do":"resize_room","room":"room-id","area":number}  aim for this many usable m2',
  move_wall: '{"do":"move_wall","room":"room-id","side":"left|right|upper|lower","by":metres}  positive = the room grows on that side, every room on the wall line follows',
  move_door: '{"do":"move_door","room":"room-id","to":"start|middle|end"}  along its wall; start = left or upper end (not for "hall")',
  change_piece: '{"do":"change_piece","room":"room-id","piece":"shower|wardrobe|chest|shelf|desk|armchair|bed_double","into":"none|chest|shelf|bed_single"}  leave a piece out or take a smaller one; it is named as a compromise',
  new_layouts: '{"do":"new_layouts","seed":integer,"smaller":0.6-1 optional}  throws the plan away and searches again, with every wanted area times "smaller"; only for a missing room or a plan that cannot be saved',
};

/** The plan problems that a change could solve, as sentences. `seen` = what another reader of the drawing reports (Grounding DINO). */
export const problemsOf = (watch, seen = []) => [...new Set([...(watch.blockers || []), ...(watch.compromises || []), ...(watch.warnings || []).filter((w) => / in .+: /.test(w)), ...seen])];

/**
 * How many rooms must get a new window whatever the layout: rooms that need light minus the openings a room can have. A gable window with the stair behind it lights the hall; one opening lights one
 * room, because a partition must not end in it. That is a fact about the roof, not a fault of the plan, so the loop does not chase it.
 */
export function newWindowsNeeded(room, plan) {
  const st = stairRect(room), taken = (w) => st && (w.wall === 'N' || w.wall === 'S') && st[0] < w.pos + w.width / 2 && st[2] > w.pos - w.width / 2 && (w.wall === 'N' ? st[1] : room.depth - st[3]) < 1.2;
  return Math.max(0, plan.rooms.filter((r) => typeOf(r.type).light).length - (room.windows || []).filter((w) => !w.new && !taken(w)).length - (room.dormers || []).length);
}

/** The problems worth a try, and the ones no layout can solve. */
export function sortProblems(room, cur) {
  const all = problemsOf(cur.watch, cur.seen), need = newWindowsNeeded(room, cur.plan), fixed = cur.watch.metrics?.newWindows <= need ? all.filter((p) => /needs? a new window$/.test(p)) : [];
  return { open: all.filter((p) => !fixed.includes(p)), fixed };
}

/** Bigger is better, compared entry by entry: works at all, then no room missing, then score and number of compromises. Between two plans that do not work only the last entry counts: a missing room that comes back into a broken plan is no repair. */
export function worth(watch, seen = []) {
  const missing = watch.metrics?.missingRooms || 0, value = watch.compositeScore - 0.03 * (watch.compromises?.length || 0) - 0.03 * seen.length;
  return watch.ok ? [1, -missing, 0, +value.toFixed(4)] : [0, 0, 0, +(value - 0.1 * missing - 0.05 * (watch.blockers?.length || 0)).toFixed(4)];
}
export function better(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return a[3] > b[3] + GAIN;
}

const rectsOf = (plan) => Object.fromEntries(plan.rooms.map((r) => [r.id, r.rect.slice()]));
const sideOf = { left: 0, upper: 1, right: 2, lower: 3 };

/** The changed layout scored again with everything the plan carries (chosen doors, furniture, windows that had to move). A window a wall now hits stays a clash unless the plan had already moved as many. */
function rescore(ctx, rects, tweak) {
  const { room, boundary } = ctx, all = room.windows || [], opts = { boundary, aim: tweak.aim, doorAt: tweak.doorAt };
  const hit = all.filter((w) => windowClashes({ ...room, windows: [w] }, rects).length), moved = hit.length <= tweak.movable ? hit : [];
  const base = { ...room, windows: all.filter((w) => !moved.includes(w)) };
  let p = scorePlan(base, tweak.brief, rects, opts);
  if (tweak.polish) p = slideWalls(base, tweak.brief, p, opts, mulberry32(tweak.polish), tweak.topology ? 240 : 90);
  // the polish may have freed a window again
  const now = rectsOf(p), still = moved.filter((w) => windowClashes({ ...room, windows: [w] }, now).length);
  if (still.length !== moved.length) p = scorePlan({ ...room, windows: all.filter((w) => !still.includes(w)) }, tweak.brief, now, opts);
  for (const w of still) p.findings.unshift({ room: 'hall', severity: 'warn', rule: 'window-moved', msg: `The window in the ${wallName(room, w)} has to move: a partition wall ends there. The rooms beside it get their own windows.` });
  return { ...p, score: Math.max(0, p.score - 0.05 * still.length), ...(still.length ? { replacedWindows: still } : {}) };
}

/** Furnish and judge, with a few other orders of placing when a piece does not fit. */
function judge(ctx, plan, seeds = 3) {
  let best = null;
  for (let k = 0; k < seeds; k++) {
    const seed = ctx.seed + k * 7, w = watchPlan(ctx.room, plan, { items: furnishPlan(planRoom(ctx.room, plan), plan, { seed }).items, boundary: ctx.boundary, seed, asked: ctx.asked });
    if (!best || better(worth(w), worth(best))) best = w;
    if (best.metrics.furniturePassRate >= 0.999) break;
  }
  return best;
}

/** An arrangement in rows (or columns) -> rectangles that fill the floor, sized by the wanted areas, with the stair inside the hall. */
export function arrangeRects(room, lists, aim, columns = false) {
  const st = stairRect(room), flip = (r) => (columns ? [r[1], r[0], r[3], r[2]] : r); // columns are rows of the turned plan
  const [W, D] = columns ? [room.depth, room.width] : [room.width, room.depth], s = st && flip(st), size = (id) => (id === 'hall' ? Math.max(HALL.area, s ? (s[2] - s[0]) * (s[3] - s[1]) + 1.5 : 0) : aim[id] || 8);
  // lines between the parts, in proportion; the part with the stair is widened until the stair is inside
  const split = (parts, total, k, lo, hi) => {
    const sum = parts.reduce((a, b) => a + b, 0), c = [0]; parts.forEach((p) => c.push(c.at(-1) + (p / sum) * total));
    if (k < 0 || lo === undefined) return c;
    const a = Math.min(c[k], lo), b = Math.max(c[k + 1], hi), a1 = k === 0 ? 0 : Math.max(0.9 * k, a), b1 = k === parts.length - 1 ? total : Math.min(total - 0.9 * (parts.length - 1 - k), b);
    const left = c[k] || 1, right = total - c[k + 1] || 1;
    return c.map((v, i) => (i <= k ? (k ? (v / left) * a1 : 0) : i === k + 1 ? b1 : b1 + ((v - c[k + 1]) / right) * (total - b1)));
  };
  const kh = lists.findIndex((r) => r.includes('hall')), ys = split(lists.map((r) => r.reduce((t, id) => t + size(id), 0)), D, kh, s?.[1], s?.[3]), out = {};
  lists.forEach((row, i) => { const xs = split(row.map(size), W, row.indexOf('hall'), s?.[0], s?.[2]); row.forEach((id, j) => { out[id] = flip([xs[j], ys[i], xs[j + 1], ys[i + 1]]).map((v) => +v.toFixed(2)); }); });
  return out;
}

/** ctx = { room, asked: the brief as requested, seed, boundary }. One try = a list of moves carried out together. Throws with a reason the planner can read when a move is not possible. */
export function applyMoves(ctx, plan, moves) {
  if (!Array.isArray(moves) || !moves.length) throw new Error('a try needs a list "moves"');
  const fresh = moves.find((m) => m?.do === 'new_layouts');
  if (fresh) {
    const k = Math.min(1, Math.max(0.6, Number(fresh.smaller) || 1)), asked = sanitizeBrief(ctx.asked || plan.fitted);
    const brief = { ...asked, rooms: asked.rooms.map((r) => ({ ...r, area: Math.max(typeOf(r.type).minArea || 2, r1(r.area * k)) })) };
    const pool = generatePlans(ctx.room, brief, { seed: Number.isInteger(fresh.seed) ? fresh.seed : ctx.seed + 11, keep: 4, boundary: ctx.boundary });
    if (!pool.length) throw new Error('no layout came out of this search');
    const all = pool.map((p) => ({ plan: k < 1 ? { ...p, adjusted: [...(p.adjusted || []), `pitchWise made every wanted area ${Math.round((1 - k) * 100)} % smaller to repair the plan.`] } : p, watch: judge(ctx, p, 1) }));
    return all.reduce((a, b) => (better(worth(b.watch), worth(a.watch)) ? b : a));
  }
  let brief = plan.fitted || sanitizeBrief(ctx.asked);
  const ids = new Set(plan.rooms.map((r) => r.id)), listed = moves.filter((m) => m?.do === 'arrange').flatMap((m) => [m.rows || m.columns || []].flat(3));
  // a room that was left out may come back in a new arrangement
  const back = ctx.asked ? sanitizeBrief(ctx.asked).rooms.filter((r) => !ids.has(r.id) && listed.includes(r.id)) : [];
  if (back.length) { back.forEach((r) => ids.add(r.id)); brief = { rooms: [...brief.rooms, ...back.map((r) => ({ ...r, area: Math.max(typeOf(r.type).minArea || 2, r1(r.area * 0.7)) }))], links: sanitizeBrief(ctx.asked).links.filter(([a, b]) => ids.has(a) && ids.has(b)) }; }
  const kind = Object.fromEntries([['hall', 'hall'], ...brief.rooms.map((r) => [r.id, r.type])]);
  const need = (id, hall = false) => { if (!ids.has(id)) throw new Error(`there is no room "${id}"; the rooms are ${[...ids].join(', ')}`); if (id === 'hall' && !hall) throw new Error('the hall holds the stair and stays where it is'); return id; };
  let rects = rectsOf(plan);
  const tweak = { brief, aim: { ...aimAreas(ctx.room, brief), ...(plan.aim || {}) }, doorAt: { ...(plan.doorAt || {}) }, movable: plan.replacedWindows?.length || 0, polish: 0 };
  const pieces = structuredClone(plan.pieces || {});
  for (const m of moves.slice(0, MAX_MOVES)) {
    if (m?.do === 'swap_rooms') {
      const a = need(m.a), b = need(m.b);
      if (a === b) throw new Error('swap_rooms needs two different rooms');
      [rects[a], rects[b]] = [rects[b], rects[a]];
      delete tweak.doorAt[a]; delete tweak.doorAt[b];
      tweak.polish = 1;
    } else if (m?.do === 'arrange') {
      const lists = (Array.isArray(m.rows) ? m.rows : Array.isArray(m.columns) ? m.columns : []).map((r) => [r].flat()).filter((r) => r.length), all = lists.flat();
      const gone = [...ids].filter((id) => !all.includes(id)), odd = all.filter((id, i) => !ids.has(id) || all.indexOf(id) !== i);
      if (gone.length || odd.length) throw new Error(`arrange needs every room once${gone.length ? `, missing: ${gone.join(', ')}` : ''}${odd.length ? `, unknown or twice: ${odd.join(', ')}` : ''}`);
      rects = trimRects(ctx.room, arrangeRects(ctx.room, lists, tweak.aim, !Array.isArray(m.rows)));
      if (!rects) throw new Error('in this arrangement a room would lie outside the outline of the building');
      if (back.length) tweak.movable = Math.max(tweak.movable, 2); // for a whole room a gable window may move
      tweak.doorAt = {}; tweak.polish = 1; tweak.topology = 'arranged';
    } else if (m?.do === 'resize_room') {
      const id = need(m.room, true), area = Number(m.area);
      if (!(area > 0)) throw new Error('resize_room needs an area in m2');
      tweak.aim[id] = Math.min(80, area); tweak.polish = 1;
    } else if (m?.do === 'move_wall') {
      const id = need(m.room, true), k = sideOf[m.side], by = Number(m.by);
      if (k === undefined || !Number.isFinite(by) || !by) throw new Error('move_wall needs side left, right, upper or lower, and by in metres');
      const c = rects[id][k], size = k % 2 ? ctx.room.depth : ctx.room.width;
      const o = outlineOf(ctx.room), fixed = (r, e) => !!o && outerSides(o, r, 0.02).some((s) => s.side === 'WNES'[e]);
      if (c < 0.02 || c > size - 0.02 || fixed(rects[id], k)) throw new Error(`the ${m.side} side of ${id} is an outer wall`);
      const c2 = +(c + (k < 2 ? -by : by)).toFixed(2), next = {};
      for (const [q, r] of Object.entries(rects)) { const n = r.slice(); for (const e of [k % 2, (k % 2) + 2]) if (Math.abs(n[e] - c) < 0.011 && !fixed(r, e)) n[e] = c2; next[q] = n; }
      if (o && !trimRects(ctx.room, next)) throw new Error('a room would reach outside the outline of the building');

      if (Object.values(next).some((r) => r[2] - r[0] < 0.8 || r[3] - r[1] < 0.8)) throw new Error('a room on that wall line would be narrower than 0.8 m');
      rects = next;
    } else if (m?.do === 'move_door') {
      const at = { start: 0, middle: 0.5, end: 1 }[m.to];
      if (at === undefined) throw new Error('move_door needs "to": start, middle or end');
      tweak.doorAt[need(m.room)] = at;
    } else if (m?.do === 'change_piece') {
      const id = need(m.room), list = (pieces[id] ||= {}), from = String(m.piece), to = String(m.into ?? 'none');
      if (!CATALOG[from]) throw new Error(`there is no piece "${from}"`);
      if (to === 'none') {
        if (ESSENTIAL[kind[id]]?.includes(from)) throw new Error(`a ${typeOf(kind[id]).label.toLowerCase()} keeps its ${from}`);
        list.remove = [...new Set([...(list.remove || []), from])];
      } else {
        if (!SMALLER[from]?.includes(to)) throw new Error(`"${from}" can become ${SMALLER[from]?.join(' or ') || 'none'} only`);
        list.replace = { ...(list.replace || {}), [from]: to };
      }
    } else throw new Error(`unknown move "${m?.do}"; the moves are ${Object.keys(MOVES).join(', ')}`);
  }
  const stair = stairRect(ctx.room), hall = rects.hall;
  if (stair && hall && (hall[0] > stair[0] + EPS || hall[1] > stair[1] + EPS || hall[2] < stair[2] - EPS || hall[3] < stair[3] - EPS)) throw new Error(`the hall has to keep the stair (x ${r1(stair[0])}-${r1(stair[2])}, y ${r1(stair[1])}-${r1(stair[3])})`);
  const carry = { topology: tweak.topology || plan.topology, inspiredBy: plan.inspiredBy, adjusted: back.length ? (plan.adjusted || []).filter((t) => !/left out/.test(t)) : plan.adjusted, fitted: brief, aim: tweak.aim, doorAt: tweak.doorAt, pieces };
  // one idea, several ways to set the walls: the wall positions with the best score can be the ones where the shower no longer fits, and a good idea must not fail because of that
  let best = null;
  for (const polish of tweak.polish ? [0, 1, 2, 3] : [0]) {
    const p = { ...rescore(ctx, rects, { ...tweak, polish }), ...carry }, got = { plan: p, watch: judge(ctx, p, 1) };
    if (!best || better(worth(got.watch), worth(best.watch))) best = got;
  }
  if (best.watch.metrics.furniturePassRate < 0.999) { const w = judge(ctx, best.plan); if (better(worth(w), worth(best.watch))) best.watch = w; }
  return best;
}

/** Carry out the tries of one round, each from the same plan. Returns { best | null, report: [{ why, moves, ok, kept, gain, solved, new, error }] }. `look(plan, items)` may add what DINO sees. */
export async function runTries(ctx, cur, tries, look = null, done = new Set()) {
  const before = problemsOf(cur.watch, cur.seen), report = [];
  let best = null;
  for (const t of (Array.isArray(tries) ? tries : []).slice(0, MAX_TRIES)) {
    const row = { why: String(t?.why || '').slice(0, 160), moves: Array.isArray(t?.moves) ? t.moves.slice(0, MAX_MOVES) : [] };
    report.push(row);
    const key = tryKey(row.moves);
    if (done.has(key)) { Object.assign(row, { ok: false, error: 'already tried on this plan' }); continue; }
    done.add(key);
    try {
      const got = applyMoves(ctx, cur.plan, t?.moves);
      got.seen = look && better(worth(got.watch), worth(cur.watch, cur.seen)) ? await look(got.plan, got.watch.items) : [];
      const now = problemsOf(got.watch, got.seen);
      Object.assign(row, { ok: true, grade: got.watch.grade, gain: Math.round((worth(got.watch, got.seen)[3] - worth(cur.watch, cur.seen)[3]) * 100), solved: before.filter((p) => !now.includes(p)), new: now.filter((p) => !before.includes(p)) });
      if (better(worth(got.watch, got.seen), worth(cur.watch, cur.seen)) && (!best || better(worth(got.watch, got.seen), worth(best.watch, best.seen)))) { best = got; best.row = row; }
    } catch (e) { Object.assign(row, { ok: false, error: e.message }); }
  }
  if (best) best.row.kept = true;
  return { best, report };
}

/** The same moves without a model: every swap of two rooms, then doors, then furniture. What Qwen is measured against, and the fallback when it does not answer. */
export function ruleTries(cur, room = null, rng = mulberry32(5)) {
  const there = cur.plan.rooms.map((r) => r.id).filter((id) => id !== 'hall'), gone = (cur.asked?.rooms || []).map((r) => r.id).filter((id) => !there.includes(id)), ids = there, w = cur.watch, out = [];
  if (w.metrics.missingRooms > 0) out.push(...[[21, 0.8], [33, 0.65]].map(([seed, smaller]) => ({ why: 'a room is missing', moves: [{ do: 'new_layouts', seed, smaller }] })));
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.push({ why: 'swap', moves: [{ do: 'swap_rooms', a: ids[i], b: ids[j] }] });
  for (const id of ids) { const r = cur.plan.rooms.find((q) => q.id === id), want = cur.asked?.rooms.find((q) => q.id === id)?.area; if (want && (r.counted < 0.75 * want || r.counted > 2 * want + 2)) out.push({ why: 'size', moves: [{ do: 'resize_room', room: id, area: want }] }); }
  for (let k = 0; room && k < 12; k++) { // arrangements drawn at random: two or three rows or columns
    const order = ['hall', ...ids, ...(k % 3 ? gone : [])].sort(() => rng() - 0.5), n = 2 + Math.floor(rng() * 2), rows = Array.from({ length: n }, () => []);
    order.forEach((id, i) => rows[i < n ? i : Math.floor(rng() * n)].push(id));
    out.push({ why: 'arrangement', moves: [{ do: 'arrange', [rng() < 0.6 ? 'rows' : 'columns']: rows }] });
  }
  for (const id of ids) for (const to of ['start', 'middle', 'end']) if (w.metrics.doorConflicts || w.metrics.furniturePassRate < 0.999) out.push({ why: 'door', moves: [{ do: 'move_door', room: id, to }] });
  for (const it of w.items || []) if (w.warnings.some((x) => x.startsWith(`${it.type} in ${it.spec.room}:`)) && !ESSENTIAL[cur.plan.rooms.find((r) => r.id === it.spec.room)?.type]?.includes(it.type)) out.push({ why: 'piece', moves: [{ do: 'change_piece', room: it.spec.room, piece: it.type, into: 'none' }] });
  return out;
}

/** The plan in words and numbers for the planner: short, in metres, left to right and upper to lower. */
export function describePlan(room, cur) {
  const p = cur.plan, at = (r) => `x ${r[0].toFixed(1)}-${r[2].toFixed(1)}, y ${r[1].toFixed(1)}-${r[3].toFixed(1)}`, name = { N: 'upper gable', S: 'lower gable', W: 'left eaves', E: 'right eaves' };
  const want = Object.fromEntries((cur.asked?.rooms || []).map((r) => [r.id, r.area])), out = (cur.asked?.rooms || []).filter((r) => !p.rooms.some((q) => q.id === r.id));
  return [
    `Roof storey ${room.width} x ${room.depth} m. x runs left to right between the eaves (low at both sides, ridge at x ${(room.width / 2).toFixed(1)}), y runs from the upper gable (0) to the lower gable (${room.depth}).`,
    ...(room.outline ? [`The building is NOT the full rectangle. Its outline runs through the corners (x, y): ${room.outline.map((q) => q.map(r1).join(',')).join(' - ')}. No room can lie outside it; rooms are cut to it.`] : []),
    `${stairRect(room) ? `Stair (must stay inside the hall): ${at(stairRect(room))}. ` : ''}Windows: ${(room.windows || []).map((w) => `${w.at === undefined && !w.line ? name[w.wall] : wallName(room, w)} at ${w.pos.toFixed(1)} (${w.width} m wide)`).join('; ') || 'none'}. Dormers: ${(room.dormers || []).map((d) => `${d.side} slope, ${at(dormerRect(room, d))}`).join('; ') || 'none'}.`,
    `Rooms: ${p.rooms.map((r) => `${r.id} (${r.type}) ${at(r.rect)}, ${r1(r.counted)} m2 usable${want[r.id] ? ` of ${want[r.id]} asked` : ''}${p.daylight?.[r.id] ? `, light: ${{ window: 'window', dormer: 'dormer', 'new-gable': 'NONE YET, needs a new gable window', 'new-roof': 'NONE YET, needs a roof window', none: 'NONE' }[p.daylight[r.id].by]}` : ''}`).join(' | ')}`,
    ...(out.length ? [`MISSING, asked for but not in the plan: ${out.map((r) => `${r.id} (${r.type}, ${r.area} m2)`).join(', ')}.`] : []),
    `Doors: ${p.doors.map((d) => `${d.a}->${d.b} at ${d.mid.map((v) => v.toFixed(1)).join(',')}`).join('; ')}.`,
  ].join('\n');
}
