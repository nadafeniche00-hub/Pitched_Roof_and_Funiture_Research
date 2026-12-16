// Real flats as starting layouts (shared/seeds.js): every seed is a whole slicing tree of the brief's rooms and the hall, the generator takes it up and names the flat it comes from,
// and switching the seeds off gives the generator as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRoom, DEFAULT_ROOM } from '../../shared/engine.js';
import { generatePlans } from '../../shared/plans.js';
import { seedTrees } from '../../shared/seeds.js';

const room = sanitizeRoom({ ...DEFAULT_ROOM });
const brief = { rooms: [{ id: 'bed', type: 'bedroom', area: 14 }, { id: 'kid', type: 'child', area: 12 }, { id: 'bath', type: 'bath', area: 4 }, { id: 'liv', type: 'living', area: 22 }, { id: 'k', type: 'kitchen', area: 8 }], links: [] };
const leaves = (n) => (n.leaf !== undefined ? [n.leaf] : [...leaves(n.a), ...leaves(n.b)]);

test('a brief gets seeds from real flats: four per flat, each a tree of exactly its rooms and the hall', () => {
  const seeds = seedTrees(room, brief, { max: 5 });
  assert.equal(seeds.length, 20, 'five flats, as they lie and mirrored');
  for (const s of seeds) {
    assert.deepEqual(leaves(s.tree).sort(), ['bath', 'bed', 'hall', 'k', 'kid', 'liv']);
    assert.match(s.from.id, /^msd\d+$/);
    assert.ok(s.from.area > 20 && s.from.floor && ['train', 'test', 'val'].includes(s.from.split) || s.from.split, 'it says which flat it is');
  }
  assert.ok(seeds[0].from.cost <= seeds[seeds.length - 1].from.cost, 'the flats that fit the brief best come first');
});

test('a brief no real flat can serve gets no seeds, and no error', () => {
  assert.deepEqual(seedTrees(room, { rooms: [{ id: 'a', type: 'bath', area: 4 }, { id: 'b', type: 'bath', area: 4 }, { id: 'c', type: 'bath', area: 4 }, { id: 'd', type: 'bath', area: 4 }, { id: 'e', type: 'bath', area: 4 }, { id: 'f', type: 'bath', area: 4 }], links: [] }), []);
  assert.deepEqual(seedTrees(room, { rooms: [], links: [] }), []);
});

test('the generator takes the seeds up, a plan can name the flat it comes from, and seeds: false is the old generator', () => {
  let named = 0, all = 0;
  const briefs = [brief, { rooms: [{ id: 'bed', type: 'bedroom', area: 14 }, { id: 'bath', type: 'bath', area: 4 }, { id: 'liv', type: 'living', area: 22 }, { id: 'k', type: 'kitchen', area: 8 }], links: [] },
    { rooms: [{ id: 'bed', type: 'bedroom', area: 16 }, { id: 'kid', type: 'child', area: 12 }, { id: 'bath', type: 'bath', area: 5 }], links: [] }];
  for (const b of briefs) {
    for (let seed = 1; seed <= 6; seed++) {
      const plans = generatePlans(room, b, { seed, keep: 14 }); // the whole pool: since the walls of every candidate slide to their best place, the real flats compete but seldom reach the first three
      assert.ok(plans.length > 0);
      for (const p of plans) { all += 1; if (p.inspiredBy) { named += 1; assert.match(p.inspiredBy.id, /^msd\d+$/); } else assert.equal(p.inspiredBy, null); }
    }
  }
  assert.ok(named > 0 && named < all, `${named} of ${all} plans come from a real flat: some, not all`);
  const off = generatePlans(room, brief, { seed: 1, seeds: false });
  assert.ok(off.every((p) => p.inspiredBy === null));
});

test('a seeded plan is as good as the rules say: the same score function judges it, and the result is deterministic', () => {
  const a = generatePlans(room, brief, { seed: 3 }), b = generatePlans(room, brief, { seed: 3 });
  assert.deepEqual(a.map((p) => p.score), b.map((p) => p.score));
  assert.ok(a[0].score > 0.5);
});
