import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_STEPS, parseCall, runFixed, runPitchWise, unverifiedNumbers } from '../pitchwise.js';
import { createSession, runTool } from '../../shared/pitchwiseTools.js';
import { PRESETS } from '../../shared/presets.js';

const room = PRESETS.find((p) => p.id === 'median').room;
const rooms = [{ id: 'bed', type: 'bedroom', area: 12 }, { id: 'bath', type: 'bath', area: 5 }, { id: 'study', type: 'study', area: 6 }];
const say = (tool, args = {}) => JSON.stringify({ tool, args, why: 'test' });
/** a stand-in model that gives the replies in order and then repeats the last one */
const script = (...replies) => { let i = 0; return async () => replies[Math.min(i++, replies.length - 1)]; };

test('a tool call is found inside reasoning text and code fences', () => {
  assert.equal(parseCall('<think>{"tool":"wrong"}</think>```json\n{"tool":"set_brief","args":{"rooms":[]}}\n```').tool, 'set_brief');
  assert.equal(parseCall('I think two bedrooms are fine.'), null);
});

test('a tool called too early, or unknown, answers with an error and does not throw', () => {
  const s = createSession(room);
  assert.match(runTool(s, 'generate_layouts', {}).error, /plan_rooms|set_brief/);
  assert.match(runTool(s, 'furnish_layout', { option: 1 }).error, /make_layouts|generate_layouts/);
  assert.match(runTool(s, 'delete_everything', {}).error, /unknown tool/);
  assert.match(runTool(s, 'toString', {}).error, /unknown tool/);
});

test('the agent runs the tools and the facts come from the engine', async () => {
  const out = await runPitchWise('a bedroom, a bath and a study', room, {
    ask: script(say('set_brief', { rooms }), say('generate_layouts', { seed: 1 }), say('furnish_layout', { option: 1 }), say('finish', { option: 1, message: 'It scores 999.', score: 100 })),
  });
  assert.equal(out.engine, 'agent');
  assert.equal(out.chosen, 1);
  assert.ok(out.layouts[0].furniture.total > 0);
  assert.equal(out.layouts[0].score, Math.round(out.plans[0].score * 100)); // not the model's "100"
  assert.deepEqual(out.unverified, [999]);
});

test('a placed piece that fails the fit check is reported', () => {
  const s = createSession(PRESETS.find((p) => p.id === 'shallow').room);
  runTool(s, 'set_brief', { rooms: rooms.slice(0, 2) });
  runTool(s, 'generate_layouts', {});
  const out = runTool(s, 'furnish_layout', { option: 1 });
  assert.equal(out.passedFitCheck + out.problems.length, out.total);
  assert.ok(out.problems.length > 0 && out.problems.every((p) => p.piece && p.status !== 'ok'));
});

test('finish is refused until the chosen layout exists and is furnished', async () => {
  const out = await runPitchWise('a bedroom', room, {
    ask: script(say('finish', { option: 1, message: 'done' }), say('set_brief', { rooms }), say('generate_layouts'), say('finish', { option: 1, message: 'done' }), say('furnish_layout', { option: 1 }), say('finish', { option: 1, message: 'done' })),
  });
  assert.deepEqual(out.steps.filter((s) => s.tool === 'finish').map((s) => s.ok), [false, false, true]);
});

test('a model that never finishes is stopped at the step limit', async () => {
  let calls = 0;
  const out = await runPitchWise('a bedroom', room, { ask: async () => { calls++; return calls === 1 ? say('set_brief', { rooms }) : say('generate_layouts'); } });
  assert.equal(calls, MAX_STEPS);
  assert.match(out.note, /step limit/);
  assert.equal(out.message, null);
  assert.ok(out.layouts[0].furniture);
});

test('changing the brief on the way is reported, and rooms dropped from the first brief stay missing', async () => {
  const out = await runPitchWise('a bedroom, a bath and a study', room, {
    ask: script(say('set_brief', { rooms }), say('set_brief', { rooms: rooms.slice(0, 2) }), say('generate_layouts'), say('furnish_layout', { option: 1 }), say('finish', { option: 1, message: 'ok' })),
  });
  assert.equal(out.briefChanged, true);
  assert.deepEqual(out.layouts[0].missing, [{ type: 'study', asked: 1, delivered: 0 }]);
});

test('without a usable model the built-in rules answer and say so', async () => {
  for (const ask of [async () => { throw new Error('401'); }, script('no json here')]) {
    const out = await runPitchWise('2 bedrooms, a bath and a study of 6 m2', room, { ask });
    assert.equal(out.engine, 'rules');
    assert.equal(out.model, null);
    assert.ok(out.ok && out.note);
  }
  assert.equal(runFixed('nothing about rooms', room).ok, false);
});

test('numbers are checked with either decimal sign and rounding', () => {
  assert.deepEqual(unverifiedNumbers('12 m2, 46,6 und 47; also 93', ['{"area":46.6}', 'bedroom of 12']), [93]);
});

test('update_brief supports follow-up turns keeping untouched rooms', async () => {
  const first = runFixed('2 bedrooms, a bathroom, a study of 6 m2', room);
  assert.equal(first.ok, true);
  assert.ok(first.state?.brief?.rooms.length === 4);

  const follow = await runPitchWise('Make the bathroom 8 m2 and add a storage room of 4 m2', room, {
    prev: first.state,
    ask: script(
      say('update_brief', { resize: [{ id: 'bath', area: 8 }], add: [{ id: 'store1', type: 'storage', area: 4 }] }),
      say('generate_layouts', { seed: 1 }),
      say('furnish_layout', { option: 1 }),
      say('finish', { option: 1, message: 'Updated bathroom to 8 m2 and added storage of 4 m2.' }),
    ),
  });
  assert.equal(follow.ok, true);
  assert.equal(follow.brief.rooms.length, 5);
  assert.equal(follow.brief.rooms.find((r) => r.type === 'bath').area, 8);
  assert.equal(follow.briefChanged, false);

  // runFixed also supports deterministic follow-ups
  const fixedFollow = runFixed('Make the bathroom bigger', room, { prev: first.state });
  assert.equal(fixedFollow.ok, true);
  assert.ok(fixedFollow.brief.rooms.find((r) => r.type === 'bath').area > first.brief.rooms.find((r) => r.type === 'bath').area);
});

test('repair_furniture, suggest_roof_options, and check_creative_space return measured engine facts', async () => {
  const out = await runPitchWise('a bedroom, a bath and a study, also check mezzanine and roof options', room, {
    ask: script(
      say('set_brief', { rooms }),
      say('generate_layouts', { seed: 1 }),
      say('furnish_layout', { option: 1 }),
      say('repair_furniture', { option: 1, attempts: 4 }),
      say('suggest_roof_options', {}),
      say('check_creative_space', {}),
      say('finish', { option: 1, message: 'Checked furniture repair, roof options and eaves storage.' }),
    ),
  });
  assert.equal(out.ok, true);
  assert.ok(Array.isArray(out.furnitureItems) && out.furnitureItems.length > 0);
  assert.ok(out.roofSuggestions && out.roofSuggestions.options.length === 6);
  assert.ok(out.creative && out.creative.storageM3 > 0);
  const repairStep = out.steps.find((s) => s.tool === 'repair_furniture');
  assert.equal(repairStep.ok, true);
});
