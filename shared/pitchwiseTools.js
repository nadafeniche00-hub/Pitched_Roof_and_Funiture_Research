// pitchWise tools: what the Qwen agent is allowed to do. Intentionally kept to 4 clear, easy-to-understand steps (+ finish):
//   1. plan_rooms         record or update the requested rooms and check roof capacity
//   2. make_layouts       generate up to 3 layouts (ridge-spine / polygon-fit) ranked by the Architectural Watcher
//   3. furnish_and_watch  place furniture, auto-repair fit issues, and return the full Watcher verdict
//   4. creative_solutions find measured pitched-roof furniture, eaves storage, mezzanine, and roof-upgrade solutions
// Legacy tool names remain as internal aliases so existing tests and saved scripts stay compatible.
// Pure functions of plain data (browser, Node, tests).
import { sanitizeRoom, evaluate } from './engine.js';
import { CATALOG } from './catalog.js';
import { capacity, countedArea, generatePlans, netRect, planRoom, sanitizeBrief, typeOf, ROOM_TYPES } from './plans.js';
import { furnishPlan } from './furnish.js';
import { freeRects } from './doors.js';
import { roofOptions } from './roofOptions.js';
import { gradeWord, rankPlansWithWatcher, watchPlan } from './watcher.js';
import { findCreativeSolutions } from './creativeSolutions.js';
import { fitOutline } from './outlineFit.js';

const r1 = (v) => Math.round(v * 10) / 10;
const countByType = (rooms) => rooms.reduce((m, r) => { if (r.type !== 'hall') m[r.type] = (m[r.type] || 0) + 1; return m; }, {});

/** The 4 clean, easy-to-understand tools exposed to the Qwen LLM (+ finish). */
export const TOOLS = {
  plan_rooms: 'args {"rooms":[{"id":"short-id","type":"' + Object.keys(ROOM_TYPES).join('|') + '","area":number}],"links":[["id-a","id-b","near|must"]]} OR for follow-ups {"resize":[...],"add":[...],"remove":[...]}. Records or updates the rooms and checks if the roof can hold them.',
  make_layouts: 'args {"seed":integer optional}. Generates up to 3 layouts under this roof (respecting any sketched boundary) and ranks them with the Architectural Watcher (grade A = everything asked for, B = works with the listed compromises, C = a room is missing, FAIL; walk-throughs, furniture fit).',
  furnish_and_watch: 'args {"option":1|2|3,"repair":boolean optional (default true)}. Furnishes that option, automatically repairs fit issues when possible, and returns the full Architectural Watcher check.',
  creative_solutions: 'args {"option":1|2|3 optional,"includeRoofOptions":boolean optional}. Finds measured creative pitched-roof furniture & storage ideas (sloped eaves wardrobes, platform beds, dormer nooks, under-stair cupboards, ridge mezzanines) and optional roof changes.',
};

export function createSession(roomIn, { seed = 1, brief = null, firstBrief = null, boundary = null } = {}) {
  const b = brief ? sanitizeBrief(brief) : null;
  const fb = firstBrief ? sanitizeBrief(firstBrief) : b;
  const fitted = fitOutline(sanitizeRoom(roomIn), boundary); // a sketched outline becomes part of the room: from here on every step measures against its walls
  return {
    room: fitted.room,
    boundary: boundary || null,
    outlineNotes: fitted.notes,
    seed,
    brief: b && b.rooms.length ? b : null,
    firstBrief: fb && fb.rooms.length ? fb : null,
    plans: [],
    watches: [],
    _watchFurn: {},
    furnished: {},
    roofSuggestions: null,
    creative: null,
  };
}

/** What differs between what was asked (the first brief) and what one layout delivers: computed, so a dropped room cannot be talked away. */
export function missingRooms(asked, plan) {
  if (!asked) return [];
  const want = countByType(asked.rooms), have = countByType(plan.rooms);
  return Object.entries(want).filter(([t, n]) => (have[t] || 0) < n).map(([t, n]) => ({ type: t, asked: n, delivered: have[t] || 0 }));
}

