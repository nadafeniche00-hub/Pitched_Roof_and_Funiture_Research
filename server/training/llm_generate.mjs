// Ask the team's language model (Qwen on the GX10, as it comes: NOT fine-tuned) for two things on the same roofs, and let the engine measure every answer:
//   1. a floor plan under the roof (prompt of the SFT file: roof + brief -> plan JSON), checked by shared/planCheck.js and scored by shared/plans.js scorePlan
//   2. creative space: storage cabinets under the eaves and a mezzanine, checked by server/training/roof_options.mjs checkCreative
// A failing answer goes back once with the measured reasons (the repair loop of server/ai.js). The model proposes; the engine decides.
//   node --env-file=server/.env server/training/llm_generate.mjs [--n 12] [--rounds 1]
// Writes server/training/out/llm_plans.jsonl and llm_creative.jsonl (one task per line, every attempt kept), appended as it goes: the server is shared, one call at a time.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { configured, modelName } from '../ai.js';
import { sanitizeRoom } from '../../shared/engine.js';
import { planFromRects } from '../../shared/plans.js';
import { checkSketchPlan, findingsText } from '../../shared/planCheck.js';
import { checkCreative } from './roof_options.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const N = arg('n', 12), ROUNDS = arg('rounds', 1);
if (!configured()) { console.error('No model server: run with node --env-file=server/.env'); process.exit(2); }
const OUT = new URL('./out/', import.meta.url);
const tasks = readFileSync(new URL('variants.jsonl', OUT), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
// the same twelve roofs as the deck's roof-shape slide: test split, evenly from flat to steep
const L = tasks.filter((t) => t.set === 'test').sort((a, b) => a.room.pitch - b.room.pitch);
const pick = Array.from({ length: N }, (_, i) => L[Math.round((i * (L.length - 1)) / Math.max(N - 1, 1))]);

const jsonIn = (text) => { const m = String(text).match(/\{[\s\S]*\}/); if (!m) throw new Error('the model did not answer with JSON'); return JSON.parse(m[0]); };
const ridge = (r) => r.kneeWall + (r.width / 2) * Math.tan((r.pitch * Math.PI) / 180);
const roofText = (r) => `Attic floor ${r.width} x ${r.depth} m (x across the slope from 0 to ${r.width}, y along the ridge from 0 to ${r.depth}). Pitch ${r.pitch} degrees, knee wall ${r.kneeWall} m, ridge ${ridge(r).toFixed(1)} m above the attic floor. Dormers: ${r.dormers.length ? r.dormers.map((x) => `${x.side} at ${x.center} m`).join(', ') : 'none'}.\nStair opening: x ${r.stair.x} to ${+(r.stair.x + r.stair.w).toFixed(2)}, y ${r.stair.y} to ${+(r.stair.y + r.stair.d).toFixed(2)} m. The roof is ${r.kneeWall} m high at the side walls and rises ${Math.tan((r.pitch * Math.PI) / 180).toFixed(2)} m per metre towards the ridge at x = ${r.width / 2}.`;
const PLAN_USER = (r, b) => [roofText(r), `Rooms wanted (counted area under the roof): ${b.rooms.map((x) => `${x.id} (${x.type}) ${x.area} m2`).join('; ')}.`,
  'Answer with the plan JSON only: {"version":1,"footprint":{"w":..,"d":..},"rooms":[{"id","type","x","y","w","d"}]} including the hall; the rooms must tile the footprint without overlap.'].join('\n');
const CREATIVE_USER = (r) => [roofText(r),
  'Propose creative extra space for this roof: storage cabinets under the low eaves and, if the roof is high enough, a mezzanine (sleeping or storage loft) in the ridge zone.',
  'Rules: a cabinet is 0.3 to 0.9 m deep and 0.3 to 1.2 m high, at least 0.6 m long, stands against the side wall (side "left" = x from 0, side "right" = x up to the width), must stay under the roof at its inner edge and must not stand on the stair opening. A mezzanine is at least 4 m2, its deck is 2.1 to 2.6 m above the floor, and at least 1.0 m must stay free above the deck along both long edges (x0 and x1), so it only fits where the roof is high; it must not cover the stair opening. null if the roof is too low.',
  'Answer with JSON only: {"storage":[{"side":"left","y0":..,"y1":..,"depth":..,"height":..}],"mezzanine":{"x0":..,"x1":..,"y0":..,"y1":..,"deckHeight":..} or null,"idea":"one short sentence"}'].join('\n');
const SYSTEM = { role: 'system', content: 'You are the planning assistant of an attic design tool. Answer with JSON only, no text around it. Numbers are metres.' };

// reasoning mode off (chat_template_kwargs.enable_thinking = false): with it on, the model spent all 1,500 tokens thinking and never answered (measured 9 Dec 2026); off, an answer takes about 7 s
async function ask(messages) {
  const t0 = Date.now();
  const res = await fetch(`${process.env.LLM_URL.replace(/\/+$/, '')}/chat/completions`, { method: 'POST', signal: AbortSignal.timeout(180000), headers: { Authorization: `Bearer ${process.env.LLM_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName(), messages, temperature: 0.2, max_tokens: 2500, stream: false, chat_template_kwargs: { enable_thinking: false } }) });
  if (!res.ok) throw new Error(`the model server answered ${res.status}`);
  return { text: (await res.json()).choices?.[0]?.message?.content || '', ms: Date.now() - t0 };
}

async function planTask(t) {
  const room = sanitizeRoom(t.room), brief = t.brief, user = PLAN_USER(t.room, brief), msgs = [SYSTEM, { role: 'user', content: user }], attempts = [];
  for (let k = 0; k <= ROUNDS; k++) {
    let plan = null, err = null, ms = 0, raw = '';
    try { const a = await ask(msgs); raw = a.text; ms = a.ms; plan = jsonIn(raw); } catch (e) { err = e.message; }
    if (!plan) { attempts.push({ error: err, ms }); break; }
    const chk = checkSketchPlan(plan, { room }), rects = Object.fromEntries((plan.rooms || []).map((r) => [r.id, [r.x, r.y, r.x + r.w, r.y + r.d]]));
    const sc = planFromRects(room, brief, rects);
    attempts.push({ plan, ok: chk.ok, errors: chk.findings.filter((f) => f.severity === 'error').map((f) => f.msg), score: sc ? +sc.score.toFixed(4) : null, ms });
    if (chk.ok || k === ROUNDS) break;
    msgs.push({ role: 'assistant', content: raw }, { role: 'user', content: `The checker found problems:\n${findingsText(chk.findings)}\nAnswer again with the corrected plan JSON only.` });
  }
  return { task: t.task, roof: t.room, brief, attempts, final: attempts.at(-1) };
}

async function creativeTask(t) {
  const room = sanitizeRoom(t.room), msgs = [SYSTEM, { role: 'user', content: CREATIVE_USER(t.room) }], attempts = [];
  for (let k = 0; k <= ROUNDS; k++) {
    let p = null, err = null, ms = 0, raw = '';
    try { const a = await ask(msgs); raw = a.text; ms = a.ms; p = jsonIn(raw); } catch (e) { err = e.message; }
    if (!p) { attempts.push({ error: err, ms }); break; }
    const chk = checkCreative(room, p);
    attempts.push({ proposal: p, ok: chk.ok, errors: chk.errors, measured: chk.ok ? { storage: chk.storage, mezzanine: chk.mezzanine, storageM2: chk.storageM2, storageM3: chk.storageM3, mezzM2: chk.mezzM2 } : null, idea: chk.idea, ms });
    if (chk.ok || k === ROUNDS) break;
    msgs.push({ role: 'assistant', content: raw }, { role: 'user', content: `The engine measured these problems:\n- ${chk.errors.join('\n- ')}\nAnswer again with the corrected JSON only (drop a part that cannot work).` });
  }
  return { task: t.task, roof: t.room, attempts, final: attempts.at(-1) };
}

writeFileSync(new URL('llm_plans.jsonl', OUT), ''); writeFileSync(new URL('llm_creative.jsonl', OUT), '');
console.log(`model ${modelName()}, ${N} roofs, repair rounds ${ROUNDS}`);
for (const [i, t] of pick.entries()) {
  for (const [name, fn, file] of [['creative', creativeTask, 'llm_creative.jsonl'], ['plan', planTask, 'llm_plans.jsonl']]) {
    try { const r = await fn(t); appendFileSync(new URL(file, OUT), JSON.stringify(r) + '\n'); const f = r.final; console.log(`${i + 1}/${N} ${t.task} ${name}: ${f?.error ? 'FAILED ' + f.error : (f.ok ? 'ok' : 'not ok')} (${r.attempts.length} attempts, ${Math.round(r.attempts.reduce((a, x) => a + (x.ms || 0), 0) / 1000)} s)`); }
    catch (e) { console.log(`${i + 1}/${N} ${t.task} ${name}: FAILED ${e.message}`); }
  }
}
console.log('done');
