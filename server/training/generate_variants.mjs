// The optimization space for the language model: many roofs x many briefs x many layouts, every layout scored by the project's own engine (shared/plans.js scorePlan).
// Nothing here is taken from a model: the engine proposes layouts and measures them; the LLM later learns from the best ones (and from best-against-worst pairs).
//
//   node server/training/generate_variants.mjs [--n 1000] [--seed 1] [--out server/training/out]
//
// Roof: pitch, span (-> attic width) and length (-> depth) are drawn from the NRW LoD2 gable-roof percentiles of shared/lod2Patterns.json (Detmold, surveyed).
//       The knee wall is not in LoD2: drawn 0.3 to 1.6 m. Dormers 0 to 3, stair opening beside the hall.
// Brief: 2 to 6 rooms of the app's types, areas around the app's defaults, cut down until the roof can hold them (capacity).
// Writes (JSON lines):
//   variants.jsonl  every candidate layout with its score parts, findings and the roof: the space itself
//   sft.jsonl       chat format: roof + brief -> the best valid plan (the plan JSON of planCheck.js / planImport.js)
//   pairs.jsonl     preference pairs of one task: the best layout against a worse one (score gap >= 0.08)
//   solutions.jsonl (with --solutions) per task: the usable share of the floor and the best layout score now, and after each roof change (knee wall, pitch, dormers; roof_options.mjs): what a designer could do to the roof
//   summary.json    counts, score spread, split sizes
// Split: by task, 80 % train, 10 % val, 10 % test, so no roof or brief of the test is seen in training.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_ROOM, sanitizeRoom } from '../../shared/engine.js';
import { capacity, generatePlans } from '../../shared/plans.js';
import { checkSketchPlan } from '../../shared/planCheck.js';
import { roofOptions } from './roof_options.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const N = +arg('n', 1000), SEED = +arg('seed', 1), OUT = new URL(`${arg('out', 'server/training/out').replace(/\/?$/, '/')}`, `file:///${process.cwd().replace(/\\/g, '/')}/`);
const LOD2 = JSON.parse(readFileSync(new URL('../../shared/lod2Patterns.json', import.meta.url), 'utf8'));

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rng = mulberry(SEED);
const pick = (xs) => xs[Math.floor(rng() * xs.length)];
const uni = (a, b) => a + (b - a) * rng();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// a value at a random percentile, from the p10..p90 table (straight lines between, the end slopes continued)
function fromPercentiles(t) {
  const P = [[0.1, t.p10], [0.25, t.p25], [0.5, t.median], [0.75, t.p75], [0.9, t.p90]], u = uni(0.03, 0.97);
  let i = P.findIndex(([q]) => u <= q); if (i < 0) i = P.length - 1; if (i === 0) i = 1;
  const [q0, v0] = P[i - 1], [q1, v1] = P[i];
  return v0 + ((u - q0) / (q1 - q0)) * (v1 - v0);
}

const AREAS = { bedroom: 12, child: 10, living: 18, kitchen: 9, study: 8, bath: 5, wc: 2.5, storage: 4 };
const EXTRA = ['child', 'kitchen', 'study', 'storage', 'wc', 'bedroom', 'child', 'study'];

function makeRoof() {
  const pitch = +clamp(fromPercentiles(LOD2.gabled_pitch), 22, 60).toFixed(0);
  const width = +clamp(fromPercentiles(LOD2.gabled_span_m) - 0.8, 4.5, 10).toFixed(1); // the attic floor is narrower than the outer span
  const depth = +clamp(fromPercentiles(LOD2.gabled_length_m) - 0.8, 5, 13).toFixed(1);
  const kneeWall = +uni(0.3, 1.6).toFixed(2);
  const ridge = kneeWall + (width / 2) * Math.tan((pitch * Math.PI) / 180);
  const dormers = Array.from({ length: Math.floor(rng() * 4) }, () => ({ side: pick(['left', 'right']), center: +uni(1.5, depth - 1.5).toFixed(1) }));
  const sx = +clamp(width / 2 - 0.45 + uni(-1, 1), 0.3, width - 1.3).toFixed(2);
  return sanitizeRoom({ ...DEFAULT_ROOM, width, depth, kneeWall, pitch, maxHeight: +clamp(ridge + 0.1, 2.4, 6).toFixed(1), dormers, stair: { x: sx, y: 0, w: 0.9, d: 2.2 } });
}

function makeBrief(room) {
  const count = 2 + Math.floor(rng() * 5);
  const types = [pick(['bedroom', 'bedroom', 'living'])];
  if (rng() < 0.9) types.push('bath');
  while (types.length < count) types.push(pick(EXTRA));
  let rooms = types.map((type, k) => ({ id: `${type}${k + 1}`, type, area: +(AREAS[type] * uni(0.8, 1.3)).toFixed(1) }));
  while (rooms.length > 1 && !capacity(room, { rooms, links: [] }).ok) rooms = rooms.slice(0, -1);
  return rooms.length >= 2 && capacity(room, { rooms, links: [] }).ok ? { rooms, links: [] } : null;
}

const r1 = (v) => +v.toFixed(2);
const planJson = (room, p) => ({ version: 1, footprint: { w: room.width, d: room.depth }, rooms: p.rooms.map((r) => ({ id: r.id, type: r.type, x: r1(r.rect[0]), y: r1(r.rect[1]), w: r1(r.rect[2] - r.rect[0]), d: r1(r.rect[3] - r.rect[1]) })) });