/** The fit check of the technical plan (the same evaluate() call) on the placed furniture. A piece that found a place can still fail it. */
export function fitProblems(roomIn, plan, items, preEval = null) {
  const room = planRoom(roomIn, plan);
  const byId = Object.fromEntries(items.map((it) => [it.id, it]));
  const swings = freeRects(plan);
  const checked = (preEval || evaluate(swings.length ? { ...room, swings } : room, items)).items;
  return {
    passed: checked.filter((c) => c.status === 'ok').length,
    problems: checked.filter((c) => c.status !== 'ok').map((c) => {
      const it = byId[c.id], r = plan.rooms.find((q) => q.id === it.spec.room);
      return { room: it.spec.room, roomType: r?.type, type: it.type, piece: CATALOG[it.type]?.label || it.type, status: c.status, issue: c.issues.map((x) => x.msg).join('; ') };
    }),
  };
}

export function layoutFacts(session, i) {
  const plan = session.plans[i], f = session.furnished[i], w = session.watches?.[i] || null;
  return {
    option: i + 1,
    score: Math.round(plan.score * 100),
    topology: plan.topology || 'slicing-tree',
    watch: w ? {
      ok: w.ok,
      grade: w.grade,
      compositeScore: Math.round(w.compositeScore * 100),
      walkthroughs: w.metrics.walkthroughs,
      furniturePassed: w.metrics.furniturePassed,
      furnitureTotal: w.metrics.furnitureTotal,
      blockers: w.blockers,
      compromises: w.compromises || [],
    } : null,
    rooms: plan.rooms.filter((r) => r.type !== 'hall').map((r) => ({ id: r.id, type: r.type, wantedM2: session.brief.rooms.find((q) => q.id === r.id)?.area ?? null, countedM2: r1(r.counted), usableShare: Math.round(r.share * 100) })),
    warnings: plan.findings.filter((x) => x.severity === 'warn').map((x) => x.msg),
    missing: missingRooms(session.firstBrief, plan),
    changes: [...(session.outlineNotes || []), ...(plan.adjusted || []), ...(session.spare ? [session.spare] : [])],
    furniture: f ? { placed: f.placed, total: f.total, byRoom: f.byRoom, passed: f.passed, problems: f.problems, seed: f.seed ?? session.seed } : null,
  };
}

const furnishAt = (room, plan, seed) => {
  const f = furnishPlan(planRoom(room, plan), plan, { seed });
  return { ...f, ...fitProblems(room, plan, f.items), seed };
};

/** The model gets one score, the one on the screen: with two it quoted the other one. */
const forModel = (w) => { if (!w) return w; const { compositeScore, ...rest } = w; return rest; }; // eslint-disable-line no-unused-vars

const isBetterFit = (a, b) => a.passed > b.passed || (a.passed === b.passed && a.placed > b.placed) || (a.passed === b.passed && a.placed === b.placed && a.problems.length < b.problems.length);

function doSetBrief(s, args) {
  const brief = sanitizeBrief(args);
  if (!brief.rooms.length) throw new Error('the brief has no rooms');
  s.brief = brief;
  s.firstBrief ||= brief;
  s.plans = []; s.watches = []; s._watchFurn = {}; s.furnished = {}; s.roofSuggestions = null; s.creative = null;
  const c = capacity(s.room, brief);
  return { recorded: brief, wantedM2WithHall: r1(c.need), usableM2UnderRoof: r1(c.have), fits: c.ok };
}

