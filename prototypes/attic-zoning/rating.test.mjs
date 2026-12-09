import test from 'node:test';
import assert from 'node:assert/strict';
import { makePairs, score, sheetHtml, signTest } from './rating.mjs';

const attic = {
  id: 'secret-attic', width: 10, length: 8, pitch: 45, knee: 0.5, ridge: 5.5, brief: 'study',
  landing: { x0: 4.5, y0: 0, x1: 5.4, y1: 0.9 }, obstacles: [{ type: 'stair', x0: 4.5, y0: 0.9, x1: 5.4, y1: 3.3 }],
};
const run = (model, x) => ({
  model,
  results: Array.from({ length: 10 }, (_, i) => ({
    id: `secret-${i}`, valid: true, attic, plan: { concept: `concept of ${model}` },
    layout: { items: [{ type: 'desk', x: x + i / 10, y: 5, rot: 90 }] },
  })),
});

test('sides are balanced and reproducible', () => {
  const a = makePairs(run('qwen-x', 1), run('random', 2), 10, 4);
  assert.deepEqual(a, makePairs(run('qwen-x', 1), run('random', 2), 10, 4));
  assert.equal(a.key.filter((k) => k.model === 'A').length, 5);
  assert.ok(a.key.every((k) => k.model !== k.random));
});

test('identical layouts are left out', () => {
  assert.equal(makePairs(run('qwen-x', 1), run('random', 1), 10, 4).pairs.length, 0);
});

test('the sheet does not reveal who made a layout', () => {
  const html = sheetHtml(makePairs(run('qwen-x', 1), run('random', 2), 10, 4).pairs, 'id');
  for (const leak of ['qwen', 'random', 'concept', 'secret', '"model"']) assert.ok(!html.toLowerCase().includes(leak), leak);
});

test('the sheet script has no syntax error', () => {
  const html = sheetHtml(makePairs(run('qwen-x', 1), run('random', 2), 3, 4).pairs, 'id');
  assert.doesNotThrow(() => new Function(html.split('<script>')[1].split('</script>')[0]));
});

test('scores follow the key, and each pair counts once', () => {
  const key = [{ pair: 1, model: 'A', random: 'B' }, { pair: 2, model: 'B', random: 'A' }];
  const answers = (one, two) => ({ sheetId: 's', answers: { 1: { useful: one }, 2: { useful: two } } });
  const result = score(key, 's', [answers('A', 'A'), answers('A', 'same'), answers('B', 'A'), { sheetId: 'old', answers: {} }]);
  assert.deepEqual(result.questions.useful.votes, { model: 2, random: 3, same: 1, unsure: 0 });
  assert.deepEqual(result.questions.useful.pairs, { model: 1, random: 1, tied: 0 });
  assert.equal(result.ignoredFromOtherSheets, 1);
});

test('sign test', () => {
  assert.equal(signTest(5, 5), 1);
  assert.ok(Math.abs(signTest(10, 0) - 2 / 1024) < 1e-12);
  assert.equal(signTest(0, 0), 1);
});
