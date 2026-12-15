import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRoom } from '../../shared/engine.js';
import { PRESETS } from '../../shared/presets.js';
import { TOOLS, createSession, runTool } from '../../shared/pitchwiseTools.js';
import { findCreativeSolutions } from '../../shared/creativeSolutions.js';
import { evaluateSketchedSpaces, normalizeBoundary } from '../../shared/boundary.js';
import { askCreativeSolutions, runFixed } from '../pitchwise.js';

const medianRoom = sanitizeRoom(PRESETS.find((p) => p.id === 'median').room);

test('pitchWise exposes only 4 clean, easy-to-understand tools to the LLM', () => {
  assert.deepEqual(Object.keys(TOOLS), ['plan_rooms', 'make_layouts', 'furnish_and_watch', 'creative_solutions']);
});

test('4-step simplified tool workflow (plan_rooms -> make_layouts -> furnish_and_watch -> creative_solutions) succeeds with Grade A', () => {
  const s = createSession(medianRoom, { seed: 1 });
  const r1 = runTool(s, 'plan_rooms', {
    rooms: [
      { id: 'bed1', type: 'bedroom', area: 14 },
      { id: 'bed2', type: 'bedroom', area: 14 },
      { id: 'bath', type: 'bath', area: 4 },
      { id: 'study', type: 'study', area: 6 },
    ],
    links: [['bath', 'bed1', 'want']],
  });
  assert.ok(!r1.error);
  const r2 = runTool(s, 'make_layouts', {});
  assert.ok(!r2.error && r2.layouts.length > 0);
  const r3 = runTool(s, 'furnish_and_watch', { option: 1 });
  assert.ok(!r3.error && r3.watcher.ok === true);
  assert.equal(r3.watcher.walkthroughs, 0);
  const r4 = runTool(s, 'creative_solutions', { option: 1 });
  assert.ok(!r4.error && r4.solutions.length >= 3);
  assert.ok(r4.storageM3 > 0, 'creative_solutions must measure real eaves/under-stair storage m3');
});

test('runFixed runs the dedicated creative_solutions step automatically', () => {
  const res = runFixed('Two bedrooms, a bathroom, and a study of 6 m2', medianRoom);
  assert.equal(res.ok, true);
  assert.ok(res.steps.some((st) => st.tool === 'creative_solutions' && st.ok));
  assert.ok(res.creative && res.creative.solutions.length >= 3);
});

test('askCreativeSolutions works with Qwen stand-in and checks numbers', async () => {
  const res = runFixed('Two bedrooms, a bathroom, and a study of 6 m2', medianRoom);
  const out = await askCreativeSolutions(res.room, res.plans[0], res.furnitureItems, {
    goal: 'maximize bedroom storage',
    ask: async () => `Add built-in sloped eaves wardrobes (${res.creative.customStorageM3} m3 total storage) plus an under-stair coat cupboard.`,
  });
  assert.equal(out.ok, true);
  assert.equal(out.engine, 'agent');
  assert.deepEqual(out.unverified, []);
  assert.ok(out.creative.solutions.length >= 3);
});

test('evaluateSketchedSpaces runs the Architectural Watcher and creative solutions on sketched 50 cm spaces', () => {
  const poly = normalizeBoundary([
    { x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 5.5 }, { x: 5.5, y: 5.5 }, { x: 5.5, y: 10 }, { x: 0, y: 10 },
  ]);
  const room = sanitizeRoom({ width: 9, depth: 10, kneeWall: 1, pitch: 45, maxHeight: 5.5, dormers: [{ side: 'left', center: 5 }] });
  const spaces = [
    { id: 'bed1', type: 'bedroom', x: 0, y: 0, w: 4, d: 5.5 },
    { id: 'bath1', type: 'bath', x: 5.5, y: 0, w: 3.5, d: 5.5 },
    { id: 'living1', type: 'living', x: 0, y: 5.5, w: 5.5, d: 4.5 },
  ];
  const res = evaluateSketchedSpaces(room, spaces, { boundary: poly });
  assert.equal(res.ok, true);
  assert.ok(res.layouts[0].watch, 'sketched spaces must carry a Watcher verdict');
  assert.ok(res.creative && res.creative.solutions.length >= 3, 'sketched spaces must carry creative solutions');
});

test('findCreativeSolutions detects ridge mezzanine on steep 48-degree attic', () => {
  const steep = sanitizeRoom({ width: 8.5, depth: 10.5, kneeWall: 1.0, pitch: 48, maxHeight: 6.0 });
  const cr = findCreativeSolutions(steep);
  assert.ok(cr.mezzanine && cr.mezzM2 > 4);
  assert.ok(cr.solutions.some((s) => s.category === 'mezzanine'));
});
