// Session Mode library & test-session loader for pitchWise (inspired by Robust A4's project/session/iteration rail).
// Pure functions of plain data (browser, Node, tests).
import { sanitizeRoom } from './engine.js';
import { PRESETS } from './presets.js';
import { normalizeBoundary, evaluateSketchedSpaces } from './boundary.js';
import { creativeSpace, mezzanineOptions } from './roofOptions.js';
import { parseBriefText } from './briefText.js';
import { createSession, runTool, layoutFacts } from './pitchwiseTools.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const presetRoom = (id) => clone(PRESETS.find((p) => p.id === id)?.room || PRESETS[0].room);

/** Run deterministic engine evaluation for a test iteration so every test session loads with real measured scores & fit checks. */
export function evaluateTestIteration({ room, text, boundary = null, spaces = [], seed = 1, checkCreative = false }) {
  const cleanRoom = sanitizeRoom(room);
  if (Array.isArray(spaces) && spaces.some((s) => s.type !== 'hall')) {
    const res = evaluateSketchedSpaces(cleanRoom, spaces, { seed, boundary });
    if (res.ok) return res;
  }
  const s = createSession(cleanRoom, { seed, boundary });
  const steps = [];
  const call = (tool, args) => {
    const out = runTool(s, tool, args);
    steps.push({ by: 'rules', tool, args, ok: !out.error, error: out.error || null });
    return out;
  };
  const parsed = parseBriefText(text || '2 bedrooms, a bathroom, a study of 6 m2');
  const okBrief = !call('plan_rooms', parsed.brief).error;
  if (okBrief && !call('make_layouts', { seed }).error) {
    call('furnish_and_watch', { option: 1, repair: true, attempts: 6 });
    call('creative_solutions', { option: 1, includeRoofOptions: (s.furnished[0]?.problems?.length || 0) > 0 || checkCreative });
  } else if (checkCreative) {
    call('creative_solutions', {});
  }
  const layouts = s.plans.map((_, i) => layoutFacts(s, i));
  const chosen = layouts.length ? 1 : null;
  const chosenF = chosen ? s.furnished[0] : null;
  return {
    ok: chosen !== null,
    engine: 'session',
    model: null,
    note: 'Loaded from test session.',
    ms: 0,
    steps,
    chosen,
    seed: s.seed,
    layouts,
    plans: s.plans,
    room: s.room,
    brief: s.brief,
    furnitureItems: chosenF ? chosenF.items : null,
    roofSuggestions: s.roofSuggestions,
    creative: s.creative,
    state: s.brief ? { brief: s.brief, seed: s.seed, chosen } : null,
    briefChanged: false,
    message: null,
    unverified: [],
  };
}

/** Build a compact iteration object from a snapshot + evaluated result (matches LCA's tracklist cards). */
export function makeIteration({ id, name, room, text, boundary = null, spaces = [], out = null, isLikely = false, savedAt = 'preset', seed = 1, checkCreative = false }) {
  const res = out || evaluateTestIteration({ room, text, boundary, spaces, seed, checkCreative });
  const chosenIdx = Math.max(0, (res?.chosen || 1) - 1);
  const lay = res?.layouts?.[chosenIdx] || null;
  const f = lay?.furniture || { passed: 0, total: 0, problems: [] };
  const score = lay ? lay.score : 0;
  const grade = lay?.watch?.grade || null;
  const passRate = f.total ? f.passed / f.total : 1;
  const isFailed = !res?.ok || (f.total > 0 && passRate < 0.5) || (lay?.missing?.length || 0) > 0 || grade === 'FAIL';
  return {
    id,
    name,
    isLikely,
    isFailed,
    grade,
    savedAt,
    score,
    passed: f.passed,
    total: f.total,
    problems: f.problems?.length || 0,
    mezzM2: (res?.creative?.neufert || res?.creative)?.mezzM2 || 0,
    snapshot: {
      room: sanitizeRoom(room),
      text: text || '',
      boundary: boundary ? clone(boundary) : null,
      spaces: clone(spaces || []),
      seed,
      out: res,
    },
  };
}

