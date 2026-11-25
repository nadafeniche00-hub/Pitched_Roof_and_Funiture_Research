// pitchWise tools: what the agent is allowed to do. Each one wraps an existing function of the engine, keeps its result in the session and returns a short
// observation for the model. Every number, pass or fail comes from here, never from the model.
// Pure functions of plain data (browser, Node, tests).
import { sanitizeRoom, evaluate } from './engine.js';
import { CATALOG } from './catalog.js';
import { capacity, generatePlans, sanitizeBrief, typeOf, ROOM_TYPES } from './plans.js';
import { furnishPlan } from './furnish.js';

const r1 = (v) => Math.round(v * 10) / 10;
const countByType = (rooms) => rooms.reduce((m, r) => { if (r.type !== 'hall') m[r.type] = (m[r.type] || 0) + 1; return m; }, {});

export const TOOLS = {
  set_brief: 'args {"rooms":[{"id":"short-id","type":"' + Object.keys(ROOM_TYPES).join('|') + '","area":number}],"links":[["id-a","id-b","near|must"]]}. Records the rooms the person asked for and says whether the roof can hold them.',
  generate_layouts: 'args {"seed":integer, optional}. Makes up to 3 scored layouts of the recorded brief under this roof. Another seed gives other layouts.',
  furnish_layout: 'args {"option":1|2|3}. Places furniture in one layout, then runs the fit check. A placed piece can still fail it: read "problems".',
};

export function createSession(roomIn, { seed = 1 } = {}) {
  return { room: sanitizeRoom(roomIn), seed, brief: null, firstBrief: null, plans: [], furnished: {} };
}

/** What differs between what was asked (the first brief) and what one layout delivers: computed, so a dropped room cannot be talked away. */
export function missingRooms(asked, plan) {
  const want = countByType(asked.rooms), have = countByType(plan.rooms);
  return Object.entries(want).filter(([t, n]) => (have[t] || 0) < n).map(([t, n]) => ({ type: t, asked: n, delivered: have[t] || 0 }));
}

/** The fit check of the technical plan (the same evaluate() call) on the placed furniture. A piece that found a place can still fail it. */
export function fitProblems(room, plan, items) {
  const byId = Object.fromEntries(items.map((it) => [it.id, it]));
  const checked = evaluate(room, items).items;
  return {
    passed: checked.filter((c) => c.status === 'ok').length,
    problems: checked.filter((c) => c.status !== 'ok').map((c) => {
      const it = byId[c.id], r = plan.rooms.find((q) => q.id === it.spec.room);
      return { room: it.spec.room, roomType: r?.type, type: it.type, piece: CATALOG[it.type]?.label || it.type, status: c.status, issue: c.issues.map((x) => x.msg).join('; ') };
    }),
  };
}

export function layoutFacts(session, i) {
  const plan = session.plans[i], f = session.furnished[i];
  return {
    option: i + 1,
    score: Math.round(plan.score * 100),
    rooms: plan.rooms.filter((r) => r.type !== 'hall').map((r) => ({ id: r.id, type: r.type, wantedM2: session.brief.rooms.find((q) => q.id === r.id)?.area ?? null, countedM2: r1(r.counted), usableShare: Math.round(r.share * 100) })),
    warnings: plan.findings.filter((x) => x.severity === 'warn').map((x) => x.msg),
    missing: missingRooms(session.firstBrief, plan),
    changes: plan.adjusted || [],
    furniture: f ? { placed: f.placed, total: f.total, byRoom: f.byRoom, passed: f.passed, problems: f.problems } : null,
  };
}

const RUN = {
  set_brief(s, args) {
    const brief = sanitizeBrief(args);
    if (!brief.rooms.length) throw new Error('the brief has no rooms');
    s.brief = brief;
    s.firstBrief ||= brief; // later changes are measured against this one
    s.plans = []; s.furnished = {};
    const c = capacity(s.room, brief);
    return { recorded: brief, wantedM2WithHall: r1(c.need), usableM2UnderRoof: r1(c.have), fits: c.ok };
  },
  generate_layouts(s, args) {
    if (!s.brief) throw new Error('call set_brief first');
    const seed = Number.isInteger(args?.seed) ? args.seed : s.seed;
    s.plans = generatePlans(s.room, s.brief, { seed });
    s.seed = seed; s.furnished = {};
    if (!s.plans.length) throw new Error('no layout could be made for this brief under this roof');
    return { layouts: s.plans.map((_, i) => layoutFacts(s, i)).map(({ furniture, rooms, warnings, ...x }) => ({ ...x, rooms, warnings: warnings.slice(0, 4) })) };
  },
  furnish_layout(s, args) {
    const i = Number(args?.option) - 1;
    if (!s.plans[i]) throw new Error(s.plans.length ? `option must be 1 to ${s.plans.length}` : 'call generate_layouts first');
    const f = furnishPlan(s.room, s.plans[i], { seed: s.seed });
    s.furnished[i] = { ...f, ...fitProblems(s.room, s.plans[i], f.items) };
    const { placed, total, byRoom, passed, problems } = s.furnished[i];
    return { option: i + 1, placed, total, passedFitCheck: passed, problems, byRoom: Object.fromEntries(Object.entries(byRoom).map(([id, v]) => [`${id} (${typeOf(s.plans[i].rooms.find((r) => r.id === id)?.type).label})`, v])) };
  },
};

/** Run one tool. Never throws: a wrong call comes back as { error } so the model can correct itself. */
export function runTool(session, name, args) {
  if (!Object.hasOwn(RUN, name)) return { error: `unknown tool "${name}". The tools are: ${Object.keys(RUN).join(', ')}, finish` };
  try { return RUN[name](session, args || {}); } catch (e) { return { error: e.message }; }
}
