import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planFromWalls, planFromSketch, analyzeProvidedPlan } from '../ai.js';
import { score } from '../eval/score.mjs';

test('deterministic wall reader extracts all rooms of case_01 with IoU >= 0.95', async () => {
  const truth = JSON.parse(fs.readFileSync(new URL('../eval/cases/case_01.json', import.meta.url), 'utf8'));
  const img = `data:image/png;base64,${fs.readFileSync(new URL('../eval/cases/case_01.png', import.meta.url)).toString('base64')}`;
  const out = await planFromWalls(img, { room: { width: truth.footprint.w, depth: truth.footprint.d } });
  assert.ok(out && out.engine === 'opencv');
  assert.equal(out.plan.rooms.length, truth.rooms.length);
  const sc = score(truth, out.plan);
  assert.ok(sc.iou >= 0.95, `expected IoU >= 0.95, got ${sc.iou}`);
  assert.equal(out.check.ok, true);
});

test('planFromSketch with reader=opencv uses deterministic walls directly without needing an LLM', async () => {
  const truth = JSON.parse(fs.readFileSync(new URL('../eval/cases/case_03.json', import.meta.url), 'utf8'));
  const img = `data:image/png;base64,${fs.readFileSync(new URL('../eval/cases/case_03.png', import.meta.url)).toString('base64')}`;
  const out = await planFromSketch(img, { reader: 'opencv', room: { width: truth.footprint.w, depth: truth.footprint.d } });
  assert.equal(out.engine, 'opencv');
  assert.equal(out.plan.rooms.length, truth.rooms.length);
  assert.equal(out.check.ok, true);
});

test('analyzeProvidedPlan fuses DINO+SAM boxes with wall segmentation, runs Qwen semantic sense-check, and runs Watcher', async () => {
  const truth = JSON.parse(fs.readFileSync(new URL('../eval/cases/case_01.json', import.meta.url), 'utf8'));
  const img = `data:image/png;base64,${fs.readFileSync(new URL('../eval/cases/case_01.png', import.meta.url)).toString('base64')}`;
  const out = await analyzeProvidedPlan(img, {
    room: { width: truth.footprint.w, depth: truth.footprint.d, kneeWall: 1.0, pitch: 45, maxHeight: 5.5 },
    dinoSegment: async () => ({
      available: true,
      status: 'ok',
      model: 'Grounding DINO + SAM 2.1',
      ms: 42,
      rooms: [
        { label: 'a bedroom', score: 0.88, box: [0, 0, 400, 400] },
        { label: 'a bathroom', score: 0.81, box: [400, 0, 800, 300] },
      ],
    }),
    ask: async () => JSON.stringify({
      roomTypes: { r1: 'hall', r2: 'bedroom', r3: 'bath', r4: 'living' },
      makesSense: true,
      verdict: 'SENSIBLE',
      summary: 'Direct hall access separates quiet bedroom and bathroom from the living zone.',
      strengths: ['Central circulation hall with zero walk-throughs'],
      semanticIssues: [],
      suggestedFixes: ['Add sloped eaves cabinets under the 1.0 m knee wall'],
    }),
  });
  assert.equal(out.ok, true);
  assert.equal(out.segmentation.dinoAvailable, true);
  assert.match(out.segmentation.engine, /Grounding DINO/i);
  assert.equal(out.semanticReview.engine, 'qwen');
  assert.equal(out.semanticReview.verdict, 'SENSIBLE');
  assert.equal(out.semanticReview.makesSense, true);
  assert.equal(out.architecture.stage, 'encoder');
  assert.equal(out.architecture.canDecode, true);
  assert.ok(out.architecture.encodedBriefText.length > 5);
  assert.ok(out.layouts[0].watch && typeof out.layouts[0].watch.grade === 'string');
  assert.ok(out.creative && out.creative.solutions.length >= 2);
});

test('analyzeProvidedPlan falls back honestly to deterministic walls + Watcher when DINO and Qwen are offline', async () => {
  const truth = JSON.parse(fs.readFileSync(new URL('../eval/cases/case_03.json', import.meta.url), 'utf8'));
  const img = `data:image/png;base64,${fs.readFileSync(new URL('../eval/cases/case_03.png', import.meta.url)).toString('base64')}`;
  const out = await analyzeProvidedPlan(img, {
    room: { width: truth.footprint.w, depth: truth.footprint.d, kneeWall: 1.0, pitch: 45, maxHeight: 5.5 },
    dinoSegment: async () => ({ available: false, status: 'service_offline', rooms: [], ms: 0, model: 'Grounding DINO + SAM 2.1' }),
    ask: async () => { throw new Error('offline'); },
  });
  assert.equal(out.ok, true);
  assert.equal(out.segmentation.dinoAvailable, false);
  assert.equal(out.semanticReview.engine, 'rules');
  assert.ok(['SENSIBLE', 'NEEDS_REVISION', 'UNWORKABLE'].includes(out.semanticReview.verdict));
  assert.ok(out.layouts[0].watch);
});
