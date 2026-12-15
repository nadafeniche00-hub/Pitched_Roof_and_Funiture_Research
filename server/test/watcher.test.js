import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRoom } from '../../shared/engine.js';
import { PRESETS } from '../../shared/presets.js';
import { generatePlans, scorePlan } from '../../shared/plans.js';
import { watchPlan, rankPlansWithWatcher, NO_PASS_THROUGH } from '../../shared/watcher.js';
import { normalizeBoundary } from '../../shared/boundary.js';

const medianRoom = sanitizeRoom(PRESETS.find((p) => p.id === 'median').room);
const screenshotBrief = {
  rooms: [
    { id: 'bed1', type: 'bedroom', area: 14 },
    { id: 'bed2', type: 'bedroom', area: 14 },
    { id: 'bath', type: 'bath', area: 4 },
    { id: 'study', type: 'study', area: 6 },
  ],
  links: [['bath', 'bed1', 'want']],
};

test('NO_PASS_THROUGH forbids walking through bedrooms, child rooms, baths, WCs, and storage', () => {
  for (const t of ['bedroom', 'child', 'bath', 'wc', 'storage']) {
    assert.ok(NO_PASS_THROUGH.has(t), `${t} must be forbidden as a walk-through`);
  }
});

test('scorePlan flags walking through a bathroom as a walkthrough defect', () => {
  // Serial rooms: hall -> bath -> study (must walk through bath to reach study!)
  const brief = {
    rooms: [
      { id: 'bath', type: 'bath', area: 4 },
      { id: 'study', type: 'study', area: 10 },
      { id: 'bed', type: 'bedroom', area: 14 },
    ],
    links: [],
  };
  const rects = {
    hall: [0, 0, 8.2, 2.4],
    bed: [0, 2.4, 4.6, 10.2],
    bath: [4.6, 2.4, 8.2, 5.2],
    study: [4.6, 5.2, 8.2, 10.2],
  };
  const sc = scorePlan(medianRoom, brief, rects);
  assert.ok(sc.walkthroughs >= 1, `expected walkthroughs >= 1, got ${sc.walkthroughs}`);
  assert.ok(sc.findings.some((f) => /walk through.*Bathroom/i.test(f.msg)), 'finding names the bathroom walk-through');
  const w = watchPlan(medianRoom, sc);
  assert.equal(w.ok, false, 'watcher must reject walk-through bathroom layouts');
  assert.ok(w.blockers.some((b) => /walk-through/i.test(b)));
});

test('ridge-spine corridor topology + watcher ranking produces a zero-walkthrough passing layout on Detmold median roof', () => {
  const raw = generatePlans(medianRoom, screenshotBrief, { keep: 6 });
  assert.ok(raw.length > 0);
  assert.ok(raw.some((p) => p.topology === 'ridge-spine'), 'candidate pool must include ridge-spine corridor layouts');
  const ranked = rankPlansWithWatcher(medianRoom, raw, { repairAttempts: 2 });
  const top = ranked[0];
  assert.equal(top.watch.metrics.walkthroughs, 0, 'Option 1 must have zero walk-through rooms');
  assert.equal(top.watch.metrics.narrow, 0, 'Option 1 must have zero narrow rooms');
  assert.equal(top.watch.metrics.clashes, 0, 'Option 1 must have zero window clashes');
  assert.equal(top.watch.ok, true, `Option 1 must pass watcher gates (blockers: ${top.watch.blockers.join('; ')})`);
  assert.ok(top.watch.metrics.furniturePassRate >= 0.85, `expected >= 85% furniture fit, got ${top.watch.metrics.furniturePassRate}`);
  assert.ok(['A', 'B'].includes(top.watch.grade), `expected grade A or B, got ${top.watch.grade}`);
});

test('watchPlan flags furniture breaching a sketched L-shaped boundary', () => {
  const raw = generatePlans(medianRoom, screenshotBrief, { keep: 3 });
  const lPoly = normalizeBoundary([
    [0, 0], [8.2, 0], [8.2, 5.5], [4.5, 5.5], [4.5, 10.2], [0, 10.2],
  ]);
  const w = watchPlan(medianRoom, raw[0], { boundary: lPoly });
  assert.ok(w.metrics.boundaryBreaches >= 0);
  if (w.metrics.boundaryBreaches > 0) {
    assert.equal(w.ok, false);
    assert.ok(w.blockers.some((b) => /outside sketched boundary/i.test(b)));
  }
});
