// pitchWise, the agent: the language model picks the next tool, the engine runs it, the result goes back, until the model finishes or the step limit is reached.
// Guardrails: facts are read from the engine's session, not from the model's words; numbers in the model's text that no tool or request produced are listed;
// without a model (or when it stops answering) a fixed sequence of the same tools runs with the built-in brief reader, and the answer says so.
// The tool protocol is plain JSON in the reply, so it does not depend on the server supporting function calling.
import { TOOLS, createSession, runTool, layoutFacts } from '../shared/pitchwiseTools.js';
import { parseBriefText } from '../shared/briefText.js';
import { chat, configured, modelName } from './ai.js';

export const MAX_STEPS = 8;
const MAX_BAD = 2; // replies in a row that are not a tool call

const SYSTEM = `You are pitchWise, an assistant that plans homes under a pitched roof. You do not calculate or judge anything yourself: you use tools, and their results are the only facts.
Answer with exactly one JSON object and nothing else: {"tool":"name","args":{...},"why":"one short sentence"}
Tools:
${Object.entries(TOOLS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
- finish: args {"option":1|2|3,"message":"your explanation to the person"}. Ends the task.
Order: set_brief, generate_layouts, furnish_layout, then finish. You may furnish another option or try another seed if the result is poor; you have at most ${MAX_STEPS} replies.
In set_brief, record only the rooms the person asked for. When no size is given use: bedroom 12, child 10, living 18, kitchen 9, study 8, bath 5, wc 2.5, storage 4. Do not remove or shrink rooms to get a better score.
In the finish message, use the language of the person, at most 90 words. Quote only numbers from tool results. Name warnings, missing rooms, furniture that was not placed and every fit-check problem. A placed piece did not necessarily pass the fit check. This is a concept layout, not a permit drawing.`;

/** The first complete JSON object of a reply (a reasoning block and text around it are ignored). */
export function parseCall(text) {
  const s = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  for (let a = s.indexOf('{'); a >= 0; a = s.indexOf('{', a + 1)) {
    for (let b = s.lastIndexOf('}'); b > a; b = s.lastIndexOf('}', b - 1)) {
      try { const j = JSON.parse(s.slice(a, b + 1)); if (typeof j.tool === 'string') return j; } catch { /* a shorter slice may parse */ }
    }
  }
  return null;
}

const numbersIn = (s) => (String(s).replace(/(?<![a-z])m2(?![0-9])/gi, 'm').match(/\d+(?:[.,]\d+)?/g) || []).map((n) => Number(n.replace(',', '.')));

/** Numbers of the explanation that appear neither in the request nor in any tool result (rounding to a whole number is allowed). */
export function unverifiedNumbers(message, sources) {
  const known = new Set();
  for (const n of numbersIn(sources.join(' '))) { known.add(n); known.add(Math.round(n)); }
  return [...new Set(numbersIn(message).filter((n) => !known.has(n)))];
}

const briefKey = (b) => b.rooms.map((r) => `${r.type}:${r.area}`).sort().join(',');

function result(session, { option, message, engine, steps, note, request, seen, t0 }) {
  const layouts = session.plans.map((_, i) => layoutFacts(session, i));
  const i = Number.isInteger(option) && session.plans[option - 1] ? option - 1 : session.plans.length ? 0 : -1;
  return {
    ok: i >= 0, engine, model: engine === 'agent' ? modelName() : null, note: note || null, ms: Date.now() - t0, steps,
    chosen: i >= 0 ? i + 1 : null, seed: session.seed, layouts, plans: session.plans, room: session.room, brief: session.brief,
    briefChanged: !!session.brief && briefKey(session.brief) !== briefKey(session.firstBrief),
    message: message || null,
    unverified: message ? unverifiedNumbers(message, [request, ...seen]) : [],
  };
}

/** The same tools in a fixed order, no model: the fallback, and the baseline the agent can be compared with. */
export function runFixed(request, room, { steps = [], note, t0 = Date.now() } = {}) {
  const session = createSession(room);
  const call = (tool, args) => { const out = runTool(session, tool, args); steps.push({ by: 'rules', tool, args, ok: !out.error, error: out.error || null }); return out; };
  if (!call('set_brief', parseBriefText(request).brief).error && !call('generate_layouts', {}).error) call('furnish_layout', { option: 1 });
  return result(session, { engine: 'rules', steps, note, request, seen: [], t0 });
}

/** @param opts { ask(messages) -> reply text (tests use a stand-in), maxSteps } */
export async function runPitchWise(request, room, opts = {}) {
  const t0 = Date.now(), max = opts.maxSteps ?? MAX_STEPS;
  const ask = opts.ask || (configured() ? (messages) => chat(messages, modelName(), 90000) : null);
  if (!ask) return runFixed(request, room, { note: 'No model server is set: the built-in rules read the request.', t0 });

  const session = createSession(room);
  const steps = [], seen = [];
  const roof = session.room;
  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `Roof storey: ${roof.width} m wide, ${roof.depth} m long, knee wall ${roof.kneeWall} m, pitch ${roof.pitch} degrees.\nRequest: ${request}` },
  ];
  seen.push(messages[1].content);
  let bad = 0, why = `the step limit of ${max} was reached`;
  for (let n = 0; n < max; n++) {
    let reply;
    try { reply = await ask(messages); } catch (e) { why = `the model did not answer (${e.message})`; break; }
    const call = parseCall(reply);
    messages.push({ role: 'assistant', content: String(reply) });
    if (!call) {
      steps.push({ by: 'model', tool: null, ok: false, error: 'the reply was not a tool call' });
      if (++bad >= MAX_BAD) { why = 'the model did not answer with a tool call'; break; }
      messages.push({ role: 'user', content: 'That was not a tool call. Answer with one JSON object only: {"tool":"name","args":{...}}' });
      continue;
    }
    bad = 0;
    if (call.tool === 'finish') {
      const option = Number(call.args?.option);
      const open = !session.plans[option - 1] ? 'generate_layouts first and name an existing option' : !session.furnished[option - 1] ? `furnish_layout for option ${option} first` : null;
      steps.push({ by: 'model', tool: 'finish', args: call.args, why: call.why || null, ok: !open, error: open });
      if (open) { messages.push({ role: 'user', content: `Not finished: ${open}.` }); continue; }
      return result(session, { option, message: String(call.args?.message || '').slice(0, 1200), engine: 'agent', steps, request, seen, t0 });
    }
    const out = runTool(session, call.tool, call.args);
    steps.push({ by: 'model', tool: call.tool, args: call.args || {}, why: call.why || null, ok: !out.error, error: out.error || null });
    const observation = JSON.stringify(out);
    seen.push(observation);
    messages.push({ role: 'user', content: `Result of ${call.tool}: ${observation}` });
  }

  // stopped without a finish: keep what the engine already made, otherwise run the fixed sequence
  const note = `pitchWise stopped because ${why}.`;
  if (!session.plans.length) return runFixed(request, room, { steps, note: `${note} The built-in rules made the layouts instead.`, t0 });
  if (!Object.keys(session.furnished).length) { const out = runTool(session, 'furnish_layout', { option: 1 }); steps.push({ by: 'rules', tool: 'furnish_layout', args: { option: 1 }, ok: !out.error, error: out.error || null }); }
  return result(session, { option: Number(Object.keys(session.furnished)[0]) + 1, engine: 'agent', steps, note: `${note} The layouts below come from the engine; there is no explanation.`, request, seen, t0 });
}
