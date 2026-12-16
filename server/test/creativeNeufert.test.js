import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ROOM, sanitizeRoom } from '../../shared/engine.js';
import { PRESETS } from '../../shared/presets.js';
import { neufertSpace } from '../../shared/creativeSolutions.js';
import { runFixed } from '../pitchwise.js';
import { checkCreativeNeufert, creativeTargets, rewardCreative, solveCreative } from '../../shared/creativeNeufert.js';
import { ACCESS, BODY, NEUFERT_TABLE, STORE, postureFor, neufertCreativeText } from '../../shared/neufert.js';
import { MISTAKES, creativePrompt, factQuestion, makeCreativeTask, mulberry, parseProposal, spoil } from '../training/creative_task.mjs';

// Expected numbers are worked out by hand: 45 degrees rise 1.00 m per metre, the inner face of the wall is 0.365 m inside the footprint.
const attic = (o = {}) => sanitizeRoom({ ...DEFAULT_ROOM, width: 8, depth: 10, kneeWall: 1, pitch: 45, maxHeight: 6, dormers: [], stair: null, ...o });
const only = (s) => ({ storage: [s], mezzanine: null });
const failed = (c) => c.checks.filter((x) => !x.pass).map((x) => x.id);
const loft = (o = {}) => ({ use: 'sleep', x0: 3, x1: 5, y0: 4, y1: 8, deckHeight: 2.3, access: { type: 'steep', x0: 3.7, x1: 4.3, y0: 2.8, y1: 4 }, ...o });

test('every Neufert dimension carries a page of the book', () => {
  assert.ok(NEUFERT_TABLE.length > 20);
  for (const row of NEUFERT_TABLE) assert.match(JSON.stringify(row), /p\. ?\d+|"page":\d+/, JSON.stringify(row));
});

test('eaves drawers: volume under the slope and the posture that reaches them', () => {
  const c = checkCreativeNeufert(attic(), only({ use: 'drawers', side: 'left', y0: 1, y1: 3, depth: 0.6, height: 0.9 }));
  assert.equal(c.ok, true, c.neufert.join());
  assert.equal(c.storageM3, 1.08); // 0.6 x 2.0 x 0.9, the roof is 1.365 m at the wall and cuts nothing
  assert.equal(c.storage[0].posture, postureFor(0.9).id);
  const cut = checkCreativeNeufert(attic({ kneeWall: 0.5 }), only({ use: 'drawers', side: 'right', y0: 1, y1: 3, depth: 0.6, height: 0.9 }));
  // roof 0.865 m at the wall: above 0.865 a small triangle 0.035 high is missing, far less than 1 percent
  assert.ok(cut.storageM3 <= 1.08 && cut.storageM3 > 1.07);
});

test('a cabinet that fits under the roof can still be out of reach', () => {
  // 24 degrees, knee wall 0.5: 0.5 + 0.965 x 0.4452 = 0.93 m at the front, 1.13 m at the head of a kneeling person, who needs 1.42 m
  const c = checkCreativeNeufert(attic({ kneeWall: 0.5, pitch: 24, width: 9 }), only({ use: 'shelves', side: 'left', y0: 1, y1: 3, depth: 0.6, height: 0.93 }));
  assert.equal(c.gate, true);
  assert.deepEqual(failed(c), ['reach']);
  assert.equal(c.storageM3, 0, 'storage nobody can use does not count');
  assert.match(c.neufert[0], /p\. 28/);
});

test('clothes hang only where 1.60 m are free over their whole depth', () => {
  const at = (depth) => checkCreativeNeufert(attic(), only({ use: 'wardrobe', side: 'left', y0: 1, y1: 3, depth, height: 1.9 }));
  assert.deepEqual(failed(at(0.6)), ['hang']); // 1.365 m at the wall
  assert.equal(at(0.85).ok, true, at(0.85).neufert.join()); // 1.365 + 0.25 = 1.615 m behind the row
  assert.equal(at(0.85).hangM, 2);
  assert.equal(STORE.hangingHeight.v, 1.6);
});

