// Training data for creative space under a pitched roof (eaves storage and mezzanines) with Neufert dimensions.
// The engine solves every task (shared/creativeNeufert.js solveCreative) and measures every answer, good and bad.
//
//   node server/training/generate_creative.mjs --n 24000 --workers 14 --sft 4000
//
//   node server/training/generate_creative.mjs --n 40000 --workers 26 --sft 0 --seed 8 --dir creative_rl      roofs for GRPO that the supervised stage never saw
//
// Writes server/training/out/creative/ (or --dir):
//   tasks.jsonl   every task: roof, wishes, what the roof can give, the engine's proposal and its reward      -> train_creative.py (compact model, SFT then GRPO)
//   sft.jsonl     chat rows for Qwen: the first --sft train and val tasks, plus questions on Neufert dimensions -> finetune_qwen_lora.py --sft-path
//   pairs.jsonl   chosen and rejected answers; the rejected one carries one typical mistake and its measured reason
//   summary.json
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { creativeTargets, rewardCreative, solveCreative } from '../../shared/creativeNeufert.js';
import { NEUFERT_EDITION } from '../../shared/neufert.js';
import { MISTAKES, creativePrompt, factQuestion, makeCreativeTask, mulberry, spoil } from './creative_task.mjs';

function work(index, seed, sftLimit) {
  const { room, wish, set } = makeCreativeTask(index, seed), rng = mulberry(seed * 77 + index * 131 + 5), id = `c_${String(index).padStart(6, '0')}`;
  const { proposal, check } = solveCreative(room, wish), targets = creativeTargets(room, wish), r = rewardCreative(room, wish, proposal, targets);
  const out = { task: { task: id, set, room, wish, targets, solution: proposal, ok: check.ok, reward: r.reward }, sft: [], pair: null };
  if (!check.ok || index >= sftLimit) return out;
  const prompt = creativePrompt(room, wish, { neufert: true }), chosen = JSON.stringify(proposal);
  out.sft.push({ task: id, set, kind: 'creative', score: r.reward, messages: [{ role: 'user', content: prompt }, { role: 'assistant', content: chosen }] });
  const f = factQuestion(room, rng);
  if (f) out.sft.push({ task: id, set, kind: `fact-${f.kind}`, score: 1, messages: f.messages });
  const names = Object.keys(MISTAKES).sort(() => rng() - 0.5);
  for (const name of names) {
    const p = spoil(proposal, name, rng); if (!p) continue;
    const b = rewardCreative(room, wish, p, targets);
    if (b.reward > r.reward - 0.05) continue;
    out.pair = { task: id, set, prompt, chosen, rejected: JSON.stringify(p), chosen_score: r.reward, rejected_score: b.reward, mistake: name, reasons: [...b.check.errors, ...b.check.neufert].slice(0, 4) };
    break;
  }
  return out;
}

if (!isMainThread) {
  const { indices, seed, sftLimit } = workerData, rows = [];
  indices.forEach((i, k) => { rows.push(work(i, seed, sftLimit)); if ((k + 1) % 100 === 0) parentPort.postMessage({ progress: 100 }); });
  parentPort.postMessage({ done: true, rows });
} else {
  const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
  const N = +arg('n', 24000), SEED = +arg('seed', 7), WORKERS = Math.max(1, Math.min(+arg('workers', Math.max(1, os.cpus().length - 4)), N)), SFT = +arg('sft', 4000);
  const OUT = new URL(`./out/${arg('dir', 'creative')}/`, import.meta.url);
  mkdirSync(OUT, { recursive: true });
  const t0 = Date.now(), file = fileURLToPath(import.meta.url);
  let done = 0, shown = 0;
  const parts = await Promise.all(Array.from({ length: WORKERS }, (_, w) => new Promise((res, rej) => {
    const k = new Worker(file, { workerData: { indices: Array.from({ length: N }, (_, i) => i).filter((i) => i % WORKERS === w), seed: SEED, sftLimit: SFT } });
    k.on('message', (m) => { if (m.progress) { done += m.progress; if (done - shown >= N / 10) { shown = done; console.log(`${done} / ${N}  ${((Date.now() - t0) / 1000).toFixed(0)} s`); } } else if (m.done) res(m.rows); });
    k.on('error', rej);
  })));
  const rows = parts.flat().sort((a, b) => (a.task.task < b.task.task ? -1 : 1)), tasks = rows.map((r) => r.task), sft = rows.flatMap((r) => r.sft), pairs = rows.map((r) => r.pair).filter(Boolean);
  const write = (name, xs) => writeFileSync(new URL(name, OUT), `${xs.map((x) => JSON.stringify(x)).join('\n')}\n`);
  write('tasks.jsonl', tasks); write('sft.jsonl', sft); write('pairs.jsonl', pairs);
  const count = (xs, f) => xs.reduce((a, x) => { const k = f(x); a[k] = (a[k] || 0) + 1; return a; }, {}), mean = (xs) => +(xs.reduce((a, v) => a + v, 0) / Math.max(1, xs.length)).toFixed(4);
  const summary = {
    at: new Date().toISOString(), seed: SEED, tasks: tasks.length, split: count(tasks, (t) => t.set), solved: mean(tasks.map((t) => Number(t.ok))), meanReward: mean(tasks.map((t) => t.reward)),
    wantedLoft: count(tasks, (t) => t.wish.loft?.use || 'none'), possibleLoft: count(tasks, (t) => t.targets.loft?.use || 'none'), access: count(tasks.filter((t) => t.solution.mezzanine), (t) => t.solution.mezzanine.access.type),
    hangingWanted: tasks.filter((t) => t.wish.hang_m).length, hangingPossible: tasks.filter((t) => t.targets.hang_m).length,
    meanRoofStorage_m3: mean(tasks.map((t) => t.targets.roofMax_m3)),
    sft: count(sft, (x) => x.kind), sftSplit: count(sft, (x) => x.set), pairs: pairs.length, mistakes: count(pairs, (p) => p.mistake),
    source: { roofs: 'NRW LoD2 roof percentiles (shared/lod2Patterns.json)', dimensions: `${NEUFERT_EDITION.authors}, ${NEUFERT_EDITION.title}, ${NEUFERT_EDITION.edition}, ${NEUFERT_EDITION.year}: dimensions only, no text of the book` },
    seconds: +((Date.now() - t0) / 1000).toFixed(1),
  };
  writeFileSync(new URL('summary.json', OUT), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}