/** Default library of projects, sessions, and pre-built test iterations ready on launch. */
export function buildInitialSessionLibrary() {
  const lBoundary = normalizeBoundary([
    { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 7 }, { x: 7, y: 7 }, { x: 7, y: 12 }, { x: 0, y: 12 },
  ]);
  const lRoom = sanitizeRoom({
    width: 10, depth: 12, kneeWall: 1.0, pitch: 45, maxHeight: 5.5,
    dormers: [{ side: 'left', center: 5.5 }],
    stair: { x: 4.55, y: 0.2, w: 0.9, d: 2.0 },
  });
  const lSpaces = [
    { id: 'hall', type: 'hall', x: 4, y: 0, w: 2, d: 7 },
    { id: 'bedroom1', type: 'bedroom', x: 0, y: 0, w: 4, d: 7 },
    { id: 'kitchen1', type: 'kitchen', x: 6, y: 0, w: 4, d: 4 },
    { id: 'bath1', type: 'bath', x: 6, y: 4, w: 4, d: 3 },
    { id: 'living1', type: 'living', x: 0, y: 7, w: 7, d: 5 },
  ];
  const steepRoom = sanitizeRoom({ width: 8.5, depth: 10.5, kneeWall: 1.0, pitch: 48, maxHeight: 6.0, dormers: [{ side: 'right', center: 5.0 }] });

  return {
    projects: [
      {
        id: 'proj_detmold',
        name: 'Detmold Test Suite',
        meta: '4 scenarios · LoD2 roofs',
        color: '#2f7d4f',
        sessions: [
          {
            id: 'sess_core',
            name: 'Core Scenarios',
            iterations: [
              makeIteration({
                id: 'it_median_base',
                name: 'Detmold Median (41°)',
                room: presetRoom('median'),
                text: 'Two bedrooms, a bathroom next to the main bedroom, and a small study of 6 m2.',
                isLikely: true,
              }),
              makeIteration({
                id: 'it_lshape_50cm',
                name: 'L-Shape 50 cm + Spaces',
                room: lRoom,
                text: '1 bedroom, one common space with american kitchen and one bathroom',
                boundary: lBoundary,
                spaces: lSpaces,
              }),
              makeIteration({
                id: 'it_steep_mezz',
                name: 'Steep 48° + Mezzanine',
                room: steepRoom,
                text: 'One bedroom 14 m2, living room 18 m2, kitchen 8 m2, bathroom 5 m2.',
                checkCreative: true,
              }),
              makeIteration({
                id: 'it_shallow_fail',
                name: 'Shallow 28° (Roof Limit)',
                room: presetRoom('shallow'),
                text: 'One bedroom 10 m2 and a bathroom 4 m2.',
              }),
            ],
          },
          {
            id: 'sess_bench',
            name: 'Benchmark (DE / EN)',
            iterations: [
              makeIteration({
                id: 'it_b02_de',
                name: 'b02 · DE 2 Schlafzimmer',
                room: presetRoom('median'),
                text: 'Zwei Schlafzimmer, ein Bad neben dem Schlafzimmer und ein Arbeitszimmer 7 qm.',
                isLikely: true,
              }),
              makeIteration({
                id: 'it_b07_de',
                name: 'b07 · DE Wohnen + Küche',
                room: presetRoom('typical'),
                text: 'Wohnzimmer 18 qm, Küche 8 qm, Schlafzimmer 12 qm, Bad 5 qm.',
              }),
              makeIteration({
                id: 'it_b11_gen',
                name: 'b11 · Generous 45° Dormers',
                room: presetRoom('generous'),
                text: 'One bedroom 12 m2, a bathroom 5 m2, and a study 7 m2.',
              }),
            ],
          },
        ],
      },
      {
        id: 'proj_custom',
        name: 'Custom Workspace',
        meta: 'Saved sketches & runs',
        color: '#3f6fb5',
        sessions: [
          {
            id: 'sess_custom_1',
            name: 'My Session 1',
            iterations: [
              makeIteration({
                id: 'it_custom_start',
                name: 'Default 45° Attic',
                room: presetRoom('generous'),
                text: 'One bedroom 12 m2, a bathroom 5 m2, and a study 7 m2.',
                isLikely: true,
              }),
            ],
          },
        ],
      },
    ],
  };
}

