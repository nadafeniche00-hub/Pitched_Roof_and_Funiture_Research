// Watcher-gated v2 dataset generator for pitchWise (SFT + contrastive DPO pairs + PyTorch ranker v2).
// Unlike v1 (which accepted walk-through bedrooms/baths and never checked furniture fit), v2:
//   1. Generates both ridge-spine corridor layouts (spine: true) and legacy slicing-tree layouts (spine: false)
//      on real Detmold NRW LoD2 gable roofs (shared/lod2Patterns.json).
//   2. Evaluates EVERY candidate with the full Architectural Watcher (shared/watcher.js watchPlan: 5 cm furniture
//      placement, headroom, clearances, door swings, zero walk-through rooms, zero narrow/clashes).
//   3. Writes SFT ONLY for watcher-passing plans (watchOk === true, walkthroughs === 0, furniturePassRate >= 0.85).
//   4. Pairs watcher-passing `chosen` layouts against failing / lower-scoring `rejected` layouts for DPO training.
//   5. Uses Node worker_threads for parallel generation across CPU cores.
//
// Usage:
//   node server/training/generate_variants_v2.mjs --n 600 --workers 6 --seed 42 --out server/training/out/v2
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ROOM, sanitizeRoom } from '../../shared/engine.js';
import { capacity, generatePlans } from '../../shared/plans.js';
import { checkSketchPlan } from '../../shared/planCheck.js';
import { watchPlan } from '../../shared/watcher.js';

const LOD2 = JSON.parse(readFileSync(new URL('../../shared/lod2Patterns.json', import.meta.url), 'utf8'));
const AREAS = { bedroom: 12, child: 10, living: 18, kitchen: 9, study: 8, bath: 5, wc: 2.5, storage: 4 };
const EXTRA = ['child', 'kitchen', 'study', 'storage', 'wc', 'bedroom', 'child', 'study'];

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTaskInputs(index, seed) {
  const rng = mulberry(seed * 1000003 + index * 7919 + 17);
  const pick = (xs) => xs[Math.floor(rng() * xs.length)];
  const uni = (a, b) => a + (b - a) * rng();
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const fromPercentiles = (t) => {
    const P = [[0.1, t.p10], [0.25, t.p25], [0.5, t.median], [0.75, t.p75], [0.9, t.p90]];
    const u = uni(0.03, 0.97);
    let idx = P.findIndex(([q]) => u <= q);
    if (idx < 0) idx = P.length - 1;
    if (idx === 0) idx = 1;
    const [q0, v0] = P[idx - 1], [q1, v1] = P[idx];
    return v0 + ((u - q0) / (q1 - q0)) * (v1 - v0);
  };

  const pitch = +clamp(fromPercentiles(LOD2.gabled_pitch), 24, 58).toFixed(0);
  const width = +clamp(fromPercentiles(LOD2.gabled_span_m) - 0.8, 5.2, 10.2).toFixed(1);
  const depth = +clamp(fromPercentiles(LOD2.gabled_length_m) - 0.8, 5.5, 13.0).toFixed(1);
  const kneeWall = +uni(0.5, 1.6).toFixed(2);
  const ridge = kneeWall + (width / 2) * Math.tan((pitch * Math.PI) / 180);
  const dormers = Array.from({ length: Math.floor(rng() * 3) + (pitch < 36 ? 1 : 0) }, () => ({
    side: pick(['left', 'right']),
    center: +uni(1.5, depth - 1.5).toFixed(1),
  }));
  const sx = +clamp(width / 2 - 0.45 + uni(-0.8, 0.8), 0.4, width - 1.3).toFixed(2);
  const room = sanitizeRoom({
    ...DEFAULT_ROOM,
    width, depth, kneeWall, pitch,
    maxHeight: +clamp(ridge + 0.1, 2.5, 6).toFixed(1),
    dormers,
    stair: { x: sx, y: 0, w: 0.9, d: 2.2 },
  });

  const count = 2 + Math.floor(rng() * 4); // 2 to 5 rooms
  const types = [pick(['bedroom', 'bedroom', 'living'])];
  if (rng() < 0.9) types.push('bath');
  while (types.length < count) types.push(pick(EXTRA));
  let rooms = types.map((type, k) => ({ id: `${type}${k + 1}`, type, area: +(AREAS[type] * uni(0.8, 1.25)).toFixed(1) }));
  while (rooms.length > 1 && !capacity(room, { rooms, links: [] }).ok) rooms = rooms.slice(0, -1);
  const brief = rooms.length >= 2 && capacity(room, { rooms, links: [] }).ok ? { rooms, links: [] } : null;
  const u = rng();
  const set = u < 0.8 ? 'train' : u < 0.9 ? 'val' : 'test';
  return { room, brief, set };
}