function doUpdateBrief(s, args) {
  if (!s.brief) throw new Error('no existing brief to update: call plan_rooms with rooms first');
  const rooms = s.brief.rooms.map((r) => ({ ...r }));
  let links = s.brief.links.map((l) => [...l]);
  for (const key of Array.isArray(args?.remove) ? args.remove : []) {
    const idx = rooms.findIndex((r) => r.id === key || r.type === key);
    if (idx >= 0) rooms.splice(idx, 1);
  }
  for (const patch of Array.isArray(args?.resize) ? args.resize : []) {
    if (!patch || !Number.isFinite(Number(patch.area))) continue;
    const key = patch.id || patch.type;
    const target = rooms.find((r) => r.id === key || r.type === key);
    if (target) target.area = Number(patch.area);
  }
  for (const add of Array.isArray(args?.add) ? args.add : []) {
    if (add && typeof add === 'object') rooms.push(add);
  }
  if (Array.isArray(args?.links)) links = [...links, ...args.links];
  const brief = sanitizeBrief({ rooms, links });
  if (!brief.rooms.length) throw new Error('updating left no rooms in the brief');
  s.brief = brief;
  s.firstBrief = brief;
  s.plans = []; s.watches = []; s._watchFurn = {}; s.furnished = {}; s.roofSuggestions = null; s.creative = null;
  const c = capacity(s.room, brief);
  return { recorded: brief, wantedM2WithHall: r1(c.need), usableM2UnderRoof: r1(c.have), fits: c.ok };
}

function doMakeLayouts(s, args) {
  if (!s.brief) throw new Error('call plan_rooms first');
  const seed = Number.isInteger(args?.seed) ? args.seed : s.seed;
  // Generate a wider pool so Architectural Watcher can promote up to 3 Watcher-passing options (never polluting Option 2/3 with broken walk-through layouts when valid ones exist).
  const raw = generatePlans(s.room, s.brief, { seed, keep: 8, boundary: s.boundary });
  if (!raw.length) {
    s.plans = []; s.watches = []; s._watchFurn = {}; s.furnished = {};
    throw new Error('no layout could be made for this brief under this roof');
  }
  const rankedAll = rankPlansWithWatcher(s.room, raw, { boundary: s.boundary, seed, repairAttempts: 0, asked: s.firstBrief });
  const passing = rankedAll.filter((r) => r.watch.ok);
  const ranked = (passing.length ? passing : rankedAll.slice(0, 1)).slice(0, 3);
  s.plans = ranked.map((r) => r.plan);
  s.watches = ranked.map((r) => r.watch);
  s._watchFurn = {};
  ranked.forEach(({ plan, watch }, idx) => {
    const byRoom = {};
    for (const it of watch.items) {
      const r = (byRoom[it.spec.room] ||= { placed: 0, total: 0 });
      r.total += 1;
      if (it.placed) r.placed += 1;
    }
    s._watchFurn[idx] = {
      items: watch.items,
      placed: watch.metrics.furniturePlaced,
      total: watch.metrics.furnitureTotal,
      byRoom,
      ...fitProblems(s.room, plan, watch.items, watch.evalRes),
      seed: watch.seed ?? seed,
    };
  });
  s.seed = seed; s.furnished = {};
  const c = { ...capacity(s.room, s.brief), have: countedArea(s.room, netRect(s.room, [0, 0, s.room.width, s.room.depth])).counted }; // between the outer walls
  s.spare = c.need < 0.6 * c.have ? `The roof gives ${c.have.toFixed(0)} m² of usable floor and this request needs about ${c.need.toFixed(0)} m²: there is room for more.` : null;
  return { layouts: s.plans.map((_, i) => layoutFacts(s, i)).map(({ furniture, rooms, warnings, watch, ...x }) => ({ ...x, watch: forModel(watch), rooms, warnings: warnings.slice(0, 4) })) };
}

