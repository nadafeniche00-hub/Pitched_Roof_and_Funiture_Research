// The repair loop: moves change what they say, only better plans are kept, the loop ends by itself, and it works in steps (for the DAG) as well as in one go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ROOM, sanitizeRoom, stairRect } from '../../shared/engine.js';
import { parseBriefText } from '../../shared/briefText.js';
import { createSession, runTool } from '../../shared/pitchwiseTools.js';
import { applyMoves, arrangeRects, better, newWindowsNeeded, worth } from '../../shared/planRepair.js';
import { disproved, sceneOf } from '../../shared/planScene.js';
import { parseTries, selfRepair } from '../selfRepair.js';
import { runPitchWise, runQuick } from '../pitchwise.js';
import { STEPS } from '../repairServer.mjs';

const ASK = 'Two bedrooms, a study and a bathroom next to the main bedroom.';
const made = (text = ASK, room = DEFAULT_ROOM) => { const s = createSession(room); runTool(s, 'plan_rooms', parseBriefText(text).brief); runTool(s, 'make_layouts', {}); runTool(s, 'furnish_and_watch', { option: 1 }); return s; };
const ctxOf = (s) => ({ room: s.room, asked: s.firstBrief, seed: s.seed, boundary: null });
const ids = (s) => s.plans[0].rooms.map((r) => r.id).filter((id) => id !== 'hall');

test('an arrangement fills the floor without gaps and keeps the stair in the hall', () => {
  const room = sanitizeRoom(DEFAULT_ROOM), st = stairRect(room), aim = { a: 20, b: 10, c: 5 };
  for (const [lists, columns] of [[[['b', 'hall', 'c'], ['a']], false], [[['b', 'c'], ['hall'], ['a']], true]]) {
    const r = arrangeRects(room, lists, aim, columns), h = r.hall;
    assert.ok(Math.abs(Object.values(r).reduce((s, q) => s + (q[2] - q[0]) * (q[3] - q[1]), 0) - room.width * room.depth) < 0.3);
    assert.ok(h[0] <= st[0] + 0.01 && h[1] <= st[1] + 0.01 && h[2] >= st[2] - 0.01 && h[3] >= st[3] - 0.01);
  }
});

test('moves that cannot be done come back with a reason, they never throw out of the loop', async () => {
  const s = made(), ctx = ctxOf(s), p = s.plans[0];
  assert.throws(() => applyMoves(ctx, p, [{ do: 'swap_rooms', a: 'nobody', b: 'bath' }]), /no room "nobody"/);
  assert.throws(() => applyMoves(ctx, p, [{ do: 'fly' }]), /unknown move/);
  assert.throws(() => applyMoves(ctx, p, [{ do: 'arrange', rows: [['hall']] }]), /missing/);
  const bath = p.rooms.find((r) => r.type === 'bath').id;
  assert.throws(() => applyMoves(ctx, p, [{ do: 'change_piece', room: bath, piece: 'toilet', into: 'none' }]), /keeps its toilet/);
  const got = applyMoves(ctx, p, [{ do: 'change_piece', room: bath, piece: 'shower', into: 'none' }]);
  assert.ok(!got.watch.items.some((it) => it.type === 'shower') && got.watch.compromises.some((c) => /no shower/.test(c)), 'what is left out is named');
});

test('the plan never gets worse, whatever the model says, and nonsense ends in the built-in search', async () => {
  for (const reply of ['{"tries":[{"moves":[{"do":"change_piece","room":"bath","piece":"shower","into":"none"}]}]}', 'I think the plan is fine.']) {
    const s = made(), before = worth(s.watches[0]);
    const log = await selfRepair(s, 0, { ask: async () => reply, rounds: 2 });
    assert.ok(!better(before, worth(s.watches[0])), 'not worse');
    assert.ok(log.stopped && Array.isArray(log.rounds));
  }
});

test('a good idea of the model is carried out and kept', async () => {
  const s = made(), { rooms } = s.plans[0], bed = rooms.filter((r) => r.type === 'bedroom').sort((a, b) => a.counted - b.counted)[0], stu = rooms.find((r) => r.type === 'study');
  // a deliberately bad start: the small bedroom and the big study trade places
  const bad = applyMoves(ctxOf(s), s.plans[0], [{ do: 'swap_rooms', a: bed.id, b: stu.id }]);
  if (better(worth(s.watches[0]), worth(bad.watch))) { s.plans[0] = bad.plan; s.watches[0] = bad.watch; }
  const before = worth(s.watches[0]);
  const log = await selfRepair(s, 0, { ask: async () => JSON.stringify({ tries: [{ why: 'size', moves: [{ do: 'swap_rooms', a: bed.id, b: stu.id }] }] }), rounds: 1 });
  assert.ok(log.changed && better(worth(s.watches[0]), before));
});

