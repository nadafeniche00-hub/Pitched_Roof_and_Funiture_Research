// pitchWise, the agent: the language model picks the next tool, the engine runs it, the result goes back, until the model finishes or the step limit is reached.
// Guardrails: facts are read from the engine's session, not from the model's words; numbers in the model's text that no tool or request produced are listed;
// without a model (or when it stops answering) a fixed sequence of the same tools runs with the built-in brief reader, and the answer says so.
// Supports follow-up turns (opts.prev), furniture repair, roof optimization suggestions, and creative eaves/mezzanine checks.
// The tool protocol is plain JSON in the reply, so it does not depend on the server supporting function calling.
import { TOOLS, createSession, runTool, layoutFacts } from '../shared/pitchwiseTools.js';
import { findCreativeSolutions } from '../shared/creativeSolutions.js';
import { parseBriefText } from '../shared/briefText.js';
import { chat, configured, modelName } from './ai.js';
import { dinoEyes, selfRepair } from './selfRepair.js';

export const MAX_STEPS = 10;
const MAX_BAD = 2; // replies in a row that are not a tool call

const SYSTEM = `You are pitchWise, an architectural assistant for pitched-roof homes. You never guess measurements: you call 4 simple tools and report their exact results.
Answer with exactly one JSON object and nothing else: {"tool":"name","args":{...},"why":"one short sentence"}
Tools (4 steps + finish):
${Object.entries(TOOLS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
- finish: args {"option":1|2|3,"message":"your concise summary including your top creative furniture & storage recommendations"}. Ends the task.
Always follow this clear 4-step order:
1. plan_rooms (record requested rooms, or patch them during a follow-up)
2. make_layouts (generate Watcher-ranked layouts)
3. furnish_and_watch (furnish, auto-repair, and verify with the Architectural Watcher — prefer options with watcher.ok: true, the best grade, the fewest compromises, 0 walk-throughs)
4. creative_solutions (ALWAYS run this dedicated step to propose tailored sloped-roof furniture, eaves storage, dormer nooks, or a ridge mezzanine)
Then call finish. You have at most ${MAX_STEPS} replies.
In plan_rooms, record only the rooms asked for (defaults when no size is given: bedroom 12, child 10, living 18, kitchen 9, study 8, bath 5, wc 2.5, storage 4). Do not drop rooms to chase a score.
In finish, use the person's language, at most 130 words. Quote only numbers from tool results. State the Watcher grade. Name every entry of watcher.compromises plainly (a missing room, a new window, a wide hall): never call a plan complete when that list is not empty. Then highlight 2-3 specific creative furniture & storage solutions from creative_solutions. Concept layout, not a permit drawing.`;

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

