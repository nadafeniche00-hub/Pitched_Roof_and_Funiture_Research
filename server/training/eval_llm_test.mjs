// Evaluate any OpenAI-compatible LLM (base Qwen or LoRA fine-tuned Qwen) on the 267 held-out test tasks
// from server/training/out/variants.jsonl, scored deterministically by the pitchWise engine.
//
//   node server/training/eval_llm_test.mjs --dry-run                                    # verify held-out test set locally
//   node --env-file=server/.env server/training/eval_llm_test.mjs --limit 25 --rounds 1 # score live model on test split
//
// Writes server/training/out/llm_test_eval.json with pass rate, mean engine score, and comparison to engine oracle.
import { readFileSync, writeFileSync } from 'node:fs';
import { configured, modelName } from '../ai.js';
import { sanitizeRoom } from '../../shared/engine.js';
import { planFromRects } from '../../shared/plans.js';
import { checkSketchPlan, findingsText } from '../../shared/planCheck.js';
import { watchPlan } from '../../shared/watcher.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const DRY = process.argv.includes('--dry-run');
const LIMIT = Number(arg('limit', 267));
const ROUNDS = Number(arg('rounds', 1));
const MODEL = arg('model', '') || modelName();
const DATA_DIR = arg('data-dir', 'server/training/out').replace(/\/?$/, '/');

const OUT = new URL(DATA_DIR, `file:///${process.cwd().replace(/\\/g, '/')}/`);
const variants = readFileSync(new URL('variants.jsonl', OUT), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const testTasks = variants.filter((t) => t.set === 'test').slice(0, LIMIT);

const ridge = (r) => r.kneeWall + (r.width / 2) * Math.tan((r.pitch * Math.PI) / 180);
const promptFor = (r, b) => [
  `Attic floor ${r.width} x ${r.depth} m (x across the slope, y along the ridge). Pitch ${r.pitch} degrees, knee wall ${r.kneeWall} m, ridge ${ridge(r).toFixed(1)} m above the attic floor. Dormers: ${r.dormers.length ? r.dormers.map((x) => `${x.side} at ${x.center} m`).join(', ') : 'none'}.`,
  `Stair opening: x ${r.stair.x}, y ${r.stair.y}, ${r.stair.w} x ${r.stair.d} m.`,
  `Rooms wanted (counted area under the roof): ${b.rooms.map((x) => `${x.id} (${x.type}) ${x.area} m2`).join('; ')}.`,
  'Answer with the plan JSON only: {"version":1,"footprint":{"w":..,"d":..},"rooms":[{"id","type","x","y","w","d"}]} including the hall; the rooms must tile the footprint without overlap.',
].join('\n');

if (DRY) {
  const oracleMean = testTasks.reduce((a, t) => a + t.candidates[0].score, 0) / testTasks.length;
  const worstMean = testTasks.reduce((a, t) => a + t.candidates.at(-1).score, 0) / testTasks.length;
  console.log(JSON.stringify({ dryRun: true, testTasks: testTasks.length, engineBestMean: +oracleMean.toFixed(4), engineWorstMean: +worstMean.toFixed(4) }, null, 2));
  process.exit(0);
}

if (!configured()) {
  console.error('No model server configured: run with node --env-file=server/.env or pass --dry-run');
  process.exit(2);
}

const jsonIn = (text) => { const m = String(text).match(/\{[\s\S]*\}/); if (!m) throw new Error('not JSON'); return JSON.parse(m[0]); };
async function ask(messages) {
  const t0 = Date.now();
  const res = await fetch(`${process.env.LLM_URL.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(180000),
    headers: { Authorization: `Bearer ${process.env.LLM_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages, temperature: 0.1, max_tokens: 2000, stream: false, chat_template_kwargs: { enable_thinking: false } }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { text: (await res.json()).choices?.[0]?.message?.content || '', ms: Date.now() - t0 };
}

const rows = [];
for (const [idx, t] of testTasks.entries()) {
  const room = sanitizeRoom(t.room);
  const msgs = [
    { role: 'system', content: 'You are the planning assistant of an attic design tool. Answer with JSON only, no text around it. Numbers are metres.' },
    { role: 'user', content: promptFor(t.room, t.brief) },
  ];
  let best = null;
  for (let k = 0; k <= ROUNDS; k++) {
    let raw = '', plan = null, err = null, ms = 0;
    try { const a = await ask(msgs); raw = a.text; ms = a.ms; plan = jsonIn(raw); } catch (e) { err = e.message; }
    if (!plan) { best ||= { ok: false, score: null, error: err, ms, round: k }; break; }
    const chk = checkSketchPlan(plan, { room });
    const rects = Object.fromEntries((plan.rooms || []).map((r) => [r.id, [r.x, r.y, r.x + r.w, r.y + r.d]]));
    const sc = planFromRects(room, t.brief, rects);
    const w = sc ? watchPlan(room, sc, { seed: 1 }) : null;
    best = {
      ok: chk.ok,
      watchOk: !!(chk.ok && w?.ok),
      watchGrade: w ? w.grade : 'FAIL',
      walkthroughs: w ? w.metrics.walkthroughs : null,
      furniturePassRate: w ? w.metrics.furniturePassRate : null,
      score: w ? w.compositeScore : (sc ? +sc.score.toFixed(4) : null),
      layoutScore: sc ? +sc.score.toFixed(4) : null,
      errors: [...chk.findings.filter((f) => f.severity === 'error').map((f) => f.msg), ...(w?.blockers || [])],
      ms,
      round: k,
    };
    if ((chk.ok && w?.ok) || k === ROUNDS) break;
    const repairMsg = [findingsText(chk.findings), ...(w?.blockers || []).map((b) => `WATCHER BLOCKER: ${b}`)].filter(Boolean).join('\n');
    msgs.push({ role: 'assistant', content: raw }, { role: 'user', content: `The checker and architectural watcher found problems:\n${repairMsg}\nAnswer again with the corrected plan JSON only (zero walk-through bedrooms/baths).` });
  }
  rows.push({ task: t.task, engineBest: t.candidates[0].score, ...best });
  console.log(`${idx + 1}/${testTasks.length} ${t.task}: ok=${best.ok} score=${best.score} (engine best ${t.candidates[0].score})`);
}

const valid = rows.filter((r) => r.ok && r.score != null);
const watchPass = rows.filter((r) => r.watchOk);
const zeroWalk = rows.filter((r) => r.walkthroughs === 0);
const summary = {
  model: MODEL,
  dataDir: DATA_DIR,
  rounds: ROUNDS,
  tasks: rows.length,
  validCount: valid.length,
  validRate: +(valid.length / Math.max(rows.length, 1)).toFixed(4),
  watcherPassCount: watchPass.length,
  watcherPassRate: +(watchPass.length / Math.max(rows.length, 1)).toFixed(4),
  zeroWalkthroughRate: +(zeroWalk.length / Math.max(rows.length, 1)).toFixed(4),
  meanValidScore: valid.length ? +(valid.reduce((a, r) => a + r.score, 0) / valid.length).toFixed(4) : null,
  engineBestMean: +(rows.reduce((a, r) => a + r.engineBest, 0) / Math.max(rows.length, 1)).toFixed(4),
  at: new Date().toISOString(),
};
writeFileSync(new URL('llm_test_eval.json', OUT), JSON.stringify({ summary, rows }, null, 2));
console.log('\nSUMMARY:\n' + JSON.stringify(summary, null, 2));
