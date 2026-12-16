// Furnish the rooms of a generated plan: every room gets a small programme, each piece is anchored to its room rectangle
// (spec.within is a hard limit) and to a wall rule, then the fold loop places them hardest-first.
// Pure functions of plain data (browser, Node, tests). The programmes are rules of thumb for exploration.
import { runLoop } from './iterate.js';
import { bedToDoors, freeRects, roomDoors } from './doors.js';
import { evaluate, itemRects } from './engine.js';
import { defOf } from './params.js';
import { netRect } from './plans.js';

// [catalogue type, anchor] per room type. Kitchens have no catalogue pieces yet, so they stay empty.
const PROGRAMME = {
  bedroom: (area) => [[area >= 10 ? 'bed_double' : 'bed_single', 'wall'], ['wardrobe', 'wall'], ['chest', 'wall']],
  child: () => [['bed_single', 'wall'], ['desk', 'light'], ['wardrobe', 'wall']],
  living: () => [['sofa', 'wall'], ['armchair', 'free'], ['shelf', 'wall']],
  study: () => [['desk', 'light'], ['shelf', 'wall']],
  bath: (area) => (area >= 4 ? [['toilet', 'wall'], ['basin', 'wall'], ['shower', 'wall']] : [['toilet', 'wall'], ['basin', 'wall']]),
  wc: () => [['toilet', 'wall'], ['basin', 'wall']],
  storage: () => [['shelf', 'wall']],
  kitchen: () => [],
};

/** Items for the rooms of one plan, each limited to its own rectangle. */
export function programmeFor(plan, room) {
  const items = [];
  for (const r of plan.rooms) {
    const make = PROGRAMME[r.type];
    if (!make) continue;
    const other = plan.pieces?.[r.id] || {}; // a repair (planRepair.js) may leave a piece out or take a smaller one: { remove: [type], replace: { from: to } }
    make(r.counted).forEach(([first, anchor], k) => {
      if (other.remove?.includes(first)) return;
      const type = other.replace?.[first] || first;
      const spec = { within: room ? netRect(room, r.rect) : r.rect, room: r.id }; // between the walls: nothing stands in a wall
      if (anchor === 'light') spec.near = 'light'; else spec.backTo = anchor;
      items.push({ id: `${r.id}-${type}-${k}`, type, x: 0, y: 0, rot: 0, placed: false, spec });
    });
  }
  return items;
}

const isBed = (it) => it.type.startsWith('bed_');
const BED_COST = [0, 0.5, 1, 2]; // per bedToDoors

/** Furnish a whole plan. Returns { items, placed, total, byRoom } (byRoom: room id -> { placed, total }). */
export function furnishPlan(room, plan, opts = {}) {
  const items = programmeFor(plan, room);
  if (!items.length) return { items: [], placed: 0, total: 0, byRoom: {} };
  // the swing of every door of the plan stays free: it is part of the room for the engine (room.swings)
  const swings = freeRects(plan);
  const doors = Object.fromEntries(plan.rooms.map((r) => [r.id, roomDoors(plan, r.id)]));
  const real = swings.length ? { ...room, swings, roomDoors: doors } : room;
  const run = (its, bedPick) => runLoop(real, its, { kind: 'fold', seed: opts.seed ?? 1, rules: opts.rules, disabled: opts.disabled, bedPick }).frames.at(-1).items;
  let out = run(items, 0);
  // a bedroom where something does not fit: try up to five other places for the bed and keep the one where most works. A piece that fits counts 1, the right head wall half a piece, a bed beside the door costs two, no bed at all more than anything else.
  for (const id of swings.length ? new Set(out.filter(isBed).map((it) => it.spec.room)) : []) {
    const value = (all) => {
      const own = new Set(all.filter((it) => it.spec.room === id).map((it) => it.id)), fit = evaluate(real, all, { rules: opts.rules }).items.filter((c) => own.has(c.id) && c.status === 'ok').length;
      return { fit, all: fit === own.size, v: fit - all.filter((it) => own.has(it.id) && isBed(it)).reduce((s, it) => s + (it.placed ? BED_COST[bedToDoors(doors[id], itemRects(defOf(it), it).body, it.rot)] : 9), 0) };
    };
    let best = value(out);
    for (let pick = 1; pick <= 5 && !best.all; pick++) {
      const other = new Map(run(items.filter((it) => it.spec.room === id), pick).map((it) => [it.id, it]));
      const next = out.map((it) => other.get(it.id) || it), v = value(next);
      if (v.v > best.v) { best = v; out = next; }
    }
  }
  const byRoom = {};
  for (const it of out) {
    const r = (byRoom[it.spec.room] ||= { placed: 0, total: 0 });
    r.total += 1;
    if (it.placed) r.placed += 1;
  }
  return { items: out, placed: out.filter((i) => i.placed).length, total: out.length, byRoom };
}
