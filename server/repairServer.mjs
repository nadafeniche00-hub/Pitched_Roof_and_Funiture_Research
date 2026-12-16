// The engine side of the repair loop for the Airflow DAG (pipeline/airflow_pitchwise/dags/pitchwise_self_repair.py): small, no packages, no keys. Qwen and Grounding DINO are asked by the DAG itself.
//   node server/repairServer.mjs [port 5004]          needs only server/selfRepair.js, shared/ and Node 20 or newer
//   POST /start    {text, room, seed}        -> {state, scene}       the plan for a request, checked
//   POST /seen     {state, seen}             -> {state, doubts}      what DINO saw in the drawing of the current plan; doubts = what the plan itself disproves (for the report, it steers nothing)
//   POST /question {state, rounds}           -> {state, messages}    messages = null: the loop is over
//   POST /take     {state, reply, note}      -> {state, scene}       carry out, measure, keep only what is better
//   POST /close    {state}                   -> the log
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { closeRepair, nextQuestion, openRepair, takeReply } from './selfRepair.js';
import { createSession, runTool } from '../shared/pitchwiseTools.js';
import { parseBriefText } from '../shared/briefText.js';
import { disproved, sceneOf } from '../shared/planScene.js';
import { sanitizeRoom } from '../shared/engine.js';

const sceneNow = (st) => sceneOf(st.ctx.room, st.cur.plan, st.cur.watch.items);
export const STEPS = {
  async '/start'({ text, room, seed = 1 }) {
    const s = createSession(sanitizeRoom(room), { seed });
    for (const [tool, args] of [['plan_rooms', parseBriefText(String(text || '')).brief], ['make_layouts', {}], ['furnish_and_watch', { option: 1 }]]) { const out = runTool(s, tool, args); if (out.error) throw new Error(`${tool}: ${out.error}`); }
    const state = await openRepair({ room: s.room, asked: s.firstBrief, seed: s.seed, plan: s.plans[0], watch: s.watches[0], items: s.furnished[0].items });
    return { state, scene: sceneNow(state) };
  },
  '/seen'({ state, seen }) {
    const scene = sceneNow(state), said = Array.isArray(seen) ? seen.map(String) : [], doubts = said.filter((p) => disproved(scene, p));
    state.cur.seen = said.filter((p) => !doubts.includes(p));
    if (!state.rounds.length) state.before.seen = state.cur.seen;
    return { state, doubts };
  },
  '/question'({ state, rounds }) { const messages = nextQuestion(state, rounds); return { state, messages }; },
  async '/take'({ state, reply, note }) { await takeReply(state, reply || null, null, { note }); return { state, scene: sceneNow(state) }; },
  '/close'({ state }) { return closeRepair(state); },
};

export const server = http.createServer((req, res) => {
  const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/health') return send(200, { ok: true });
  if (req.method !== 'POST' || !Object.hasOwn(STEPS, req.url)) return send(404, { error: 'unknown step' });
  const parts = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 8e6) { send(413, { error: 'too big' }); req.destroy(); } else parts.push(c); });
  req.on('end', async () => { try { send(200, await STEPS[req.url](JSON.parse(Buffer.concat(parts).toString('utf8')))); } catch (e) { send(400, { error: e.message }); } });
});
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const port = Number(process.argv[2] || process.env.PORT || 5004); server.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`repair engine on port ${port}`)); }