function doFurnishAndWatch(s, args, { autoRepair = true } = {}) {
  const i = Number(args?.option ?? 1) - 1;
  if (!s.plans[i]) throw new Error(s.plans.length ? `option must be 1 to ${s.plans.length}` : 'call make_layouts first');
  const customSeed = Number.isInteger(args?.seed);
  const fseed = customSeed ? args.seed : s.seed;
  let best = (!customSeed && s._watchFurn?.[i]) ? s._watchFurn[i] : furnishAt(s.room, s.plans[i], fseed);
  const doRepair = args?.repair !== false && autoRepair;
  const attempts = Math.max(1, Math.min(12, Number.isInteger(args?.attempts) ? args.attempts : 5));
  const beforePassed = best.passed;
  if (doRepair && best.problems.length > 0) {
    for (let k = 1; k <= attempts; k++) {
      const cand = furnishAt(s.room, s.plans[i], (best.seed ?? fseed) + k * 7);
      if (isBetterFit(cand, best)) best = cand;
      if (best.problems.length === 0) break;
    }
  }
  s.furnished[i] = best;
  const w = watchPlan(s.room, s.plans[i], { items: best.items, boundary: s.boundary, seed: best.seed ?? fseed, asked: s.firstBrief });
  s.watches[i] = w;
  const { placed, total, byRoom, passed, problems, seed: usedSeed } = best;
  return {
    option: i + 1,
    seed: usedSeed ?? fseed,
    score: Math.round(s.plans[i].score * 100),
    watcher: { ok: w.ok, grade: w.grade, meaning: gradeWord(w).toLowerCase(), compromises: w.compromises, walkthroughs: w.metrics.walkthroughs, blockers: w.blockers },
    placed,
    total,
    passedFitCheck: passed,
    repairedPieces: Math.max(0, passed - beforePassed),
    problems,
    byRoom: Object.fromEntries(Object.entries(byRoom).map(([id, v]) => [`${id} (${typeOf(s.plans[i].rooms.find((r) => r.id === id)?.type).label})`, v])),
  };
}

function doCreativeSolutions(s, args) {
  const idx = Number.isInteger(Number(args?.option)) && s.plans[Number(args.option) - 1] ? Number(args.option) - 1 : 0;
  const plan = s.plans[idx] || null;
  const items = s.furnished[idx]?.items || s._watchFurn?.[idx]?.items || [];
  const cr = findCreativeSolutions(s.room, plan, items, { boundary: s.boundary });
  s.creative = cr;

  const needRoofOpts = args?.includeRoofOptions === true || (s.brief && s.watches?.[idx] && !s.watches[idx].ok);
  let roofSummary = null;
  if (needRoofOpts && s.brief) {
    const o = roofOptions(s.room, s.brief, { seed: s.seed });
    s.roofSuggestions = o;
    roofSummary = {
      baseUsableSharePct: Math.round(o.base.share * 100),
      bestOption: o.bestOption,
      options: o.options.slice(0, 4).map((x) => ({
        id: x.id, label: x.label, usableSharePct: Math.round(x.share * 100), gainSharePts: Math.round(x.dShare * 100),
      })),
    };
  }
  return {
    option: plan ? idx + 1 : null,
    eavesCabinets: cr.storage.length,
    storageM2: cr.customStorageM2,
    storageM3: cr.customStorageM3,
    // with a way up, and clear of the furniture: the area that height alone would allow is not given to the model, it advertised that one
    mezzaninePossible: cr.neufert ? !!cr.neufert.mezzanine : !!cr.mezzanine,
    bestMezzanineM2: cr.neufert ? cr.neufert.mezzM2 : cr.mezzM2,
    ...(cr.neufert ? {} : { bestDeckHeightM: cr.mezzanine ? cr.mezzanine.deckHeight : null, freeAboveM: cr.mezzanine ? cr.mezzanine.freeAbove : null, feasibleMezzanineOptions: cr.feasibleMezzanineOptions }),
    // what a person can really reach and use in this plan (Neufert): prefer these numbers
    checkedWithNeufert: cr.neufert && {
      storageM3: cr.neufert.storageM3,
      units: cr.neufert.storage.map((u) => ({ room: u.roomLabel, use: u.use, lengthM: +(u.y1 - u.y0).toFixed(2), depthM: u.depth, heightM: u.height, m3: u.m3, ...(u.replaces.length ? { replaces: u.replaces.join(' and ') } : {}), source: u.cites.join('; ') })),
      mezzanine: cr.neufert.mezzanine ? { use: cr.neufert.mezzanine.use, m2: cr.neufert.mezzM2, deckHeightM: cr.neufert.mezzanine.deckHeight, freeUnderRidgeM: cr.neufert.mezzanine.ridgeFree, wayUp: `${cr.neufert.mezzanine.wayLabel}, ${cr.neufert.mezzanine.wayWide} x ${cr.neufert.mezzanine.wayRun} m, ${cr.neufert.mezzanine.roomLabel}`, guardRailM: cr.neufert.mezzanine.guard?.height ?? null, source: cr.neufert.mezzanine.cites.join('; ') } : 'none: no deck with a way up fits this roof and plan',
    },
    solutions: cr.solutions.map((x) => ({ room: x.roomLabel, category: x.category, title: x.title, measured: x.measured, why: x.why })),
    roofOptions: roofSummary,
  };
}