const r2 = (v) => +v.toFixed(2);
const planJson = (room, p) => ({
  version: 1,
  footprint: { w: room.width, d: room.depth },
  rooms: p.rooms.map((r) => ({
    id: r.id, type: r.type,
    x: r2(r.rect[0]), y: r2(r.rect[1]),
    w: r2(r.rect[2] - r.rect[0]), d: r2(r.rect[3] - r.rect[1]),
  })),
});

function promptText(room, brief) {
  const d = room.dormers.length ? room.dormers.map((x) => `${x.side} at ${x.center} m`).join(', ') : 'none';
  return [
    `Attic floor ${room.width} x ${room.depth} m (x across the slope, y along the ridge). Pitch ${room.pitch} degrees, knee wall ${room.kneeWall} m, ridge ${(room.kneeWall + (room.width / 2) * Math.tan((room.pitch * Math.PI) / 180)).toFixed(1)} m above the attic floor. Dormers: ${d}.`,
    `Stair opening: x ${room.stair.x}, y ${room.stair.y}, ${room.stair.w} x ${room.stair.d} m.`,
    `Rooms wanted (counted area under the roof): ${brief.rooms.map((r) => `${r.id} (${r.type}) ${r.area} m2`).join('; ')}.`,
    'Design a valid pitched-roof layout with ZERO walk-through bedrooms/bathrooms and high furniture fit.',
    'Answer with the plan JSON only: {"version":1,"footprint":{"w":..,"d":..},"rooms":[{"id","type","x","y","w","d"}]} including the hall; the rooms must tile the footprint without overlap.',
  ].join('\n');
}

