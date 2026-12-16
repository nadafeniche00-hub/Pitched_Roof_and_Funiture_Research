// The team's language model (Qwen on the GX10, as it comes: NOT fine-tuned) on held-out creative-space tasks, twice per task:
//   plain     the prompt has the geometry rules the project used before
//   neufert   the same prompt with the Neufert dimensions (shared/neufert.js)
// Both answers are judged by the same checker and reward. A failing answer goes back once with the measured reasons.
//   node --env-file=server/.env server/training/creative_llm_check.mjs [--n 20] [--rounds 1] [--only-neufert]
//   --only-neufert  ask again only with the Neufert prompt (after changing its wording) and keep the plain answers of the last run on the same roofs
// Writes server/training/out/creative/llm.jsonl (every attempt) and llm_summary.json. The server is shared: one call at a time.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { configured, modelName } from '../ai.js';
import { rewardCreative } from '../../shared/creativeNeufert.js';
import { SYSTEM, creativePrompt, parseProposal } from './creative_task.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const N = arg('n', 20), ROUNDS = arg('rounds', 1), OUT = new URL('./out/creative/', import.meta.url);
if (!configured()) { console.error('No model server: run with node --env-file=server/.env'); process.exit(2); }
const held = readFileSync(new URL('tasks.jsonl', OUT), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((t) => t.set === 'test').sort((a, b) => a.room.pitch - b.room.pitch || (a.task < b.task ? -1 : 1));
const tasks = Array.from({ length: N }, (_, i) => held[Math.round((i * (held.length - 1)) / Math.max(N - 1, 1))]); // evenly from flat to steep

async function ask(messages) {
  const t0 = Date.now();
  const res = await fetch(`${process.env.LLM_URL.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST', signal: AbortSignal.timeout(180000), headers: { Authorization: `Bearer ${process.env.LLM_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName(), messages, temperature: 0.2, max_tokens: 2000, stream: false, chat_template_kwargs: { enable_thinking: false } }),
  });
  if (!res.ok) throw new Error(`the model server answered ${res.status}`);
  return { text: (await res.json()).choices?.[0]?.message?.content || '', ms: Date.now() - t0 };
}

async function run(t, neufert) {
  const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content: creativePrompt(t.room, t.wish, { neufert }) }], attempts = [];
  for (let k = 0; k <= ROUNDS; k++) {
    let a; try { a = await ask(messages); } catch (e) { attempts.push({ error: e.message, server: true }); break; } // a server failure is not a wrong answer: it is left out of the means
    const p = parseProposal(a.text), r = p ? rewardCreative(t.room, t.wish, p, t.targets) : null, c = r?.check;
    const reasons = c ? [...c.errors, ...c.neufert] : ['the answer is not JSON'];
    attempts.push({ proposal: p, raw: p ? undefined : a.text.slice(0, 400), gate: Boolean(c?.gate), ok: Boolean(c?.ok), reward: r?.reward || 0, parts: r?.parts || null, storageM3: c?.storageM3 || 0, mezzM2: c?.mezzM2 || 0, reasons, ms: a.ms });
    if (c?.ok || k === ROUNDS) break;
    messages.push({ role: 'assistant', content: a.text }, { role: 'user', content: `The engine measured these problems:\n- ${reasons.slice(0, 8).join('\n- ')}\nAnswer again with the corrected JSON only.` });
  }
  return attempts;
}

const file = new URL('llm.jsonl', OUT), rows = [], again = process.argv.includes('--only-neufert');
if (again) {
  const kept = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.mode === 'plain'), ids = new Set(kept.map((r) => r.task));
  if (kept.length !== N || !tasks.every((t) => ids.has(t.task))) { console.error('the last run asked about other roofs: run without --only-neufert'); process.exit(2); }
  rows.push(...kept);
}
writeFileSync(file, rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
console.log(`model ${modelName()}, ${N} held-out tasks, repair rounds ${ROUNDS}`);
for (const [i, t] of tasks.entries()) {
  for (const [mode, neufert] of again ? [['neufert', true]] : i % 2 ? [['neufert', true], ['plain', false]] : [['plain', false], ['neufert', true]]) {
    const attempts = await run(t, neufert), row = { task: t.task, mode, pitch: t.room.pitch, wish: t.wish, attempts };
    rows.push(row); appendFileSync(file, `${JSON.stringify(row)}\n`);
    console.log(`${i + 1}/${N} ${t.task} ${t.room.pitch} deg ${mode.padEnd(7)} ${attempts.map((a) => (a.error ? `FAILED ${a.error}` : `${a.gate ? (a.ok ? 'ok' : 'built, rules broken') : 'cannot be built'} ${a.reward.toFixed(2)} ${(a.ms / 1000).toFixed(0)} s`)).join(' -> ')}`);
  }
}
const mean = (xs) => (xs.length ? +(xs.reduce((a, v) => a + Number(v), 0) / xs.length).toFixed(4) : null);
const side = (mode, at) => { const L = rows.filter((r) => r.mode === mode).map((r) => r.attempts.filter((a) => !a.server).at(at)).filter(Boolean); return { answers: L.length, buildable: mean(L.map((a) => a.gate)), allRules: mean(L.map((a) => a.ok)), reward: mean(L.map((a) => a.reward)), storageM3: mean(L.map((a) => (a.gate ? a.storageM3 : 0))), mezzM2: mean(L.map((a) => (a.gate ? a.mezzM2 : 0))), seconds: mean(L.map((a) => a.ms / 1000)) }; };
const summary = { at: new Date().toISOString(), model: modelName(), fineTuned: false, tasks: N, plain: { first: side('plain', 0), afterRepair: side('plain', -1) }, neufert: { first: side('neufert', 0), afterRepair: side('neufert', -1) } };
writeFileSync(new URL('llm_summary.json', OUT), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
