// The data of the V2 deck: plans that made no sense, with the roof and the furniture, and what came instead. Everything is computed by the app's own code or read from stored answers; nothing is typed in by hand.
// node presentation/data/make_v2_sample.mjs      writes presentation/data/v2_sample.json (needs server/training/out/creative from the training of 15 Dec)
import fs from 'node:fs';
import readline from 'node:readline';
import { DEFAULT_ROOM, dormerRect, sanitizeRoom, stairRect } from '../../shared/engine.js';
import { resolveDormer } from '../../shared/params.js';
import { parseBriefText } from '../../shared/briefText.js';
import { generatePlans, sanitizeBrief } from '../../shared/plans.js';
import { watchPlan } from '../../shared/watcher.js';
import { createSession, runTool } from '../../shared/pitchwiseTools.js';
import { neufertSpace } from '../../shared/creativeSolutions.js';
import { checkCreativeNeufert } from '../../shared/creativeNeufert.js';
import { sceneOf } from '../../shared/planScene.js';

const roofOf = (room) => ({ width: room.width, depth: room.depth, knee: room.kneeWall, pitch: room.pitch, top: room.maxHeight, stair: stairRect(room), dormers: room.dormers.map((d) => ({ side: d.side, rect: dormerRect(room, d), height: resolveDormer(room, d).height })) });
const slim = (s) => ({ w: s.w, d: s.d, stair: s.stair, rooms: s.rooms.map(({ id, type, rect }) => ({ id, type, rect })), items: s.items.map(({ type, rot, room, rect }) => ({ type, rot, room, rect })) });

// ---- 1 floor plans: every candidate of the generator, before anything is sorted out
const typical = { ...DEFAULT_ROOM, width: 8.2, depth: 10.5, pitch: 41, kneeWall: 1.0, maxHeight: 4.6 };
const ASKS = ['Two bedrooms, a study and a bathroom next to the main bedroom.', 'Two children rooms, parents bedroom, bathroom.', 'A living room with kitchen, one bedroom and a bathroom.', 'Two offices, a meeting room and a toilet.'];
const all = [];
for (const r of [DEFAULT_ROOM, typical]) for (const ask of ASKS) for (const seed of [1, 2]) {
  const room = sanitizeRoom(r), brief = parseBriefText(ask).brief;
  for (const plan of generatePlans(room, brief, { seed, keep: 14 })) all.push({ room, ask, seed, plan, watch: watchPlan(room, plan, { seed, asked: sanitizeBrief(brief) }) });
}
const bad = all.filter((q) => !q.watch.ok), count = (re) => bad.filter((q) => q.watch.blockers.some((b) => re.test(b))).length;
const stats = { roofs: 2, requests: ASKS.length, plans: all.length, rejected: bad.length, walk: count(/walk-through/), fit: count(/fit pass rate/), nobed: count(/No bed/) };
const pick = (test) => bad.filter(test).sort((a, b) => a.watch.compositeScore - b.watch.compositeScore)[0];
const chosen = [pick((q) => q.ask === ASKS[0] && q.room.width === 8 && q.watch.metrics.walkthroughs > 0), pick((q) => q.ask === ASKS[1] && q.watch.blockers.some((b) => /No bed/.test(b))) || pick((q) => q.ask === ASKS[1])];
const floors = chosen.map((q) => {
  const s = createSession(q.room, { seed: 1 }); runTool(s, 'plan_rooms', parseBriefText(q.ask).brief); runTool(s, 'make_layouts', {}); s.plans.forEach((_, i) => runTool(s, 'furnish_and_watch', { option: i + 1 }));
  const top = s.plans.map((_, i) => i).sort((a, b) => s.watches[b].compositeScore - s.watches[a].compositeScore)[0]; // the best of the layouts it offers, after furnishing
  const plan = s.plans[top], watch = s.watches[top], items = s.furnished[top].items, n = neufertSpace(q.room, plan, { items });
  return {
    ask: q.ask, roof: roofOf(q.room),
    bad: { scene: slim(sceneOf(q.room, q.plan, q.watch.items, { storage: false })), score: Math.round(q.watch.compositeScore * 100), why: q.watch.blockers, walk: q.plan.findings.filter((f) => f.rule === 'walkthrough').map((f) => ({ room: f.room, msg: f.msg, route: q.plan.routes?.[f.room] || null })), left: q.watch.items.filter((i) => !i.placed).map((i) => ({ type: i.type, room: i.spec?.room })) },
    good: { scene: slim(sceneOf(q.room, plan, watch.items)), score: Math.round(watch.compositeScore * 100), grade: watch.grade, storage: n.storage.map(({ side, y0, y1, depth, height, m3 }) => ({ side, y0, y1, depth, height, m3 })), m3: n.storageM3, mezzanine: n.mezzanine, mezzM2: n.mezzM2, compromises: watch.compromises },
  };
});

// ---- 2 under the roof: the first answer of the untrained Qwen (plain prompt), and the answer of our trained small model for the same roof and wish
const WANT = ['c_063366', 'c_035253', 'c_072282'], OUT = new URL('../../server/training/out/creative/', import.meta.url);
const read = async (file, keep) => { const got = {}; for await (const l of readline.createInterface({ input: fs.createReadStream(new URL(file, OUT)) })) { const id = WANT.find((w) => l.slice(0, 60).includes(w)); if (id) { const d = JSON.parse(l); if (keep(d)) got[id] = d; } } return got; };
const tasks = await read('tasks.jsonl', () => true), qwen = await read('llm.jsonl', (d) => d.mode === 'plain'), ours = await read('answers_grpo_neufert.jsonl', () => true);
const roofs = WANT.map((id) => {
  const room = sanitizeRoom({ ...DEFAULT_ROOM, ...tasks[id].room }), a = qwen[id].attempts[0], b = ours[id].one, c = checkCreativeNeufert(room, b), q = checkCreativeNeufert(room, a.proposal);
  return { id, wish: tasks[id].wish, roof: roofOf(room), bad: { ...a.proposal, gate: q.gate, why: [...q.errors, ...a.reasons].filter((v, i, l) => l.indexOf(v) === i).slice(0, 6) }, good: { ...b, gate: c.gate, all: c.ok, checks: c.checks.length, m3: +c.storageM3.toFixed(1), mezzM2: +c.mezzM2.toFixed(1) } };
});
const last = JSON.parse(fs.readFileSync(new URL('llm_summary.json', OUT), 'utf8'));
fs.writeFileSync(new URL('./v2_sample.json', import.meta.url), JSON.stringify({ stats, floors, roofs, llm: last }));
console.log(stats); for (const f of floors) console.log(f.ask, '\n  bad', f.bad.score, f.bad.why.join(' | '), f.bad.walk.map((w) => w.msg).join(' '), 'left out', f.bad.left.map((l) => `${l.type}@${l.room}`).join(), '\n  good', f.good.grade, f.good.score, f.good.compromises.join(' | '), f.good.m3, 'm3', f.good.mezzM2, 'm2');
for (const r of roofs) console.log(r.id, r.roof.pitch, 'bad', r.bad.gate, r.bad.why.slice(0, 2).join(' | '), '\n   good', r.good.gate, r.good.all, r.good.m3, r.good.mezzM2); console.log(JSON.stringify(last).slice(0, 900));