test('a bed in the eaves needs the height to sit up', () => {
  const bed = { use: 'bed', side: 'left', y0: 1, y1: 3, depth: 0.9, height: 0.45 };
  assert.equal(checkCreativeNeufert(attic(), only(bed)).ok, true); // 1.365 + 0.45 - 0.45 = 1.365 m above the middle
  const low = checkCreativeNeufert(attic({ kneeWall: 0.5, pitch: 24 }), only(bed)); // 0.66 + 0.20 - 0.45 = 0.41 m
  assert.ok(failed(low).includes('bed-sit'));
  assert.equal(low.beds, 0);
});

test('nothing above the sill in front of a dormer', () => {
  const room = attic({ dormers: [{ side: 'left', center: 5 }] });
  const at = (height) => checkCreativeNeufert(room, only({ use: 'shelves', side: 'left', y0: 4, y1: 6, depth: 0.5, height }));
  assert.ok(failed(at(1.2)).includes('dormer'));
  assert.ok(!failed(at(0.9)).includes('dormer'));
});

test('a mezzanine needs height for its use and a way up', () => {
  const room = attic(); // ridge 5.0 m
  const good = checkCreativeNeufert(room, { storage: [], mezzanine: loft() });
  assert.equal(good.ok, true, [...good.errors, ...good.neufert].join());
  assert.equal(good.mezzM2, 8);
  assert.equal(good.mezzanine.guard.height, 0.9);
  const none = checkCreativeNeufert(room, { storage: [], mezzanine: loft({ access: null }) });
  assert.deepEqual(failed(none), ['access']);
  assert.equal(none.mezzM2, 0, 'a deck nobody can reach does not count');
  // a steep flight to 2.3 m is 2.3 / tan 63 = 1.17 m long
  assert.ok(Math.abs(ACCESS.steep.run(2.3) - 2.3 / Math.tan((63 * Math.PI) / 180)) < 0.02);
  const short = checkCreativeNeufert(room, { storage: [], mezzanine: loft({ access: { type: 'steep', x0: 3.7, x1: 4.3, y0: 3.4, y1: 4 } }) });
  assert.deepEqual(failed(short), ['run']);
  // 40 degrees and a low knee wall: the edge of a 3 m wide deck is too low to crawl
  const wide = checkCreativeNeufert(attic({ kneeWall: 0.6, pitch: 40 }), { storage: [], mezzanine: loft({ x0: 2.5, x1: 5.5 }) }); // 0.6 + 2.5 x 0.8391 - 2.3 = 0.40 m
  assert.ok(failed(wide).includes('edge'));
  assert.equal(BODY.crawling.v, 0.75);
});

test('impossible answers score 0, empty ones almost nothing', () => {
  const room = attic({ stair: { x: 3.55, y: 0, w: 0.9, d: 2.2 } }), wish = { storage_m3: 3, hang_m: 0, bed: false, desk: false, loft: { use: 'sleep', area: 8 } }, t = creativeTargets(room, wish);
  const through = { storage: [], mezzanine: loft({ x0: 0.5, x1: 7.5 }) }, onStair = { storage: [], mezzanine: loft({ y0: 1, y1: 5 }) };
  const twice = { storage: [1, 2].map((y0) => ({ use: 'drawers', side: 'left', y0, y1: y0 + 2, depth: 0.6, height: 0.9 })), mezzanine: null };
  for (const p of [through, onStair, twice, null, { storage: 'many' }, { storage: [{ use: 'sauna' }] }]) assert.equal(rewardCreative(room, wish, p || {}, t).reward > 0.25, false, JSON.stringify(p));
  for (const p of [through, onStair, twice]) assert.equal(rewardCreative(room, wish, p, t).reward, 0);
  assert.ok(rewardCreative(room, wish, { storage: [], mezzanine: null }, t).reward <= 0.2);
});

