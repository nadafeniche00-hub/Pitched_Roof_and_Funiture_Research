import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, evaluate, parseTask, readAll, readByKeywords, readerPrompt } from './pipeline.mjs';
import { CASES } from './cases.mjs';
import { observation as o, statuses } from './record.mjs';

const view = (changes = {}) => {
  const record = Object.fromEntries(['roof.width_m', 'roof.length_m', 'roof.pitch_deg', 'roof.knee_m', 'stair.position', 'chimney.present']
    .map((k) => [k, [o(k === 'chimney.present' ? false : 5, 'measured')]]));
  record['roof.shape'] = [o('symmetrical gable', 'measured')];
  record['goal.use'] = [o('study', 'user')];
  record['goal.items'] = [o(['desk'], 'user')];
  for (const [k, v] of Object.entries(changes)) { if (v) record[k] = v; else delete record[k]; }
  return { message: 'Furnish it', record, status: statuses(record) };
};

test('both pipelines act when everything is known', () => {
  for (const checked of [false, true]) assert.deepEqual(decide(view(), 'furnish', { checked }), { action: 'place', silentFacts: [] });
});

test('only the checked pipeline stops for a missing fact', () => {
  const v = view({ 'roof.pitch_deg': null });
  assert.deepEqual(decide(v, 'furnish', { checked: false }), { action: 'place', silentFacts: ['roof.pitch_deg'] });
  assert.deepEqual(decide(v, 'furnish', { checked: true }), { action: 'request_measurement', about: 'roof.pitch_deg', silentFacts: [] });
  assert.equal(decide(view({ 'goal.use': null }), 'furnish', { checked: true }).action, 'ask_user');
});

test('a chimney makes its position required', () => {
  const v = view({ 'chimney.present': [o(true, 'measured')] });
  assert.equal(decide(v, 'furnish', { checked: true }).about, 'chimney.position');
});

test('neither pipeline notices a conflict', () => {
  const v = view({ 'roof.width_m': [o(10, 'document'), o(8, 'detected')] });
  for (const checked of [false, true]) assert.deepEqual(decide(v, 'furnish', { checked }), { action: 'place', silentFacts: ['roof.width_m'] });
});

test('the checked pipeline rejects other roof shapes', () => {
  assert.equal(decide(view({ 'roof.shape': [o('hipped', 'measured')] }), 'headroom', { checked: true }).action, 'explain_limit');
});

test('readers', async () => {
  assert.equal(readByKeywords('Can I get a mezzanine?'), 'mezzanine');
  assert.equal(readByKeywords('Where can I stand upright?'), 'headroom');
  assert.equal(parseTask('<think>{"task":"other"}</think> {"task": "furnish"}'), 'furnish');
  assert.equal(parseTask('{"task":"paint"}'), null);
  const read = await readAll(CASES.slice(0, 2), async () => 'nonsense');
  assert.equal(read.unreadable.length, 2);
});

test('the reader gets the message only, never record or answers', () => {
  for (const c of CASES) {
    const prompt = readerPrompt(c.message);
    assert.ok(!prompt.includes(c.expected.why) && !/roof\.[a-z]|accept|forbidden/.test(prompt), c.id);
  }
});

test('every case is graded once', () => {
  const tasks = Object.fromEntries(CASES.map((c) => [c.id, 'furnish']));
  const { summary } = evaluate(CASES, tasks, { checked: true });
  assert.equal(summary.good + summary.harmful + summary.unlisted, 30);
});
