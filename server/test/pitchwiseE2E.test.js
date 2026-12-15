// End-to-end tests for pitchWise:
//   1. 50 cm boundary & space sketching -> pitched-roof evaluation & furnishing
//   2. Roof optimization options (knee wall, pitch, dormers) & creative space (eaves storage, ridge mezzanines)
//   3. Multi-turn pitchWise agent flow (initial brief -> repair -> follow-up edit)
//   4. Trained PyTorch ranker artifact & held-out benchmark integrity
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sanitizeRoom } from '../../shared/engine.js';
import { PRESETS } from '../../shared/presets.js';
import { normalizeBoundary, snapSpace, evaluateSketchedSpaces } from '../../shared/boundary.js';
import { roofOptions, usableShare, checkCreative, creativeSpace, mezzanineOptions } from '../../shared/roofOptions.js';
import { runFixed, runPitchWise } from '../pitchwise.js';

const say = (tool, args = {}) => JSON.stringify({ tool, args, why: 'e2e test' });
const script = (...replies) => { let i = 0; return async () => replies[Math.min(i++, replies.length - 1)]; };

test('50 cm sketched L-shape boundary feeds roof sizing and live space evaluation', () => {
  // User sketches a 10 x 12 m stepped polygon on the 50 cm grid
  const b = normalizeBoundary([
    { x: 0.1, y: 0.2 },
    { x: 10.1, y: 0.1 },
    { x: 10.0, y: 7.1 },
    { x: 6.9, y: 7.0 },
    { x: 7.0, y: 12.1 },
    { x: 0.0, y: 11.9 },
  ]);
  assert.ok(b);
  assert.equal(b.width, 10);
  assert.equal(b.depth, 12);
  assert.equal(b.isRect, false);
  assert.ok(b.area > 90 && b.area < 120);

  const room = sanitizeRoom({ width: b.width, depth: b.depth, kneeWall: 1.0, pitch: 45, maxHeight: 5.5 });
  const bedBox = snapSpace({ x: 0.1, y: 2.1 }, { x: 4.9, y: 6.4 }, room.width, room.depth);
  const bathBox = snapSpace({ x: 5.1, y: 2.1 }, { x: 9.9, y: 5.6 }, room.width, room.depth);
  const livingBox = snapSpace({ x: 0.1, y: 6.6 }, { x: 6.9, y: 11.9 }, room.width, room.depth);
  assert.deepEqual(bedBox, { x: 0, y: 2, w: 5, d: 4.5 });
  assert.deepEqual(bathBox, { x: 5, y: 2, w: 5, d: 3.5 });
  assert.deepEqual(livingBox, { x: 0, y: 6.5, w: 7, d: 5.5 });

  const evaluated = evaluateSketchedSpaces(room, [
    { id: 'bedroom1', type: 'bedroom', ...bedBox },
    { id: 'bath1', type: 'bath', ...bathBox },
    { id: 'living1', type: 'living', ...livingBox },
  ]);
  assert.equal(evaluated.ok, true);
  assert.equal(evaluated.overlaps.length, 0);
  assert.equal(evaluated.layouts[0].rooms.length, 3);
  assert.ok(evaluated.layouts[0].furniture.placed > 0);
  assert.ok(evaluated.furnitureItems.length === evaluated.layouts[0].furniture.total);
});

test('roofOptions measures real usable-floor gains on a shallow roof', () => {
  const shallow = PRESETS.find((p) => p.id === 'shallow').room;
  const brief = { rooms: [{ id: 'bed1', type: 'bedroom', area: 12 }, { id: 'bath1', type: 'bath', area: 5 }], links: [] };
  const baseShare = usableShare(shallow);
  const opts = roofOptions(shallow, brief, { seed: 3 });

  assert.equal(opts.options.length, 6);
  assert.ok(Math.abs(opts.base.share - baseShare) < 0.001);
  // Raising the knee wall by 0.6 m must strictly increase usable floor share
  const knee06 = opts.options.find((o) => o.id === 'knee06');
  assert.ok(knee06.dShare > 0.05, `expected knee06 dShare > 0.05, got ${knee06.dShare}`);
  assert.ok(opts.bestOption !== null);
});

