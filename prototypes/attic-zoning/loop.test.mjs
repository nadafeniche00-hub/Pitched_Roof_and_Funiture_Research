import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { explain, modelClient, parseLayout, prompt, solve, summarise } from './loop.mjs';
import { checkLayout } from './layout.mjs';

const attic = {
  id: 'a1', width: 10, length: 8, pitch: 45, knee: 0.5, brief: 'study',
  landing: { x0: 4.5, y0: 0, x1: 5.4, y1: 0.9 },
  obstacles: [{ type: 'stair', x0: 4.5, y0: 0.9, x1: 5.4, y1: 3.3 }],
};
const good = { items: [
  { type: 'desk', x: 1.4, y: 5, rot: 90 },
  { type: 'low_shelf', x: 0.5, y: 2, rot: 90 },
  { type: 'sofa', x: 7.4, y: 4, rot: 270 },
] };
const bad = { items: [{ ...good.items[0], x: 0.2 }, ...good.items.slice(1)] };
const scripted = (replies, seen = []) => async (messages) => { seen.push(structuredClone(messages)); return replies.shift(); };

test('the prompt carries the room, the brief and the limits', () => {
  const text = prompt(attic);
  for (const part of ['0 to 10', 'desk, low_shelf, sofa', 'x 4.5 to 5.4', 'x 0.8 to 9.2']) assert.ok(text.includes(part), part);
});

test('the layout is found inside reasoning text and code fences', () => {
  assert.deepEqual(parseLayout('<think>{"items":[1]}</think>\n```json\n{"items":[]}\n```'), { items: [] });
  assert.equal(parseLayout('no layout here'), null);
});

test('errors are explained with measured numbers', () => {
  const text = explain(attic, bad, checkLayout(attic, bad).errors);
  assert.match(text, /Item 0 \(desk\): roof over footprint .* drops to 0\.7 m, needs 1\.3 m/);
});

test('a rejected layout is repaired using the checker feedback', async () => {
  const seen = [];
  const result = await solve(attic, scripted([JSON.stringify(bad), JSON.stringify(good)], seen));
  assert.equal(result.valid, true);
  assert.equal(result.rounds.length, 2);
  assert.match(seen[1].at(-1).content, /needs 1\.3 m/);
});

test('the loop stops at the repair limit, also for broken replies', async () => {
  const result = await solve(attic, scripted(['nonsense', '{"items":[null]}', '{"items":[]}']), 2);
  assert.equal(result.valid, false);
  assert.equal(result.rounds.length, 3);
  assert.deepEqual(summarise([result, { id: 'x', failure: 'timeout' }]).answered, 1);
});

test('the client speaks the OpenAI-compatible format', async () => {
  let request;
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      request = { path: req.url, auth: req.headers.authorization, body: JSON.parse(body) };
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(good) } }] }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const ask = modelClient({ url: `http://127.0.0.1:${server.address().port}/api/`, key: 'test', model: 'fake', temperature: 0.5 });
    assert.equal((await solve(attic, ask)).valid, true);
    assert.equal(request.path, '/api/chat/completions');
    assert.equal(request.auth, 'Bearer test');
    assert.equal(request.body.temperature, 0.5);
  } finally { server.close(); }
});
