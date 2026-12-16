// pitchWise Architectural Watcher: hard-gate verifier for layouts, circulation, furniture fit under the pitched roof, and sketched boundaries.
// Pure functions of plain data (browser, Node, tests). Used by the live app, the agent, and the v2 training-data generator.
import { evaluate, itemRects, sanitizeRoom } from './engine.js';
import { furnishPlan } from './furnish.js';
import { bedToDoors, freeRects, roomDoors } from './doors.js';
import { defOf } from './params.js';
import { checkBoundaryConstraints } from './boundary.js';
import { withOutline } from './outlineFit.js';
import { HALL_SHARE, planRoom, typeOf } from './plans.js';

export const NO_PASS_THROUGH = new Set(['bedroom', 'child', 'bath', 'wc', 'storage']);

const SMALL = 0.75; // a room below this share of the area asked for is a compromise
/** What the grade means, in words. */
export const gradeWord = (w) => (!w?.ok ? 'BLOCKED' : w.grade === 'A' ? 'PASS' : w.grade === 'C' ? 'NOT EVERYTHING ASKED FOR' : 'PASS WITH COMPROMISES');

/**
 * Inspect a generated or sketched plan + its furnished items and return hard blockers, warnings, and a furniture-aware composite score.
 * Grades: A = everything asked for, every living space has a window, the furniture fits. B = works, with the compromises that are listed. C = a requested room is missing, or a blocker. FAIL = does not work.
 * `asked` = the brief as requested, before rooms were left out or made smaller: without it missing rooms cannot be seen.
 */