test('creativeSpace and mezzanineOptions enforce headroom, stair clearance, and ridge centering', () => {
  const steep = sanitizeRoom({ width: 8.5, depth: 10.5, kneeWall: 1.0, pitch: 48, maxHeight: 6.0 });
  const cr = creativeSpace(steep);
  assert.equal(cr.ok, true);
  assert.equal(cr.storage.length, 2);
  assert.ok(cr.storageM3 > 0);
  assert.ok(cr.mezzanine && cr.mezzM2 >= 4);

  const mez = mezzanineOptions(steep);
  assert.equal(mez.length, 9);
  const validMez = mez.filter((m) => m.ok);
  assert.ok(validMez.length > 0);
  for (const m of validMez) {
    const center = (m.m.x0 + m.m.x1) / 2;
    assert.ok(Math.abs(center - steep.width / 2) < 0.05, 'mezzanine must stay centred on the ridge');
    assert.ok(m.m.freeAbove >= 0.98);
  }

  // Invalid cabinet taller than roof at inner edge must be rejected
  const lowRoof = sanitizeRoom({ width: 8, depth: 10, kneeWall: 0.4, pitch: 25, maxHeight: 4 });
  const bad = checkCreative(lowRoof, {
    storage: [{ side: 'left', y0: 3, y1: 6, depth: 0.4, height: 1.1 }],
    mezzanine: { x0: 2, x1: 6, y0: 3, y1: 6, deckHeight: 2.3 },
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 2);
});

test('multi-turn pitchWise agent runs brief -> layout -> repair -> follow-up without dropping state', async () => {
  const room = PRESETS.find((p) => p.id === 'median').room;
  const turn1 = await runPitchWise('1 bedroom, living room, kitchen, and bathroom', room, {
    ask: script(
      say('set_brief', {
        rooms: [
          { id: 'bed1', type: 'bedroom', area: 14 },
          { id: 'living1', type: 'living', area: 18 },
          { id: 'kitchen1', type: 'kitchen', area: 8 },
          { id: 'bath1', type: 'bath', area: 5 },
        ],
        links: [['kitchen1', 'living1', 'near'], ['bath1', 'bed1', 'near']],
      }),
      say('generate_layouts', { seed: 1 }),
      say('furnish_layout', { option: 1 }),
      say('repair_furniture', { option: 1, attempts: 5 }),
      say('finish', { option: 1, message: 'Option 1 furnished and checked.' }),
    ),
  });
  assert.equal(turn1.ok, true);
  assert.equal(turn1.engine, 'agent');
  assert.ok(turn1.state?.brief?.rooms.length === 4);
  assert.equal(turn1.unverified.length, 0);

  // Turn 2: follow-up edit remembering turn 1
  const turn2 = await runPitchWise('Make the bathroom 7 m2 and add a study of 6 m2', room, {
    prev: turn1.state,
    ask: script(
      say('update_brief', { resize: [{ id: 'bath1', area: 7 }], add: [{ id: 'study1', type: 'study', area: 6 }] }),
      say('generate_layouts', { seed: 2 }),
      say('furnish_layout', { option: 1 }),
      say('finish', { option: 1, message: 'Bathroom resized to 7 m2 and study of 6 m2 added.' }),
    ),
  });
  assert.equal(turn2.ok, true);
  assert.equal(turn2.brief.rooms.length, 5);
  assert.equal(turn2.brief.rooms.find((r) => r.id === 'bath1').area, 7);
  assert.ok(turn2.brief.rooms.some((r) => r.type === 'study'));

  // Quick fixed baseline on the same turn-1 request also succeeds
  const quick = runFixed('1 bedroom, living room, kitchen, and bathroom', room);
  assert.equal(quick.ok, true);
  assert.equal(quick.engine, 'rules');
});

test('trained PyTorch ranker results beat random baseline on held-out test roofs', () => {
  const resUrl = new URL('../training/out/ranker_results.json', import.meta.url);
  const ptUrl = new URL('../training/out/ranker_pytorch.pt', import.meta.url);
  assert.equal(fs.existsSync(resUrl), true, 'ranker_results.json should exist');
  assert.equal(fs.existsSync(ptUrl), true, 'ranker_pytorch.pt checkpoint should exist');

  const r = JSON.parse(fs.readFileSync(resUrl, 'utf8'));
  assert.ok(r.split.test >= 200);
  assert.ok(r.pytorch.test.heldOutPairsAcc > 0.85, `expected PyTorch pair acc > 0.85, got ${r.pytorch.test.heldOutPairsAcc}`);
  assert.ok(r.pytorch.test.meanTop1Score > r.random.test.meanTop1Score);
  assert.ok(r.pytorch.test.meanRegret < r.random.test.meanRegret * 0.5);
});
