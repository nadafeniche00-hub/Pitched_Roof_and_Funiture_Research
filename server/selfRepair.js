// The repair loop of pitchWise, with nobody in it: watcher (and Grounding DINO) -> what is wrong; Qwen -> what to change; engine -> carry out, measure, keep only what is better; the result goes back to Qwen.
// It stops when nothing is wrong any more, when two rounds in a row brought nothing, or after `rounds`. Without a model the built-in search makes the tries, and the log says so.
import { mulberry32 } from '../shared/engine.js';
import { disproved, sceneOf } from '../shared/planScene.js';
import { MAX_TRIES, MOVES, describePlan, problemsOf, ruleTries, runTries, sortProblems, tryKey, worth } from '../shared/planRepair.js';

export const ROUNDS = 3;
const DONE = 'nothing left to repair';

const SYSTEM = `You repair the floor plan of a pitched-roof storey. You get the plan in numbers and a list of problems. You propose changes, an engine carries them out, fine-tunes the walls, places the furniture and measures. Only a change that makes the plan better is kept.
Answer with exactly one JSON object and nothing else: {"tries":[{"why":"which problem this solves, in a few words","moves":[{...}]}]}
Give 3 to ${MAX_TRIES} DIFFERENT tries. Each try starts from the plan shown, its moves (1 to 4) are done together.
Moves:
${Object.values(MOVES).map((m) => `- ${m}`).join('\n')}
How to think: a bedroom, child room, living room, kitchen and study need a window that is there (gable windows, dormers): a room without one should trade places with a bath, storage or the hall side, or be arranged along a gable or dormer. A partition must not end inside a window or a dormer: make one room span it. Every room needs a wall of at least 0.9 m with the hall, so nobody walks through a bedroom or bath. Bath, wc and storage can do without daylight. Rooms along the eaves lose floor under the slope, so make them longer along y.
Prefer "arrange" and "swap_rooms" for light, dormers and missing neighbours; "resize_room" for a room that is too small; "move_door" and "change_piece" for furniture that does not fit. Do not repeat a try that failed.`;

/** The tries in a reply, or null (a reasoning block and text around the JSON are ignored). */
export function parseTries(text) {
  const s = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  for (let a = s.indexOf('{'); a >= 0; a = s.indexOf('{', a + 1)) {
    for (let b = s.lastIndexOf('}'); b > a; b = s.lastIndexOf('}', b - 1)) {
      try { const j = JSON.parse(s.slice(a, b + 1)); if (Array.isArray(j.tries)) return j.tries; } catch { /* a shorter slice may parse */ }
    }
  }
  return null;
}

const short = (cur) => ({ grade: cur.watch.grade, ok: cur.watch.ok, score: Math.round(cur.watch.compositeScore * 100), problems: problemsOf(cur.watch), seen: cur.seen });
const told = (r) => `${JSON.stringify(r.moves)} -> ${!r.ok ? `not possible: ${r.error}` : `${r.kept ? 'KEPT' : `not better (${r.gain} points)`}${r.solved.length ? `, solved: ${r.solved.join('; ')}` : ''}${r.new.length ? `, new problems: ${r.new.slice(0, 4).join('; ')}` : ''}`}`;
const slim = (got) => { const { evalRes, ...watch } = got.watch; return { plan: got.plan, watch, seen: got.seen || [] }; }; // eslint-disable-line no-unused-vars

// ---------------------------------------------------------------- the loop in steps. A state is plain JSON, so the steps can run in one process (the app) or as separate tasks (the Airflow DAG).

/** Step 1: the plan as it is, with what DINO sees in its drawing. */
export async function openRepair({ room, asked, seed = 1, boundary = null, plan, watch, items = null }, look = null) {
  const cur = slim({ plan, watch, seen: look ? await look(plan, items || watch.items) : [] });
  return { ctx: { room, asked, seed, boundary }, cur, before: short(cur), first: worth(cur.watch, cur.seen), messages: [{ role: 'system', content: SYSTEM }], rounds: [], done: [], idle: 0, stuck: null, stopped: null };
}

/** Step 2: the messages for Qwen, or null when the loop is over (state.stopped says why). */
export function nextQuestion(state, rounds = ROUNDS) {
  const { cur, ctx } = state, { open, fixed } = sortProblems(ctx.room, cur);
  if (!open.length) state.stopped = DONE;
  else if (state.idle >= 2) state.stopped = 'two rounds without a better plan';
  else if (state.rounds.length >= rounds) state.stopped = `the limit of ${rounds} rounds`;
  if (state.stopped) return null;
  const last = state.rounds.at(-1);
  state.messages.push({ role: 'user', content: `${last ? `Results of the last round:\n${last.report.slice(0, 8).map(told).join('\n')}\n\n` : ''}${last && state.idle ? 'The plan is unchanged.' : `The plan now (grade ${cur.watch.grade}):\n${describePlan(ctx.room, { ...cur, asked: ctx.asked })}`}\nProblems:\n${open.map((p) => `- ${p}`).join('\n')}${fixed.length ? `\nNo layout can solve this, leave it: ${fixed.join('; ')}.` : ''}\nYour tries:` });
  return state.messages;
}

