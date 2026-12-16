// What the app's earlier rule (shared/roofOptions.js creativeSpace) proposes on the held-out creative tasks, judged with Neufert. The yardstick for train_creative.py.
// The rule knows neither wishes nor a way up, and measures from the footprint: it is moved to the inner wall faces here, otherwise every cabinet would stand inside the wall.
//   node server/training/creative_baseline.mjs   -> server/training/out/creative/baseline.json
import { readFileSync, writeFileSync } from 'node:fs';
import { sanitizeRoom } from '../../shared/engine.js';
import { creativeSpace } from '../../shared/roofOptions.js';
import { inside, rewardCreative } from '../../shared/creativeNeufert.js';

const OUT = new URL('./out/creative/', import.meta.url);
const tasks = readFileSync(new URL('tasks.jsonl', OUT), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((t) => t.set === 'test' && t.ok);
const rows = tasks.map((t) => {
  const room = sanitizeRoom(t.room), b = inside(room), old = creativeSpace(room).proposal;
  const storage = old.storage.map((s) => ({ ...s, use: s.height > 0.9 ? 'shelves' : 'drawers', y0: Math.max(s.y0, b.y0), y1: Math.min(s.y1, b.y1) }));
  const mezzanine = old.mezzanine && t.wish.loft ? { ...old.mezzanine, y1: Math.min(old.mezzanine.y1, b.y1), use: t.targets.loft?.use || t.wish.loft.use } : null;
  return { t, r: rewardCreative(room, t.wish, { storage, mezzanine }, t.targets) };
});
const mean = (f, L = rows) => +(L.reduce((a, x) => a + Number(f(x)), 0) / Math.max(1, L.length)).toFixed(4), lofts = rows.filter((x) => x.t.targets.loft);
const res = {
  what: 'earlier rule (creativeSpace), moved to the inner wall faces, judged with Neufert', tasks: rows.length, reward: mean((x) => x.r.reward), buildable: mean((x) => x.r.check.gate), allRules: mean((x) => x.r.check.ok),
  storage_m3: mean((x) => (x.r.check.gate ? x.r.check.storageM3 : 0)), mezzanine_m2: mean((x) => (x.r.check.gate ? x.r.check.mezzM2 : 0)), usableMezzanineWhereWanted: mean((x) => x.r.check.gate && x.r.check.mezzM2 > 0, lofts),
  cabinetsInFrontOfDormer: mean((x) => x.r.check.checks.some((c) => c.id === 'dormer' && !c.pass)),
};
writeFileSync(new URL('baseline.json', OUT), JSON.stringify(res, null, 2));
console.log(JSON.stringify(res, null, 2));
