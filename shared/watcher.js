// pitchWise Architectural Watcher: hard-gate verifier for layouts, circulation, furniture fit under the pitched roof, and sketched boundaries.
// Pure functions of plain data (browser, Node, tests). Used by the live app, the agent, and the v2 training-data generator.
import { evaluate, sanitizeRoom } from './engine.js';
import { furnishPlan } from './furnish.js';
import { swingRects } from './doors.js';
import { checkBoundaryConstraints } from './boundary.js';

export const NO_PASS_THROUGH = new Set(['bedroom', 'child', 'bath', 'wc', 'storage']);

/** Inspect a generated or sketched plan + its furnished items and return hard blockers, warnings, and a furniture-aware composite score. */
export function watchPlan(roomIn, plan, { items = null, boundary = null, seed = 1 } = {}) {
  const room = sanitizeRoom(roomIn);
  if (!plan || !Array.isArray(plan.rooms) || !plan.rooms.length) {
    return { ok: false, grade: 'FAIL', compositeScore: 0, blockers: ['No valid plan rooms.'], warnings: [], metrics: {} };
  }

  const furn = items ? { items, placed: items.filter((i) => i.placed).length, total: items.length } : furnishPlan(room, plan, { seed });
  const swings = swingRects(plan);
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
  const missingLight = (plan.findings || []).filter((f) => /no gable wall or dormer/i.test(f.msg)).length;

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

  // Furniture-aware composite score (0..1): 60% architectural layout score + 40% furniture fit pass rate, minus hard defect penalties
  const base = Number.isFinite(plan.score) ? plan.score : 0;
  const penalty = 0.15 * walkthroughs + 0.25 * unreachable + 0.1 * narrow + 0.1 * clashes + 0.12 * missingCore.length + 0.08 * bCheck.outsideItemIds.size;
  const compositeScore = +Math.max(0, Math.min(1, base * 0.6 + passRate * 0.4 - penalty)).toFixed(4);

  const ok = blockers.length === 0;
  const grade = ok && passRate >= 0.99 && missingLight === 0 ? 'A' : ok ? 'B' : compositeScore >= 0.55 ? 'C' : 'FAIL';

  return {
    ok,
    grade,
    compositeScore,
    blockers,
    warnings,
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
      missingCore: missingCore.length,
      boundaryBreaches: bCheck.outsideItemIds.size,
      usableIndex: +(evalRes.metrics?.index ?? 0).toFixed(4),
    },
  };
}

/** Re-rank candidate plans using the Watcher (furniture fit + hard architectural gates), returning best-first with attached `watch` results. */
export function rankPlansWithWatcher(room, plans, { boundary = null, seed = 1, repairAttempts = 1 } = {}) {
  const byWatch = (a, b) =>
    Number(b.watch.ok) - Number(a.watch.ok)
    || a.watch.metrics.walkthroughs - b.watch.metrics.walkthroughs
    || b.watch.compositeScore - a.watch.compositeScore
    || b.watch.metrics.furniturePassRate - a.watch.metrics.furniturePassRate
    || b.plan.score - a.plan.score;

  // First pass: single furnish + watch per candidate
  const scored = (plans || []).map((plan) => ({ plan, watch: watchPlan(room, plan, { boundary, seed }) }));
  scored.sort(byWatch);

  // Second pass: only run extra furniture-repair seeds on the top 2 candidates if not already 100% passing (keeps interactive latency low)
  if (repairAttempts > 0) {
    for (let idx = 0; idx < Math.min(2, scored.length); idx++) {
      let best = scored[idx].watch;
      if (best.ok && best.metrics.furniturePassRate >= 0.999) continue;
      for (let k = 1; k <= repairAttempts; k++) {
        const cand = watchPlan(room, scored[idx].plan, { boundary, seed: seed + k * 7 });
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