export function watchPlan(roomIn, plan, { items = null, boundary = null, seed = 1, asked = null } = {}) {
  if (!plan || !Array.isArray(plan.rooms) || !plan.rooms.length) {
    return { ok: false, grade: 'FAIL', compositeScore: 0, blockers: ['No valid plan rooms.'], warnings: [], compromises: [], metrics: {} };
  }
  const room = planRoom(sanitizeRoom(withOutline(roomIn, boundary)), plan); // with the windows this plan adds or moves

  const furn = items ? { items, placed: items.filter((i) => i.placed).length, total: items.length } : furnishPlan(room, plan, { seed });
  const swings = freeRects(plan);
  const evalRes = evaluate(swings.length ? { ...room, swings } : room, furn.items);
  const byId = Object.fromEntries(furn.items.map((it) => [it.id, it]));
  const failedItems = evalRes.items.filter((c) => c.status !== 'ok');
  const passed = evalRes.items.filter((c) => c.status === 'ok').length;
  const total = evalRes.items.length;
  const passRate = total > 0 ? passed / total : 1;

  // Count hard circulation / geometry defects from plan findings & metrics
  const walkthroughs = plan.walkthroughs ?? (plan.findings || []).filter((f) => /walk through/i.test(f.msg)).length;
  const unreachable = (plan.findings || []).filter((f) => /cannot be reached/i.test(f.msg)).length;
  const narrow = plan.narrow || 0;
  const clashes = plan.clashes || 0;
  const doorConflicts = (plan.findings || []).filter((f) => f.rule === 'door-swing').length;
  const missingLight = plan.dark || 0, newWindows = plan.newWindows || 0, movedWindows = plan.replacedWindows?.length || 0;
  const count = (list, type) => list.filter((r) => r.type === type).length;
  const missingRooms = asked ? [...new Set(asked.rooms.map((r) => r.type))].map((type) => ({ type, asked: count(asked.rooms, type), there: count(plan.rooms, type) })).filter((m) => m.there < m.asked) : [];
  const service = new Set(['bath', 'wc', 'storage']); // a big living space is a gift, a big WC is a mistake
  const large = asked ? plan.rooms.filter((r) => service.has(r.type)).map((r) => ({ r, want: asked.rooms.find((q) => q.id === r.id)?.area })).filter(({ r, want }) => want && r.counted > 2 * want + 2) : [];
  const small = asked ? plan.rooms.map((r) => ({ r, want: asked.rooms.find((q) => q.id === r.id)?.area })).filter(({ r, want }) => want && r.counted < SMALL * want) : [];

  // Check core fixtures: every bedroom needs a placed bed, every bath needs toilet + basin
  const missingCore = [];
  for (const r of plan.rooms) {
    if (r.type === 'bedroom' || r.type === 'child') {
      const hasBed = furn.items.some((it) => it.placed && it.spec?.room === r.id && (it.type === 'bed_double' || it.type === 'bed_single'));
      if (!hasBed) missingCore.push(`No bed placed in ${r.id}`);
    }
    if (r.type === 'bath') {
      const hasWc = furn.items.some((it) => it.placed && it.spec?.room === r.id && it.type === 'toilet');
      const hasBasin = furn.items.some((it) => it.placed && it.spec?.room === r.id && it.type === 'basin');
      if (!hasWc || !hasBasin) missingCore.push(`Missing core sanitary fixture in ${r.id}`);
    }
  }

  // Optional sketched polygon boundary check
  const bCheck = boundary ? checkBoundaryConstraints(room, boundary, plan, furn.items) : { ok: true, warnings: [], outsideItemIds: new Set(), clippedRooms: [] };

  const blockers = [];
  if (walkthroughs > 0) blockers.push(`${walkthroughs} walk-through room(s) (private room or bath used as passage)`);
  if (unreachable > 0) blockers.push(`${unreachable} room(s) unreachable from stair hall`);
  if (narrow > 0) blockers.push(`${narrow} room(s) below minimum clear width or area`);
  if (clashes > 0) blockers.push(`${clashes} partition wall(s) ending inside a window`);
  if (missingCore.length > 0) blockers.push(...missingCore);
  if (bCheck.outsideItemIds.size > 0) blockers.push(`${bCheck.outsideItemIds.size} furniture piece(s) outside sketched boundary`);
  if (plan.outsideBoundary > 0) blockers.push(`${plan.outsideBoundary} room(s) reach outside the sketched outline`);
  if (total > 0 && passRate < 0.85) blockers.push(`Furniture fit pass rate too low (${passed}/${total} = ${Math.round(passRate * 100)}%)`);

  const warnings = [
    ...failedItems.map((c) => {
      const it = byId[c.id];
      return `${it?.type || c.id} in ${it?.spec?.room || '?'}: ${c.issues.map((x) => x.msg).join('; ')}`;
    }),
    ...bCheck.warnings,
  ];
  if (doorConflicts > 0) warnings.push(`${doorConflicts} door swing conflict(s)`);
  if (missingLight > 0) warnings.push(`${missingLight} habitable room(s) lacking direct daylight`);

  // what works, but is not what was asked for or costs something: named, and no grade A
  const many = (n, one, more) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
  const of = (rule) => (plan.findings || []).filter((f) => f.rule === rule).map((f) => f.msg.replace(/\.$/, ''));
  const compromises = [
    ...missingRooms.map((m) => `${typeOf(m.type).label} missing (${m.there} of ${m.asked})`),
    ...of('no-daylight'),
    newWindows ? many(newWindows, 'room needs a new window', 'rooms need a new window') : null,
    movedWindows ? many(movedWindows, 'gable window has to move', 'gable windows have to move') : null,
    plan.hallShare > HALL_SHARE ? `the hall takes ${Math.round(plan.hallShare * 100)} % of the floor` : null,
    ...(asked ? of('link') : []), // a sketch has usual links, not asked ones
    ...small.map(({ r, want }) => `${typeOf(r.type).label} (${r.id}) ${r.counted.toFixed(1)} m² instead of ${want.toFixed(0)} m²`),
    ...large.map(({ r, want }) => `${typeOf(r.type).label} (${r.id}) ${r.counted.toFixed(0)} m², only ${want.toFixed(0)} m² asked`),
    ...of('detour'),
    ...of('lbo-height'),
    ...of('door-height'),
    ...of('wall-dormer'),
    doorConflicts ? many(doorConflicts, 'pair of doors swings into the same corner', 'pairs of doors swing into the same corner') : null,
    total > 0 && passRate < 0.99 ? `${passed} of ${total} pieces of furniture fit` : null,
    ...furn.items.filter((it) => it.placed && it.type.startsWith('bed_') && it.spec?.room && bedToDoors(roomDoors(plan, it.spec.room), itemRects(defOf(it), it).body, it.rot) >= 2).map((it) => `the bed in ${it.spec.room} stands by the door`),
    ...Object.entries(plan.pieces || {}).filter(([id]) => plan.rooms.some((r) => r.id === id)).flatMap(([id, x]) => [...(x.remove || []).map((t) => `no ${t.replace('_', ' ')} in ${id}`), ...Object.entries(x.replace || {}).map(([f, t]) => `${t.replace('_', ' ')} instead of ${f.replace('_', ' ')} in ${id}`)]),
  ].filter(Boolean);

  // Furniture-aware composite score (0..1): 60% architectural layout score + 40% furniture fit pass rate, minus hard defect penalties
  const base = Number.isFinite(plan.score) ? plan.score : 0;
  const penalty = 0.15 * walkthroughs + 0.25 * unreachable + 0.1 * narrow + 0.1 * clashes + 0.12 * missingCore.length + 0.08 * bCheck.outsideItemIds.size;
  const compositeScore = +Math.max(0, Math.min(1, base * 0.6 + passRate * 0.4 - penalty)).toFixed(4);

  const ok = blockers.length === 0;
  const grade = ok && missingRooms.length ? 'C' : ok && !compromises.length ? 'A' : ok ? 'B' : compositeScore >= 0.55 ? 'C' : 'FAIL';

  return {
    ok,
    grade,
    compositeScore,
    blockers,
    warnings,
    compromises,
    items: furn.items,
    evalRes,
    seed,
    metrics: {
      layoutScore: +base.toFixed(4),
      furniturePassed: passed,
      furniturePlaced: furn.placed,
      furnitureTotal: total,
      furniturePassRate: +passRate.toFixed(4),
      walkthroughs,
      unreachable,
      narrow,
      clashes,
      doorConflicts,
      missingLight,
      newWindows,
      movedWindows,
      missingRooms: missingRooms.reduce((s, m) => s + m.asked - m.there, 0),
      hallShare: +(plan.hallShare || 0).toFixed(3),
      missingCore: missingCore.length,
      boundaryBreaches: bCheck.outsideItemIds.size,
      usableIndex: +(evalRes.metrics?.index ?? 0).toFixed(4),
    },
  };
}