test('the engine solves held-out roofs by its own rules, and every typical mistake costs reward', () => {
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const { room, wish } = makeCreativeTask(i, 4242), s = solveCreative(room, wish), t = creativeTargets(room, wish), r = rewardCreative(room, wish, s.proposal, t), rng = mulberry(i);
    assert.equal(s.check.ok, true, `${i}: ${[...s.check.errors, ...s.check.neufert].join()}`);
    assert.ok(r.reward > 0.95, `${i}: ${JSON.stringify(r.parts)}`);
    for (const name of Object.keys(MISTAKES)) {
      const p = spoil(s.proposal, name, rng); if (!p) continue;
      const b = rewardCreative(room, wish, p, t);
      assert.ok(b.reward <= r.reward + 1e-9, `${i} ${name}: ${b.reward} against ${r.reward}`);
      if (b.reward < r.reward - 0.05) seen.add(name);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(MISTAKES).sort());
});

test('in a floor plan no unit crosses a partition and the way up stands in one room', () => {
  for (const p of PRESETS) {
    const room = sanitizeRoom(p.room), plan = runFixed('Two bedrooms, a bathroom, and a study of 6 m2', room).plans[0], n = neufertSpace(room, plan);
    assert.ok(n.storage.length > 0 && n.storageM3 > 1, p.id);
    for (const u of n.storage) { const r = plan.rooms.find((q) => q.id === u.room); assert.ok(u.y0 >= r.rect[1] - 0.021 && u.y1 <= r.rect[3] + 0.021, `${p.id} ${u.room}`); assert.ok(u.cites.length > 0); }
    if (n.mezzanine) { const r = plan.rooms.find((q) => q.id === n.mezzanine.room), a = n.mezzanine.access; assert.ok(r && a.x0 >= r.rect[0] - 0.021 && a.x1 <= r.rect[2] + 0.021 && a.y0 >= r.rect[1] - 0.021 && a.y1 <= r.rect[3] + 0.021, p.id); }
  }
  assert.ok(neufertSpace(sanitizeRoom(PRESETS.find((p) => p.id === 'typical').room)).mezzM2 > 0);
  // on an L the units stand where the outline has floor and an eaves wall, none in the part that is cut away
  const big = sanitizeRoom(PRESETS[0].room), { width: W, depth: D } = big, L = [[0, 0], [W, 0], [W, D / 2], [W / 2, D / 2], [W / 2, D], [0, D]].map(([x, y]) => ({ x, y })), n = neufertSpace(big, null, { boundary: { isRect: false, points: L } });
  assert.ok(n.storage.length > 0);
  for (const u of n.storage) assert.ok(u.side === 'left' ? u.y1 <= D - 0.36 : u.y1 <= D / 2 - 0.36, `${u.side} ${u.y0}-${u.y1}`);
});

test('prompt, facts and answers are JSON the engine can read', () => {
  const { room, wish } = makeCreativeTask(3, 7), a = creativePrompt(room, wish), b = creativePrompt(room, wish, { neufert: false });
  assert.ok(a.includes(neufertCreativeText()) && !b.includes('Neufert'));
  const p = solveCreative(room, wish).proposal;
  assert.deepEqual(parseProposal(`Here it is:\n\`\`\`json\n${JSON.stringify(p)}\n\`\`\``), JSON.parse(JSON.stringify(p)));
  assert.equal(parseProposal('no idea'), null);
  const rng = mulberry(5), kinds = new Set();
  for (let i = 0; i < 80; i++) { const f = factQuestion(makeCreativeTask(i, 9).room, rng); if (!f) continue; kinds.add(f.kind); assert.match(JSON.parse(f.messages[1].content).source, /Neufert p\. \d+/); }
  assert.equal(kinds.size, 5);
});

test('the reward process for Python gives the same numbers', async () => {
  const { room, wish } = makeCreativeTask(11, 7), p = solveCreative(room, wish).proposal, k = spawn(process.execPath, [fileURLToPath(new URL('../training/reward_server.mjs', import.meta.url))]);
  const line = await new Promise((res, rej) => { let s = ''; k.stdout.on('data', (d) => { s += d; if (s.includes('\n')) res(s); }); k.on('error', rej); k.stdin.write(`${JSON.stringify({ id: 1, items: [{ room, wish, proposal: p }, { room, wish, text: JSON.stringify(p) }, { room, wish, text: 'sorry' }] })}\n`); });
  k.stdin.end();
  const want = rewardCreative(room, wish, p).reward;
  assert.deepEqual(JSON.parse(line).rewards, [want, want, 0]);
});