function promptText(room, brief) {
  const d = room.dormers.length ? room.dormers.map((x) => `${x.side} at ${x.center} m`).join(', ') : 'none';
  return [
    `Attic floor ${room.width} x ${room.depth} m (x across the slope, y along the ridge). Pitch ${room.pitch} degrees, knee wall ${room.kneeWall} m, ridge ${(room.kneeWall + (room.width / 2) * Math.tan((room.pitch * Math.PI) / 180)).toFixed(1)} m above the attic floor. Dormers: ${d}.`,
    `Stair opening: x ${room.stair.x}, y ${room.stair.y}, ${room.stair.w} x ${room.stair.d} m.`,
    `Rooms wanted (counted area under the roof): ${brief.rooms.map((r) => `${r.id} (${r.type}) ${r.area} m2`).join('; ')}.`,
    'Answer with the plan JSON only: {"version":1,"footprint":{"w":..,"d":..},"rooms":[{"id","type","x","y","w","d"}]} including the hall; the rooms must tile the footprint without overlap.',
  ].join('\n');
}

mkdirSync(OUT, { recursive: true });
const variants = [], sft = [], pairs = [], solutions = [];
const WITH_SOL = process.argv.includes('--solutions');
const split = { train: 0, val: 0, test: 0 };
let tasks = 0, skipped = 0, noValid = 0;
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const room = makeRoof(), brief = makeBrief(room);
  if (!brief) { skipped++; continue; }
  const u = rng(), set = u < 0.8 ? 'train' : u < 0.9 ? 'val' : 'test';
  const cands = [];
  for (let s = 0; s < 3; s++) for (const p of generatePlans(room, brief, { seed: SEED * 100000 + i * 10 + s, keep: 3 })) cands.push(p);
  const seen = new Set(), uniq = cands.filter((p) => { const k = p.rooms.map((r) => r.rect.map((v) => Math.round(v * 4)).join(',')).join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
  const tid = `t${String(i).padStart(5, '0')}`;
  const rows = uniq.map((p, k) => {
    const plan = planJson(room, p), chk = checkSketchPlan(plan, { room });
    return { task: tid, set, cand: k, score: +p.score.toFixed(4), parts: Object.fromEntries(Object.entries(p.parts).map(([a, b]) => [a, +(+b).toFixed(3)])), narrow: p.narrow, clashes: p.clashes, warnings: p.findings.length, checkOk: chk.ok, plan,
      counted_m2: +p.rooms.reduce((a, r) => a + (r.counted || 0), 0).toFixed(1) };
  }).sort((a, b) => b.score - a.score);
  const valid = rows.filter((r) => r.narrow === 0 && r.clashes === 0 && r.checkOk);
  variants.push({ task: tid, set, room: { width: room.width, depth: room.depth, kneeWall: room.kneeWall, pitch: room.pitch, maxHeight: room.maxHeight, dormers: room.dormers, stair: room.stair }, brief, candidates: rows });
  if (WITH_SOL) solutions.push({ task: tid, set, roof: variants.at(-1).room, brief, ...roofOptions(room, brief, { seed: 7 }) });
  tasks++; split[set]++;
  if (!valid.length) { noValid++; continue; }
  sft.push({ task: tid, set, score: valid[0].score, messages: [{ role: 'user', content: promptText(room, brief) }, { role: 'assistant', content: JSON.stringify(valid[0].plan) }] });
  const worse = rows.filter((r) => r.score <= valid[0].score - 0.08);
  if (worse.length) pairs.push({ task: tid, set, prompt: promptText(room, brief), chosen: JSON.stringify(valid[0].plan), rejected: JSON.stringify(worse[worse.length - 1].plan), chosen_score: valid[0].score, rejected_score: worse[worse.length - 1].score });
  if ((i + 1) % 200 === 0) console.log(`${i + 1} / ${N}  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
const jl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
writeFileSync(new URL('variants.jsonl', OUT), jl(variants));
writeFileSync(new URL('sft.jsonl', OUT), jl(sft));
writeFileSync(new URL('pairs.jsonl', OUT), jl(pairs));
if (WITH_SOL) writeFileSync(new URL('solutions.jsonl', OUT), jl(solutions));
const all = variants.flatMap((v) => v.candidates), sc = all.map((c) => c.score).sort((a, b) => a - b), q = (p) => sc[Math.floor(p * (sc.length - 1))];
const summary = { seed: SEED, tasks, skipped, tasksWithoutValidLayout: noValid, layouts: all.length, layoutsPerTask: +(all.length / Math.max(tasks, 1)).toFixed(2), validLayouts: all.filter((c) => c.narrow === 0 && c.clashes === 0 && c.checkOk).length,
  score: { min: q(0), p25: q(0.25), median: q(0.5), p75: q(0.75), max: q(1) }, sft: sft.length, pairs: pairs.length, solutions: solutions.length, split, roofs: { pitch: [Math.min(...variants.map((v) => v.room.pitch)), Math.max(...variants.map((v) => v.room.pitch))], width: [Math.min(...variants.map((v) => v.room.width)), Math.max(...variants.map((v) => v.room.width))] },
  seconds: +((Date.now() - t0) / 1000).toFixed(1), source: 'roof percentiles: ' + LOD2.source };
writeFileSync(new URL('summary.json', OUT), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
