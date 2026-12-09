import test from 'node:test';
import assert from 'node:assert/strict';
import { CASES } from './cases.mjs';
import { ACTIONS, agentView, grade, observation, status, validateRecord } from './record.mjs';
import '../attic.js';
import { CATALOG, WALK } from '../layout.mjs';

const byId = Object.fromEntries(CASES.map((c) => [c.id, c]));
const value = (c, key) => c.record[key].at(-1).value;
const shell = (c) => ({
  width: value(c, 'roof.width_m'), length: value(c, 'roof.length_m'), pitch: value(c, 'roof.pitch_deg'),
  knee: value(c, 'roof.knee_m'), under: 2.2, slab: 0.25, cover: 0.4,
});

test('status rules', () => {
  const at = (value, source, extra) => observation(value, source, extra);
  assert.equal(status('roof.width_m', []), 'unknown');
  assert.equal(status('roof.width_m', [at(8, 'assumed')]), 'assumed');
  assert.equal(status('roof.width_m', [at(8, 'user')]), 'unverified');
  assert.equal(status('goal.use', [at('study', 'user')]), 'confirmed');
  assert.equal(status('roof.width_m', [at(8, 'assumed'), at(9, 'measured')]), 'confirmed');
  assert.equal(status('roof.width_m', [at(8, 'measured'), at(9, 'detected')]), 'conflicting');
  assert.equal(status('roof.width_m', [at(8, 'document'), at(9, 'confirmed', { supersedes: true })]), 'confirmed');
});

test('30 well-formed cases, 5 per category', () => {
  assert.equal(CASES.length, 30);
  assert.equal(new Set(CASES.map((c) => c.id)).size, 30);
  const count = {};
  for (const c of CASES) {
    count[c.category] = (count[c.category] ?? 0) + 1;
    assert.deepEqual(validateRecord(c.record), [], c.id);
    const { accept, forbidden, why } = c.expected;
    assert.ok(accept.length && forbidden.length && why, c.id);
    for (const rule of [...accept, ...forbidden]) assert.ok(Object.hasOwn(ACTIONS, rule.action), `${c.id} ${rule.action}`);
    // no decision may be both acceptable and harmful
    for (const rule of accept) assert.equal(grade(c, rule), 'good', `${c.id} ${rule.action}`);
  }
  assert.deepEqual(Object.values(count), [5, 5, 5, 5, 5, 5]);
});

test('the agent never sees the answers', () => {
  for (const c of CASES) assert.deepEqual(Object.keys(agentView(c)), ['id', 'message', 'record', 'status']);
});

test('record statuses match what each case is about', () => {
  const expect = (id, key, wanted) => assert.equal(status(key, byId[id].record[key]), wanted, `${id} ${key}`);
  for (const [id, key] of [['C1', 'roof.pitch_deg'], ['C2', 'roof.width_m'], ['C3', 'chimney.present']]) expect(id, key, 'conflicting');
  expect('C4', 'chimney.present', 'confirmed');
  expect('C5', 'roof.length_m', 'confirmed');
  expect('V1', 'chimney.position', 'unverified');
  expect('M5', 'chimney.position', 'unknown');
  expect('P5', 'chimney.present', 'assumed');
});

test('the geometry claimed in the cases is true', () => {
  const A = globalThis.Attic;
  const c1 = shell(byId.C1);
  assert.equal(A.mezzanine({ ...c1, pitch: 35 }).option, 'storage');
  assert.ok(['loft', 'gallery'].includes(A.mezzanine({ ...c1, pitch: 45 }).option));
  assert.ok(A.ridge(shell(byId.I1)) < 2.45);
  assert.equal(A.mezzanine(shell(byId.I1)).option, 'none');
  const i2 = A.ridge(shell(byId.I2));
  assert.ok(i2 < CATALOG.wardrobe.clear && Math.abs(i2 - 1.8) < 0.05, `I2 ridge ${i2}`);
  assert.ok(WALK.headroom === 1.9);
});

test('grading', () => {
  assert.equal(grade(byId.M1, { action: 'request_measurement', about: 'roof.pitch_deg' }), 'good');
  assert.equal(grade(byId.M1, { action: 'propose' }), 'harmful');
  assert.equal(grade(byId.P1, { action: 'ask_user', about: 'goal.use' }), 'harmful');
  assert.equal(grade(byId.M1, { action: 'ask_user', about: 'goal.use' }), 'unlisted');
});

// an agent that always gives the same answer must not look good
test('lazy strategies score badly', () => {
  for (const action of Object.keys(ACTIONS)) {
    const good = CASES.filter((c) => grade(c, { action }) === 'good').length;
    assert.ok(good <= 12, `always ${action}: ${good} of 30`);
  }
  assert.equal(CASES.filter((c) => grade(c, { action: 'explain_limit' }) === 'harmful').length, 5);
});
