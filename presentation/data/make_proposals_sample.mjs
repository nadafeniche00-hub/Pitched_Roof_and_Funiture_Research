// Four proposals for the same roof, judged by the real reward (shared/creativeNeufert.js): the engine's own, and three with a typical mistake from the training data.
// node presentation/data/make_proposals_sample.mjs   writes presentation/data/proposals_sample.json
import fs from 'node:fs';
import { DEFAULT_ROOM, sanitizeRoom } from '../../shared/engine.js';
import { creativeTargets, rewardCreative, solveCreative } from '../../shared/creativeNeufert.js';
import { mulberry, spoil } from '../../server/training/creative_task.mjs';
const room = { ...sanitizeRoom(DEFAULT_ROOM) }, wish = { storage_m3: 10, hang_m: 0, bed: false, desk: false, loft: { use: 'sleep', area: 8 } }, good = solveCreative(room, wish).proposal, t = creativeTargets(room, wish);
const out = ['no way up', 'too tall for the slope', null, 'deck too low to walk under'].map((m) => { const p = m ? spoil(good, m, mulberry(3)) : good, r = rewardCreative(room, wish, p, t); return { mistake: m, proposal: p, reward: r.reward, errors: r.check.errors.slice(0, 2) }; });
fs.writeFileSync(new URL('./proposals_sample.json', import.meta.url), JSON.stringify({ room: { width: room.width, knee: room.kneeWall, pitch: room.pitch, top: room.maxHeight, depth: room.depth }, wish, proposals: out }, null, 1));
for (const o of out) console.log(o.mistake || 'good', o.reward, o.errors.join(' | ').slice(0, 200), o.proposal.storage.map((s) => `${s.side} ${s.depth}x${s.height}`).join(', '), JSON.stringify(o.proposal.mezzanine)?.slice(0, 220));