/**
 * Parse an uploaded or server-provided test session JSON into a normalized session object { id, name, iterations }.
 * Accepts:
 *  1. Exported pitchWise session JSON: { name, iterations: [...] }
 *  2. Recorded Qwen run JSON (presentation/data/pitchwise_run.json): { request, room, plans, layouts, ... }
 *  3. Benchmark JSON (server/eval/agent_bench_results.json): { rows: [{ id, roof, text, ... }] }
 *  4. Single test case JSON: { name?, room, text, boundary?, spaces? }
 */
export function parseSessionJson(raw, fallbackName = 'Imported Test Session') {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!data || typeof data !== 'object') throw new Error('JSON must be an object');
  const stamp = Date.now();

  // 1. Exported pitchWise session with iterations array
  if (Array.isArray(data.iterations) && data.iterations.length) {
    const iterations = data.iterations.map((it, idx) => {
      const snap = it.snapshot || it;
      return makeIteration({
        id: it.id || `imp_${stamp}_${idx}`,
        name: it.name || `Case ${idx + 1}`,
        room: snap.room || presetRoom('median'),
        text: snap.text || snap.request || '',
        boundary: snap.boundary || null,
        spaces: snap.spaces || [],
        out: snap.out || null,
        isLikely: idx === 0 ? true : !!it.isLikely,
        savedAt: it.savedAt || 'imported',
        seed: snap.seed ?? 1,
      });
    });
    return { id: `sess_imp_${stamp}`, name: String(data.name || fallbackName).slice(0, 40), iterations };
  }

  // 2. Recorded Qwen run JSON (pitchwise_run.json)
  if (data.room && Array.isArray(data.plans) && Array.isArray(data.layouts)) {
    return {
      id: `sess_run_${stamp}`,
      name: String(data.name || `Qwen Run (${data.model || 'recorded'})`).slice(0, 40),
      iterations: [
        makeIteration({
          id: `imp_run_${stamp}`,
          name: `${data.model || 'Agent'} · ${data.request ? data.request.slice(0, 26) : 'Recorded run'}`,
          room: data.room,
          text: data.request || '',
          out: data,
          isLikely: true,
          savedAt: data.at ? String(data.at).slice(0, 10) : 'recorded',
        }),
      ],
    };
  }

  // 3. Benchmark file (agent_bench_results.json)
  if (Array.isArray(data.rows) && data.rows.length && data.rows[0]?.text) {
    const rows = data.rows.slice(0, 8);
    return {
      id: `sess_bench_${stamp}`,
      name: String(data.name || `Bench (${rows.length} cases)`).slice(0, 40),
      iterations: rows.map((r, idx) =>
        makeIteration({
          id: `imp_${r.id || idx}_${stamp}`,
          name: `${r.id || `b${idx + 1}`} · ${r.roof || 'median'}`,
          room: presetRoom(r.roof || 'median'),
          text: r.text,
          isLikely: idx === 0,
          savedAt: 'bench',
        }),
      ),
    };
  }

  // 4. Single test case JSON
  if (data.room || data.text || data.request) {
    return {
      id: `sess_case_${stamp}`,
      name: String(data.name || fallbackName).slice(0, 40),
      iterations: [
        makeIteration({
          id: `imp_case_${stamp}`,
          name: String(data.name || 'Imported Case').slice(0, 36),
          room: data.room || presetRoom('median'),
          text: data.text || data.request || '',
          boundary: data.boundary || null,
          spaces: data.spaces || [],
          isLikely: true,
          savedAt: 'imported',
        }),
      ],
    };
  }

  throw new Error('Unrecognized session JSON format (expected iterations, room/plans, bench rows, or a room/text case).');
}