/** Re-rank candidate plans using the Watcher (furniture fit + hard architectural gates), returning best-first with attached `watch` results. */
export function rankPlansWithWatcher(room, plans, { boundary = null, seed = 1, repairAttempts = 1, asked = null } = {}) {
  const byWatch = (a, b) =>
    Number(b.watch.ok) - Number(a.watch.ok)
    || a.watch.metrics.walkthroughs - b.watch.metrics.walkthroughs
    || b.watch.compositeScore - a.watch.compositeScore
    || b.watch.metrics.furniturePassRate - a.watch.metrics.furniturePassRate
    || b.plan.score - a.plan.score;

  // First pass: single furnish + watch per candidate
  const scored = (plans || []).map((plan) => ({ plan, watch: watchPlan(room, plan, { boundary, seed, asked }) }));
  scored.sort(byWatch);

  // Second pass: only run extra furniture-repair seeds on the top 2 candidates if not already 100% passing (keeps interactive latency low)
  if (repairAttempts > 0) {
    for (let idx = 0; idx < Math.min(2, scored.length); idx++) {
      let best = scored[idx].watch;
      if (best.ok && best.metrics.furniturePassRate >= 0.999) continue;
      for (let k = 1; k <= repairAttempts; k++) {
        const cand = watchPlan(room, scored[idx].plan, { boundary, seed: seed + k * 7, asked });
        if (cand.compositeScore > best.compositeScore || (cand.compositeScore === best.compositeScore && cand.metrics.furniturePassed > best.metrics.furniturePassed)) {
          best = cand;
          best.seed = seed + k * 7;
        }
        if (best.ok && best.metrics.furniturePassRate >= 0.999) break;
      }
      scored[idx].watch = best;
    }
    scored.sort(byWatch);
  }
  return scored;
}