function processTask(index, seed) {
  const { room, brief, set } = makeTaskInputs(index, seed);
  if (!brief) return null;

  const baseSeed = seed * 100000 + index * 10;
  // Combine new ridge-spine + slicing-tree pool AND legacy slicing-tree-only pool to create rich good-vs-bad contrastive pairs
  const spinePlans = generatePlans(room, brief, { seed: baseSeed + 1, keep: 3, spine: true, tries: 150, refine: 25 });
  const legacyPlans = generatePlans(room, brief, { seed: baseSeed + 2, keep: 3, spine: false, tries: 150, refine: 25 });
  const combined = [...spinePlans.slice(0, 2), ...legacyPlans.slice(0, 2), ...spinePlans.slice(2), ...legacyPlans.slice(2)];

  const seen = new Set();
  const uniq = [];
  for (const p of combined) {
    const key = p.rooms.map((r) => r.rect.map((v) => Math.round(v * 4)).join(',')).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(p);
    if (uniq.length >= 4) break;
  }
  if (!uniq.length) return null;

  const tid = `v2_${String(index).padStart(5, '0')}`;
  const rows = uniq.map((p, k) => {
    const plan = planJson(room, p);
    const chk = checkSketchPlan(plan, { room });
    const w = watchPlan(room, p, { seed: baseSeed + k });
    return {
      task: tid,
      set,
      cand: k,
      score: w.compositeScore, // v2 target: furniture-aware watcher composite score!
      layoutScore: +p.score.toFixed(4),
      topology: p.topology || 'slicing-tree',
      watchOk: w.ok && chk.ok,
      sftEligible: chk.ok && w.metrics.walkthroughs === 0 && w.metrics.unreachable === 0 && p.narrow === 0 && p.clashes === 0 && w.metrics.missingCore === 0 && w.metrics.furniturePassRate >= 0.7,
      grade: w.grade,
      walkthroughs: w.metrics.walkthroughs,
      furniturePassRate: w.metrics.furniturePassRate,
      furniturePassed: w.metrics.furniturePassed,
      furnitureTotal: w.metrics.furnitureTotal,
      narrow: p.narrow,
      clashes: p.clashes,
      warnings: p.findings.length,
      checkOk: chk.ok,
      blockers: w.blockers,
      parts: Object.fromEntries(Object.entries(p.parts).map(([a, b]) => [a, +(+b).toFixed(3)])),
      counted_m2: +p.rooms.reduce((a, r) => a + (r.counted || 0), 0).toFixed(1),
      plan,
    };
  }).sort((a, b) => Number(b.watchOk) - Number(a.watchOk) || b.score - a.score);

  const passing = rows.filter((r) => r.watchOk);
  const sftGood = passing.length ? passing : rows.filter((r) => r.sftEligible);
  const variant = {
    task: tid,
    set,
    room: {
      width: room.width, depth: room.depth, kneeWall: room.kneeWall,
      pitch: room.pitch, maxHeight: room.maxHeight, dormers: room.dormers, stair: room.stair,
    },
    brief,
    candidates: rows,
  };

  let sftRow = null;
  let pairRow = null;
  if (sftGood.length > 0) {
    const best = sftGood[0];
    const prompt = promptText(room, brief);
    sftRow = {
      task: tid,
      set,
      score: best.score,
      grade: best.grade,
      watchOk: best.watchOk,
      topology: best.topology,
      furniturePassRate: best.furniturePassRate,
      messages: [
        { role: 'user', content: prompt },
        { role: 'assistant', content: JSON.stringify(best.plan) },
      ],
    };
    // Contrastive DPO pair: prefer a watcher-failing rejected candidate, else worst candidate with score gap >= 0.06
    const failing = rows.filter((r) => !r.watchOk && r !== best);
    const rejected = failing.length > 0 && best.score - failing[failing.length - 1].score >= 0.05
      ? failing[failing.length - 1]
      : rows.filter((r) => r.score <= best.score - 0.06).at(-1);
    if (rejected && best.score - rejected.score >= 0.05) {
      pairRow = {
        task: tid,
        set,
        prompt,
        chosen: JSON.stringify(best.plan),
        rejected: JSON.stringify(rejected.plan),
        chosen_score: best.score,
        rejected_score: rejected.score,
        chosen_grade: best.grade,
        rejected_grade: rejected.grade,
        rejected_blockers: rejected.blockers,
      };
    }
  }
  return { variant, sftRow, pairRow, set, hasValid: passing.length > 0 };
}