/** Step 3: carry out what Qwen proposed (its reply as text; null or unreadable = the built-in search alone), measure, keep the best if it is better. */
export async function takeReply(state, reply, look = null, { note = null, searchMs = 8000 } = {}) {
  const { ctx } = state, cur = { ...state.cur, asked: ctx.asked }, t0 = Date.now(), tries = reply ? parseTries(reply) : null, done = new Set(state.done);
  if (reply) state.messages.push({ role: 'assistant', content: String(reply).replace(/<think>[\s\S]*?<\/think>/g, '').slice(0, 4000) });
  const round = { by: tries ? 'model' : 'rules', problems: sortProblems(ctx.room, cur).open, note: note || (reply && !tries ? 'the reply held no tries' : null), report: [] };
  let best = null;
  if (tries) {
    const own = await runTries(ctx, cur, tries, look, done);
    best = own.best;
    round.report.push(...own.report.map((r) => ({ ...r, by: 'model' })));
  }
  if (!best) { // Qwen is stuck or silent: the built-in search looks from where the plan stands, and Qwen reads what it brought
    const all = ruleTries(cur, ctx.room, mulberry32(5 + state.rounds.length)).filter((t) => !done.has(tryKey(t.moves))), t1 = Date.now();
    for (let k = 0; k < all.length && !best && Date.now() - t1 < searchMs; k += MAX_TRIES) {
      const o = await runTries(ctx, cur, all.slice(k, k + MAX_TRIES), look, done);
      best = o.best;
      round.searched = (round.searched || 0) + o.report.length;
      round.report.push(...o.report.filter((r) => r.kept).map((r) => ({ ...r, by: 'rules' })));
    }
  }
  round.ms = Date.now() - t0;
  state.rounds.push(round);
  if (best) { state.cur = slim(best); state.idle = 0; state.done = []; } else { state.idle += 1; state.done = [...done]; }
  return state;
}

/** Step 4: what happened, for the screen and the report. */
export function closeRepair(state) {
  const { open, fixed } = sortProblems(state.ctx.room, state.cur);
  return {
    before: state.before, after: short(state.cur), changed: worth(state.cur.watch, state.cur.seen).join() !== state.first.join(), unavoidable: fixed, left: open,
    stopped: !open.length ? DONE : state.stopped || `the limit of ${state.rounds.length} rounds`, rounds: state.rounds, by: state.rounds.some((r) => r.by === 'model') ? 'model' : 'rules',
  };
}

/** The whole loop for option i of a session, in place (plans, watches, furnished). ask(messages) -> reply text, or null for the built-in search; look(plan, items) -> sentences (Grounding DINO), or null. */
export async function selfRepair(session, i, { ask = null, look = null, rounds = ROUNDS } = {}) {
  const t0 = Date.now();
  const state = await openRepair({ room: session.room, asked: session.firstBrief, seed: session.seed, boundary: session.boundary, plan: session.plans[i], watch: session.watches[i], items: session.furnished[i]?.items }, look);
  let silent = !ask;
  for (let messages = nextQuestion(state, rounds); messages; messages = nextQuestion(state, rounds)) {
    let reply = null, note = null;
    if (!silent) try { reply = await ask(messages); } catch (e) { note = `the model did not answer (${e.message})`; silent = true; }
    await takeReply(state, reply, look, { note });
  }
  const log = { ...closeRepair(state), eyes: !!look, doubts: [...(look?.doubts || [])], ms: Date.now() - t0 };
  if (log.changed) { session.plans[i] = { ...state.cur.plan, repaired: true }; session.watches[i] = state.cur.watch; session.furnished[i] = null; session._watchFurn[i] = null; }
  return log;
}

// ---------------------------------------------------------------- Grounding DINO (pipeline/services/plan_look_service.py)

const lookUrl = () => (process.env.LOOK_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '');
/** look() for the loop when the service runs, otherwise null. An answer that fails later counts as "nothing seen". What the plan itself disproves is kept in look.doubts and steers nothing. */
export async function dinoEyes(room, { url = lookUrl() } = {}) {
  try { const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1200) }); if (!r.ok) return null; } catch { return null; }
  const look = async (plan, items) => {
    try {
      const scene = sceneOf(room, plan, items || []);
      const r = await fetch(`${url}/look`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scene }), signal: AbortSignal.timeout(20000) });
      const said = r.ok ? (await r.json()).problems || [] : [];
      for (const p of said) if (disproved(scene, p)) look.doubts.add(p);
      return said.filter((p) => !disproved(scene, p));
    } catch { return []; }
  };
  look.doubts = new Set();
  return look;
}