const RUN = {
  // Primary 4 easy-to-understand tools
  plan_rooms(s, args) {
    const isPatch = Array.isArray(args?.resize) || Array.isArray(args?.add) || Array.isArray(args?.remove);
    if (isPatch && s.brief) return doUpdateBrief(s, args);
    return doSetBrief(s, args);
  },
  make_layouts(s, args) {
    return doMakeLayouts(s, args);
  },
  furnish_and_watch(s, args) {
    return doFurnishAndWatch(s, args, { autoRepair: true });
  },
  creative_solutions(s, args) {
    return doCreativeSolutions(s, args);
  },

  // Backwards-compatible aliases (hidden from TOOLS prompt, kept for existing tests/benchmarks)
  set_brief(s, args) { return doSetBrief(s, args); },
  update_brief(s, args) { return doUpdateBrief(s, args); },
  generate_layouts(s, args) { return doMakeLayouts(s, args); },
  furnish_layout(s, args) { return doFurnishAndWatch(s, { ...args, repair: false }, { autoRepair: false }); },
  repair_furniture(s, args) {
    const i = Number(args?.option ?? 1) - 1;
    const before = s.furnished[i]?.passed ?? s._watchFurn?.[i]?.passed ?? 0;
    const out = doFurnishAndWatch(s, { ...args, repair: true, attempts: args?.attempts ?? 8 }, { autoRepair: true });
    return {
      option: out.option,
      beforePassed: before,
      afterPassed: out.passedFitCheck,
      total: out.total,
      fixed: out.passedFitCheck - before,
      bestSeed: out.seed,
      remainingProblems: out.problems,
      watcher: out.watcher,
    };
  },
  suggest_roof_options(s) {
    if (!s.brief) throw new Error('call plan_rooms first');
    const o = roofOptions(s.room, s.brief, { seed: s.seed });
    s.roofSuggestions = o;
    return {
      baseUsableSharePct: Math.round(o.base.share * 100),
      baseScore: o.base.score != null ? Math.round(o.base.score * 100) : null,
      bestOption: o.bestOption,
      options: o.options.map((x) => ({
        id: x.id, label: x.label,
        usableSharePct: Math.round(x.share * 100),
        gainSharePts: Math.round(x.dShare * 100),
        score: x.score != null ? Math.round(x.score * 100) : null,
        gainScorePts: x.dScore != null ? Math.round(x.dScore * 100) : null,
      })),
    };
  },
  check_creative_space(s, args) { return doCreativeSolutions(s, args); },
};

/** Run one tool. Never throws: a wrong call comes back as { error } so the model can correct itself. */
export function runTool(session, name, args) {
  if (!Object.hasOwn(RUN, name)) return { error: `unknown tool "${name}". The tools are: ${Object.keys(TOOLS).join(', ')}, finish` };
  try { return RUN[name](session, args || {}); } catch (e) { return { error: e.message }; }
}