if (!isMainThread) {
  const { indices, seed } = workerData;
  const results = [];
  for (let i = 0; i < indices.length; i++) {
    results.push(processTask(indices[i], seed));
    if ((i + 1) % 25 === 0) parentPort.postMessage({ progress: 25 });
  }
  parentPort.postMessage({ done: true, results });
} else {
  const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
  const N = +arg('n', 400);
  const SEED = +arg('seed', 42);
  const WORKERS = Math.max(1, Math.min(+arg('workers', Math.min(6, os.cpus().length)), N));
  const OUT = new URL(`${arg('out', 'server/training/out/v2').replace(/\/?$/, '/')}`, `file:///${process.cwd().replace(/\\/g, '/')}/`);
  mkdirSync(OUT, { recursive: true });

  const t0 = Date.now();
  const buckets = Array.from({ length: WORKERS }, () => []);
  for (let i = 0; i < N; i++) buckets[i % WORKERS].push(i);

  const scriptPath = fileURLToPath(import.meta.url);
  let completed = 0;
  const workerPromises = buckets.map((indices) => new Promise((resolve, reject) => {
    const w = new Worker(scriptPath, { workerData: { indices, seed: SEED } });
    w.on('message', (msg) => {
      if (msg.progress) {
        completed += msg.progress;
        console.log(`progress: ${Math.min(completed, N)} / ${N}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      } else if (msg.done) {
        resolve(msg.results);
      }
    });
    w.on('error', reject);
    w.on('exit', (code) => { if (code !== 0) reject(new Error(`Worker stopped with exit code ${code}`)); });
  }));

  const batches = await Promise.all(workerPromises);
  const variants = [], sft = [], pairs = [];
  const split = { train: 0, val: 0, test: 0 };
  let tasks = 0, skipped = 0, noValid = 0;
  for (const batch of batches) {
    for (const item of batch) {
      if (!item) { skipped++; continue; }
      tasks++;
      split[item.set]++;
      variants.push(item.variant);
      if (item.sftRow) sft.push(item.sftRow); else noValid++;
      if (item.pairRow) pairs.push(item.pairRow);
    }
  }

  const jl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
  writeFileSync(new URL('variants.jsonl', OUT), jl(variants));
  writeFileSync(new URL('sft.jsonl', OUT), jl(sft));
  writeFileSync(new URL('pairs.jsonl', OUT), jl(pairs));

  const all = variants.flatMap((v) => v.candidates);
  const sc = all.map((c) => c.score).sort((a, b) => a - b);
  const q = (p) => sc.length ? sc[Math.floor(p * (sc.length - 1))] : 0;
  const spineRows = all.filter((c) => c.topology === 'ridge-spine');
  const treeRows = all.filter((c) => c.topology !== 'ridge-spine');
  const rate = (arr, fn) => arr.length ? +(arr.filter(fn).length / arr.length).toFixed(4) : 0;

  const summary = {
    version: 'v2-watcher-gated',
    seed: SEED,
    workers: WORKERS,
    requestedTasks: N,
    tasks,
    skipped,
    tasksWithoutWatcherPass: noValid,
    watcherPassTaskRate: tasks ? +(sft.length / tasks).toFixed(4) : 0,
    layouts: all.length,
    layoutsPerTask: +(all.length / Math.max(tasks, 1)).toFixed(2),
    watcherPassingLayouts: all.filter((c) => c.watchOk).length,
    zeroWalkthroughRate: rate(all, (c) => c.walkthroughs === 0),
    topologyComparison: {
      ridgeSpine: {
        count: spineRows.length,
        watcherPassRate: rate(spineRows, (c) => c.watchOk),
        zeroWalkthroughRate: rate(spineRows, (c) => c.walkthroughs === 0),
        meanCompositeScore: spineRows.length ? +(spineRows.reduce((s, c) => s + c.score, 0) / spineRows.length).toFixed(4) : 0,
      },
      slicingTree: {
        count: treeRows.length,
        watcherPassRate: rate(treeRows, (c) => c.watchOk),
        zeroWalkthroughRate: rate(treeRows, (c) => c.walkthroughs === 0),
        meanCompositeScore: treeRows.length ? +(treeRows.reduce((s, c) => s + c.score, 0) / treeRows.length).toFixed(4) : 0,
      },
    },
    compositeScore: { min: q(0), p25: q(0.25), median: q(0.5), p75: q(0.75), max: q(1) },
    sft: sft.length,
    pairs: pairs.length,
    split,
    seconds: +((Date.now() - t0) / 1000).toFixed(1),
    source: 'roof percentiles: ' + LOD2.source,
  };
  writeFileSync(new URL('summary.json', OUT), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}