/** Deterministic follow-up parser for runFixed when continuing a previous brief ("make the bathroom 8 m2", "add a study of 6 m2", "bigger bath"). */
export function followUpPatch(prevBrief, request) {
  const parsed = parseBriefText(request).brief;
  const bigger = /\b(bigger|larger|gr(ö|oe)ßer|gr(ö|oe)sser|expand|vergr(ö|oe)ßern)\b/i.test(request);
  const smaller = /\b(smaller|kleiner|shrink|verkleinern)\b/i.test(request);
  const remove = /\b(remove|drop|delete|without|entfern|ohne|weg)\b/i.test(request);
  const addWord = /\b(add|also|plus|dazu|noch|extra)\b/i.test(request);
  const patch = { resize: [], add: [], remove: [], links: parsed.links || [] };
  for (const r of parsed.rooms) {
    const existing = prevBrief.rooms.find((x) => x.type === r.type);
    if (remove && existing) { patch.remove.push(existing.id); continue; }
    if (existing && !addWord) {
      const explicitArea = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(?:m2|m²|qm|sqm)`, 'i').test(request);
      const area = explicitArea ? r.area : bigger ? +(existing.area * 1.3).toFixed(1) : smaller ? +Math.max(2, existing.area * 0.8).toFixed(1) : r.area;
      patch.resize.push({ id: existing.id, area });
    } else {
      patch.add.push({ id: `${r.type}-${prevBrief.rooms.length + patch.add.length + 1}`, type: r.type, area: r.area });
    }
  }
  return patch;
}

function result(session, { option, message, engine, steps, note, request, seen, t0 }) {
  const layouts = session.plans.map((_, i) => layoutFacts(session, i));
  const i = Number.isInteger(option) && session.plans[option - 1] ? option - 1 : session.plans.length ? 0 : -1;
  const chosenF = i >= 0 ? session.furnished[i] : null;
  return {
    ok: i >= 0, engine, model: engine === 'agent' ? modelName() : null, note: note || null, ms: Date.now() - t0, steps,
    chosen: i >= 0 ? i + 1 : null, seed: session.seed, layouts, plans: session.plans, room: session.room, brief: session.brief,
    furnitureItems: chosenF ? chosenF.items : null,
    roofSuggestions: session.roofSuggestions,
    creative: session.creative,
    repair: session.repairs?.[i] || null,
    state: session.brief ? { brief: session.brief, seed: session.seed, chosen: i >= 0 ? i + 1 : null } : null,
    briefChanged: !!session.brief && !!session.firstBrief && briefKey(session.brief) !== briefKey(session.firstBrief),
    message: message || null,
    unverified: message ? unverifiedNumbers(message, [request, ...seen]) : [],
  };
}

/** The same 4 tools in fixed order, no model: the fallback, and the baseline the agent can be compared with. */
export function runFixed(request, room, { steps = [], note, t0 = Date.now(), prev = null, boundary = null, keepSession = false } = {}) {
  const session = createSession(room, { seed: prev?.seed ?? 1, brief: prev?.brief || null, boundary });
  const call = (tool, args) => { const out = runTool(session, tool, args); steps.push({ by: 'rules', tool, args, ok: !out.error, error: out.error || null }); return out; };
  let briefOk = false;
  if (prev?.brief?.rooms?.length) {
    const patch = followUpPatch(session.brief, request);
    const hasEdit = patch.resize.length || patch.add.length || patch.remove.length || patch.links.length;
    briefOk = hasEdit ? !call('plan_rooms', patch).error : true;
  } else {
    const read = parseBriefText(request);
    if (read.ignored.length) note = `${note ? `${note} ` : ''}Not understood: "${read.ignored.join('", "')}".`;
    briefOk = !call('plan_rooms', read.brief).error;
  }
  if (briefOk && !call('make_layouts', {}).error) {
    call('furnish_and_watch', { option: 1, repair: true });
    call('creative_solutions', { option: 1 });
  }
  const out = result(session, { engine: 'rules', steps, note, request, seen: [], t0 });
  return keepSession ? { ...out, session } : out;
}

/** The repair loop on one option (server/selfRepair.js), once per option: the plan is repaired in place, then furnished and judged again. Returns the new check, or null when nothing was done. */
async function repairOption(session, option, steps, { ask, look }) {
  const i = option - 1;
  session.repairs ||= {};
  if (!session.plans[i] || session.repairs[i]) return null;
  const log = session.repairs[i] = await selfRepair(session, i, { ask, look });
  for (const r of log.rounds) steps.push({ by: r.report.some((q) => q.kept) ? r.report.find((q) => q.kept).by : r.by, tool: 'repair', args: { problems: r.problems.length, tries: r.report.length + (r.searched || 0) }, ok: true, error: null, why: r.report.find((q) => q.kept) ? `kept: ${r.report.find((q) => q.kept).moves.map((m) => m.do.replace('_', ' ')).join(' + ')}` : 'no try was better' });
  return log.changed ? runTool(session, 'furnish_and_watch', { option, repair: true }) : null;
}

/** pitchWise without the language model: the fixed sequence plus the repair loop with the built-in search (and Grounding DINO, if it runs). */
export async function runQuick(request, room, opts = {}) {
  const t0 = Date.now(), steps = [];
  let look = null;
  const out = runFixed(request, room, { ...opts, steps, t0, keepSession: true }), { session } = out;
  delete out.session;
  if (!out.ok || opts.repair === false) return out;
  look = await dinoEyes(session.room);
  if (await repairOption(session, out.chosen, steps, { ask: null, look })) runTool(session, 'creative_solutions', { option: out.chosen });
  return result(session, { option: out.chosen, engine: 'rules', steps, note: out.note, request, seen: [], t0 });
}

/** Dedicated Qwen creative furniture & storage brainstormer for an existing plan (or sketched spaces). */
export async function askCreativeSolutions(room, plan, items, { boundary = null, goal = '', ask = null } = {}) {
  const t0 = Date.now();
  const measured = findCreativeSolutions(room, plan, items || [], { boundary });
  const runner = ask || (configured() ? (messages) => chat(messages, modelName(), 60000) : null);
  if (!runner) {
    return { ok: true, engine: 'rules', model: null, ms: Date.now() - t0, creative: measured, message: null, note: 'No model server is set: measured creative proposals come directly from the pitched-roof geometry engine.' };
  }
  const sys = `You are pitchWise, a pitched-roof interior architect. Using ONLY the measured creative storage and furniture options provided, write a concise, practical design recommendation (at most 110 words) highlighting the 3 best creative furniture & storage solutions for this roof and rooms. Never invent dimensions or volumes not present in the data. Respond in plain text (no JSON, no markdown code blocks).`;
  const usr = `Roof: ${room.width}x${room.depth} m, pitch ${room.pitch}°, knee wall ${room.kneeWall} m, max height ${room.maxHeight} m${boundary && !boundary.isRect ? `, custom polygon ${boundary.area} m²` : ''}.\n${goal ? `User focus: ${goal}\n` : ''}Measured creative opportunities: ${JSON.stringify({ storageM2: measured.customStorageM2, storageM3: measured.customStorageM3, mezzanineM2: measured.neufert ? measured.neufert.mezzM2 : measured.mezzM2, solutions: measured.solutions })}`;
  try {
    const raw = await runner([{ role: 'system', content: sys }, { role: 'user', content: usr }]);
    const message = String(raw || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim().slice(0, 1200);
    return { ok: true, engine: 'agent', model: modelName(), ms: Date.now() - t0, creative: measured, message: message || null, unverified: message ? unverifiedNumbers(message, [usr]) : [] };
  } catch (e) {
    return { ok: true, engine: 'rules', model: null, ms: Date.now() - t0, creative: measured, message: null, note: `Model unavailable (${e.message}): showing engine-measured creative solutions.` };
  }
}

/** @param opts { ask(messages) -> reply text (tests use a stand-in), maxSteps, prev: { brief, seed, chosen } } */
export async function runPitchWise(request, room, opts = {}) {
  const t0 = Date.now(), max = opts.maxSteps ?? MAX_STEPS, prev = opts.prev || null, boundary = opts.boundary || null;
  const ask = opts.ask || (configured() ? (messages) => chat(messages, modelName(), 90000) : null);
  if (!ask) return runFixed(request, room, { note: 'No model server is set: the built-in rules read the request.', t0, prev, boundary });

  const session = createSession(room, { seed: prev?.seed ?? 1, brief: prev?.brief || null, boundary });
  const steps = [], seen = [];
  const roof = session.room;
  const prevLine = session.brief ? `\nCurrent brief (follow-up mode): ${JSON.stringify(session.brief)}. Use plan_rooms with resize/add/remove to modify it instead of starting from scratch.` : '';
  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `Roof storey: ${roof.width} m wide, ${roof.depth} m long, knee wall ${roof.kneeWall} m, pitch ${roof.pitch} degrees, ${roof.dormers.length} dormer(s).${roof.outline ? ` The outline is not the full rectangle: ${boundary.area ?? ''} m2 between the corners ${roof.outline.map((q) => q.join(',')).join(' - ')}. The engine keeps every room inside it.` : ''}${prevLine}\nRequest: ${request}` },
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
      const open = !session.plans[option - 1] ? 'call make_layouts first and name an existing option' : !session.furnished[option - 1] ? `call furnish_and_watch for option ${option} first` : null;
      steps.push({ by: 'model', tool: 'finish', args: call.args, why: call.why || null, ok: !open, error: open });
      if (open) { messages.push({ role: 'user', content: `Not finished: ${open}.` }); continue; }
      if (!session.creative) {
        const crOut = runTool(session, 'creative_solutions', { option });
        steps.push({ by: 'rules', tool: 'creative_solutions', args: { option }, ok: !crOut.error, error: crOut.error || null, why: 'Auto-measured creative eaves storage & furniture options' });
      }
      return result(session, { option, message: String(call.args?.message || '').slice(0, 1200), engine: 'agent', steps, request, seen, t0 });
    }
    const out = runTool(session, call.tool, call.args);
    steps.push({ by: 'model', tool: call.tool, args: call.args || {}, why: call.why || null, ok: !out.error, error: out.error || null });
    if (!out.error && /^furnish/.test(call.tool) && (opts.repair ?? (!opts.ask || !!opts.repairAsk))) { // with a stand-in for the model the loop runs only when asked for
      const option = Number(call.args?.option ?? 1), again = await repairOption(session, option, steps, { ask: opts.repairAsk || ((m) => chat(m, modelName(), 60000, { temperature: 0.3, chat_template_kwargs: { enable_thinking: false } })), look: await dinoEyes(session.room) }), log = session.repairs?.[option - 1];
      if (again) Object.assign(out, again);
      if (log) out.selfRepair = { changed: log.changed, before: { grade: log.before.grade, score: log.before.score }, solved: log.before.problems.filter((p) => !log.after.problems.includes(p)), unavoidable: log.unavoidable };
    }
    const observation = JSON.stringify(out);
    seen.push(observation);
    messages.push({ role: 'user', content: `Result of ${call.tool}: ${observation}` });
  }

  // stopped without a finish: keep what the engine already made, otherwise run the fixed sequence
  const note = `pitchWise stopped because ${why}.`;
  if (!session.plans.length) return runFixed(request, room, { steps, note: `${note} The built-in rules made the layouts instead.`, t0, prev, boundary });
  if (!Object.keys(session.furnished).length) { const out = runTool(session, 'furnish_and_watch', { option: 1 }); steps.push({ by: 'rules', tool: 'furnish_and_watch', args: { option: 1 }, ok: !out.error, error: out.error || null }); }
  if (!session.creative) { const out = runTool(session, 'creative_solutions', { option: Number(Object.keys(session.furnished)[0]) + 1 }); steps.push({ by: 'rules', tool: 'creative_solutions', args: { option: Number(Object.keys(session.furnished)[0]) + 1 }, ok: !out.error, error: out.error || null }); }
  return result(session, { option: Number(Object.keys(session.furnished)[0]) + 1, engine: 'agent', steps, note: `${note} The layouts below come from the engine; there is no explanation.`, request, seen, t0 });
}
