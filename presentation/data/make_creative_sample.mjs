// The data of the creative-solutions deck, from the app's own code: one roof, its first plan, the repair step by step, the storage and the mezzanine in it. Nothing is typed in by hand.
// node presentation/data/make_creative_sample.mjs      writes presentation/data/creative_sample.json
// With Qwen set in server/.env Qwen makes the repair, otherwise the built-in search: the file says which.
import fs from 'node:fs';
import { DEFAULT_ROOM, dormerRect, stairRect } from '../../shared/engine.js';
import { resolveDormer } from '../../shared/params.js';
import { parseBriefText } from '../../shared/briefText.js';
import { createSession, runTool } from '../../shared/pitchwiseTools.js';
import { neufertSpace } from '../../shared/creativeSolutions.js';
import { sceneOf } from '../../shared/planScene.js';
import { closeRepair, dinoEyes, nextQuestion, openRepair, takeReply } from '../../server/selfRepair.js';

try { process.loadEnvFile('server/.env'); } catch { /* no model */ }
const { chat, configured, modelName } = await import('../../server/ai.js');
const ASK = 'Two bedrooms, a study and a bathroom next to the main bedroom.';
const s = createSession(DEFAULT_ROOM);
runTool(s, 'plan_rooms', parseBriefText(ASK).brief); runTool(s, 'make_layouts', {}); runTool(s, 'furnish_and_watch', { option: 1 });
const frame = (plan, watch, note) => ({ note, grade: watch.grade, score: Math.round(watch.compositeScore * 100), problems: watch.compromises, rooms: plan.rooms.map((r) => ({ id: r.id, type: r.type, rect: r.rect, m2: +r.counted.toFixed(1) })) });
const look = await dinoEyes(s.room), state = await openRepair({ room: s.room, asked: s.firstBrief, seed: s.seed, plan: s.plans[0], watch: s.watches[0], items: s.furnished[0].items }, look), frames = [frame(state.cur.plan, state.cur.watch, 'first plan')];
let asked = 0;
for (let m = nextQuestion(state); m; m = nextQuestion(state)) {
  let reply = null;
  if (configured()) try { reply = await chat(m, modelName(), 60000, { temperature: 0.3, chat_template_kwargs: { enable_thinking: false } }); asked += 1; } catch (e) { console.log('no answer:', e.message); }
  await takeReply(state, reply, look);
  const kept = state.rounds.at(-1).report.find((r) => r.kept);
  if (kept) frames.push({ ...frame(state.cur.plan, state.cur.watch, kept.moves.map((x) => x.do).join(' + ')), by: kept.by, moves: kept.moves });
}
const log = closeRepair(state), { plan, watch } = state.cur, n = neufertSpace(s.room, plan, { items: watch.items });
const out = {
  ask: ASK, qwen: asked ? modelName() : null, eyes: !!look, stopped: log.stopped, unavoidable: log.unavoidable, frames,
  roof: { width: s.room.width, depth: s.room.depth, knee: s.room.kneeWall, pitch: s.room.pitch, top: s.room.maxHeight, dormers: s.room.dormers.map((d) => ({ ...resolveDormer(s.room, d), rect: dormerRect(s.room, d), side: d.side })), stair: stairRect(s.room), windows: s.room.windows },
  scene: sceneOf(s.room, plan, watch.items),
  storage: n.storage, storageM3: n.storageM3, mezzanine: n.mezzanine, mezzM2: n.mezzM2,
};
fs.writeFileSync(new URL('./creative_sample.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(frames.map((f) => `${f.note} ${f.grade} ${f.score} (${f.by || '-'})`).join('\n'), '\nstorage', n.storageM3, 'm3', n.storage.length, 'units; mezzanine', n.mezzM2, 'm2', n.mezzanine && JSON.stringify(n.mezzanine).slice(0, 700), '\nunit', JSON.stringify(n.storage[0]));