test('between two plans that do not work, the one with the lower score is never called better', () => {
  const broken = (score, blockers, missing) => ({ ok: false, compositeScore: score, blockers: Array(blockers).fill('x'), compromises: [], metrics: { missingRooms: missing } });
  assert.ok(!better(worth(broken(0, 3, 0)), worth(broken(0.11, 3, 1))));
  assert.ok(better(worth(broken(0.6, 1, 0)), worth(broken(0.55, 2, 0))));
});

test('a window no layout can give is told, not chased', () => {
  const s = made();
  assert.equal(newWindowsNeeded(s.room, s.plans[0]), 1, 'three rooms need light, the stair takes one of the three openings');
});

test('what DINO sees counts as a problem and goes into the log', async () => {
  const s = made(), log = await selfRepair(s, 0, { ask: null, look: async () => ['The drawing shows no bed in bed1'], rounds: 1 });
  assert.deepEqual(log.before.seen, ['The drawing shows no bed in bed1']);
  assert.ok(log.eyes);
});

test('an alarm the plan itself disproves goes to people, not into the loop', async () => {
  const { state, scene } = await STEPS['/start']({ text: ASK, room: DEFAULT_ROOM }), lit = scene.rooms.find((r) => r.type === 'bedroom').id;
  const bed = `The drawing shows no bed in ${lit}`, window = `The drawing shows no window in ${lit}`, other = 'In the drawing the bed and the sink stand on each other';
  assert.ok(disproved(scene, bed) && disproved(scene, window) && !disproved(scene, other));
  assert.ok(!disproved({ ...scene, items: [] }, bed) && !disproved({ ...scene, windows: [], roofWindows: [] }, window));
  const out = STEPS['/seen']({ state, seen: [bed, other] });
  assert.deepEqual([out.state.cur.seen, out.doubts], [[other], [bed]]);
});

test('the same loop in steps over JSON, as the DAG runs it', async () => {
  const wire = (x) => JSON.parse(JSON.stringify(x));
  let { state, scene } = wire(await STEPS['/start']({ text: ASK, room: DEFAULT_ROOM }));
  assert.ok(scene.rooms.length >= 4 && scene.items.length);
  ({ state } = wire(STEPS['/seen']({ state, seen: [] })));
  for (let n = 0; n < 2; n++) {
    const q = wire(STEPS['/question']({ state, rounds: 2 }));
    state = q.state;
    if (!q.messages) break;
    ({ state, scene } = wire(await STEPS['/take']({ state, reply: null })));
  }
  const log = STEPS['/close']({ state });
  assert.ok(log.after.score >= log.before.score - 1 && log.stopped);
});

test('the scene holds every placed piece or the built-in that replaces it', () => {
  const s = made(), items = s.furnished[0].items, scene = sceneOf(s.room, s.plans[0], items);
  for (const it of items.filter((q) => q.placed && !['wardrobe', 'chest', 'shelf'].includes(q.type))) assert.ok(scene.items.some((q) => q.type === it.type && q.room === it.spec.room));
});

test('quick layout and agent both repair, and name it in the steps', async () => {
  const q = await runQuick(ASK, DEFAULT_ROOM);
  assert.ok(q.ok && q.repair && !q.session);
  const room1 = ids(made());
  const replies = [{ tool: 'plan_rooms', args: parseBriefText(ASK).brief }, { tool: 'make_layouts', args: {} }, { tool: 'furnish_and_watch', args: { option: 1 } }, { tool: 'finish', args: { option: 1, message: 'ok' } }];
  const a = await runPitchWise(ASK, DEFAULT_ROOM, { ask: async () => JSON.stringify(replies.shift()), repairAsk: async () => JSON.stringify({ tries: [{ moves: [{ do: 'swap_rooms', a: room1[0], b: room1[1] }] }] }) });
  assert.ok(a.ok && a.repair);
  assert.equal(a.steps.filter((s) => s.tool === 'repair').length, a.repair.rounds.length);
});

test('tries are read from a reply with a reasoning block and text around them', () => {
  assert.equal(parseTries('<think>{"tries":1}</think> Sure: {"tries":[{"moves":[]}]} done').length, 1);
  assert.equal(parseTries('nothing'), null);
});
