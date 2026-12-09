import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlan, honoured, place, randomPlan, solveIntent } from './intent.mjs';
import { checkLayout } from './layout.mjs';
import { random } from './generate.mjs';

const attic = {
  id: 'a1', width: 10, length: 8, pitch: 45, knee: 0.5, ridge: 5.5, brief: 'study',
  landing: { x0: 4.5, y0: 0, x1: 5.4, y1: 0.9 },
  obstacles: [{ type: 'stair', x0: 4.5, y0: 0.9, x1: 5.4, y1: 3.3 }],
};
const plan = { concept: 'zones', items: [
  { type: 'desk', against: 'left_slope', along: 'end', near: null },
  { type: 'low_shelf', against: 'left_slope', along: 'middle', near: 'desk' },
  { type: 'sofa', against: 'right_slope', along: 'middle', near: null },
] };

test('a reasonable plan becomes a valid layout that keeps its wishes', () => {
  const layout = place(attic, plan);
  assert.deepEqual(checkLayout(attic, layout).errors, []);
  assert.deepEqual(honoured(attic, plan, layout), { kept: 7, asked: 7 });
});

test('bad plans are rejected before placing', () => {
  assert.ok(checkPlan(attic, null).length);
  assert.ok(checkPlan(attic, { items: plan.items.slice(1) }).length);
  assert.ok(checkPlan(attic, { items: [{ ...plan.items[0], against: 'ceiling' }, ...plan.items.slice(1)] }).length);
});

test('an impossible room is reported, not faked', () => {
  assert.equal(place({ ...attic, pitch: 30, knee: 0, width: 5 }, plan), null);
});

test('random plans have a valid form and every layout found passes the checker', () => {
  const rng = random(3);
  for (let i = 0; i < 5; i++) {
    const p = randomPlan(attic, rng);
    assert.deepEqual(checkPlan(attic, p), []);
    const layout = place(attic, p);
    if (layout) assert.equal(checkLayout(attic, layout).valid, true);
  }
});

test('a broken reply is sent back once, then the plan is placed', async () => {
  const replies = ['not json', `\`\`\`json\n${JSON.stringify(plan)}\n\`\`\``];
  const result = await solveIntent(attic, async () => replies.shift());
  assert.equal(result.valid, true);
  assert.equal(result.rounds.length, 2);
  assert.equal(result.plan.concept, 'zones');
});
