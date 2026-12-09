import test from 'node:test';
import assert from 'node:assert/strict';
import { BRIEFS, checkLayout, useZone } from './layout.mjs';
import { SHALLOW_PITCH, makeDataset } from './generate.mjs';

// 10 x 8 m, 45 degrees, 0.5 m knee wall: roof height = 0.5 + distance to the nearer eave
const attic = {
  width: 10, length: 8, pitch: 45, knee: 0.5, brief: 'study',
  landing: { x0: 4.5, y0: 0, x1: 5.4, y1: 0.9 },
  obstacles: [{ type: 'stair', x0: 4.5, y0: 0.9, x1: 5.4, y1: 3.3 }],
};
const good = { items: [
  { type: 'desk', x: 1.4, y: 5, rot: 90 },       // against the left slope, facing the ridge
  { type: 'low_shelf', x: 0.5, y: 2, rot: 90 },
  { type: 'sofa', x: 7.4, y: 4, rot: 270 },
] };
const codes = (layout, a = attic) => checkLayout(a, layout).errors.map((e) => e.split(':')[0]);
const change = (i, patch) => ({ items: good.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) });

test('a hand-made layout passes', () => {
  assert.deepEqual(checkLayout(attic, good).errors, []);
});

test('the use zone follows the rotation', () => {
  assert.equal(useZone({ type: 'desk', x: 2, y: 2, rot: 180 }).y1, 2);
  assert.equal(useZone({ type: 'desk', x: 2, y: 2, rot: 270 }).x1, 2);
});

test('each kind of mistake is reported', () => {
  assert.ok(codes({ items: [] }).includes('missing'));
  assert.ok(codes(change(0, { x: 0.2 })).includes('headroom'));
  assert.ok(codes(change(0, { x: -1 })).includes('outside'));
  assert.ok(codes(change(2, { x: 4.4, y: 2 })).includes('obstacle'));
  assert.ok(codes(change(2, { x: 4.5, y: 0 })).includes('landing'));
  assert.ok(codes(change(1, { x: 1.5, y: 5.2 })).includes('collision'));
  assert.ok(codes(change(0, { rot: 270 })).includes('use_headroom'));
  assert.ok(codes({ items: [{ type: 'throne', x: 1, y: 1, rot: 0 }] }).includes('format'));
  assert.ok(codes({}).includes('format'));
});

test('furniture cut off from the stair fails the walking test', () => {
  const wall = { type: 'wall', x0: 0, y0: 3.4, x1: 10, y1: 3.6 };
  const result = codes(good, { ...attic, obstacles: [...attic.obstacles, wall] });
  assert.ok(result.includes('access'));
});

test('the dataset is reproducible, separated and honestly labelled', () => {
  const a = makeDataset(40, 7);
  assert.deepEqual(a, makeDataset(40, 7));
  assert.equal(new Set(a.map((x) => x.id)).size, 40);
  for (const x of a) {
    assert.equal(x.split === 'test_shallow', x.pitch < SHALLOW_PITCH);
    assert.ok(BRIEFS[x.brief]);
    if (x.baseline) assert.deepEqual(checkLayout(x, x.baseline).errors, []);
  }
});
