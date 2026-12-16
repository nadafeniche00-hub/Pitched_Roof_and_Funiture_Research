// Where the trained small model fails: distributions and a regression over all 9,495 test roofs, every answer judged again by the engine. Writes error_sample.json for the slide "three plots".
//   node presentation/data/make_error_sample.mjs      (needs server/training/out/creative from the training)
import fs from 'node:fs';
import readline from 'node:readline';
import { rewardCreative } from '../../shared/creativeNeufert.js';
const at = (p) => new URL(p, import.meta.url), OUT = '../../server/training/out/creative/', lod = JSON.parse(fs.readFileSync(at('../../shared/lod2Patterns.json'), 'utf8'));
const read = async (f, fn) => { for await (const l of readline.createInterface({ input: fs.createReadStream(at(f)) })) if (l) fn(JSON.parse(l)); };
const r2 = (v) => Math.round(v * 100) / 100, pitch = {}, test = new Map(), rows = []; let all = 0;
await read(`${OUT}tasks.jsonl`, (t) => { all++; pitch[t.room.pitch] = (pitch[t.room.pitch] || 0) + 1; if (t.set === 'test') test.set(t.task, t); });
await read(`${OUT}answers_grpo_neufert.jsonl`, (a) => {
  const t = test.get(a.task), r = t.room, judge = (p) => rewardCreative(r, t.wish, p, t.targets).check, e = judge(t.solution); let m = null; try { m = judge(a.one); } catch { /* not a proposal */ }
  rows.push({ ridge: Math.min(r.maxHeight, r.kneeWall + Math.tan((r.pitch * Math.PI) / 180) * (r.width / 2)), dormers: r.dormers.length, x: e.storageM3, y: m?.storageM3 || 0, ok: !!m?.ok, noDeck: e.mezzM2 > 0 && !m?.mezzM2 });
});
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length, mx = mean(rows.map((q) => q.x)), my = mean(rows.map((q) => q.y)), sxy = mean(rows.map((q) => (q.x - mx) * (q.y - my))), sxx = mean(rows.map((q) => (q.x - mx) ** 2)), syy = mean(rows.map((q) => (q.y - my) ** 2));
const bad = rows.filter((q) => !q.ok), edges = [0, 2.6, 3, 3.4, 3.8, 4.2, 5, 99], rate = (q) => ({ n: q.length, fail: r2((100 * q.filter((e) => !e.ok).length) / q.length) });
const n = Object.values(lod.gabled_pitch_hist).reduce((a, b) => a + b, 0), trained = Object.keys(pitch).map(Number), lo = Math.min(...trained), hi = Math.max(...trained);
const data = {
  roofs: all, tests: rows.length, wrong: bad.length, slope: r2(sxy / sxx), intercept: r2(my - (sxy / sxx) * mx), rSquared: r2((sxy * sxy) / (sxx * syy)),
  real: Object.entries(lod.gabled_pitch_hist).map(([k, v]) => [+k.split('-')[0], r2((100 * v) / n / 5)]), trained: trained.sort((a, b) => a - b).map((k) => [k, r2((100 * pitch[k]) / all)]), range: [lo, hi],
  outside: r2((100 * Object.entries(lod.gabled_pitch_hist).filter(([k]) => +k.split('-')[1] <= lo || +k.split('-')[0] > hi).reduce((a, [, v]) => a + v, 0)) / n), // whole 5 degree bins only, so at least this share
  onLine: bad.filter((q) => Math.abs(q.y - q.x) <= 0.5).length, offLine: rows.filter((q) => Math.abs(q.y - q.x) > 1).length, offLineWrong: bad.filter((q) => Math.abs(q.y - q.x) > 1).length, noDeck: bad.filter((q) => q.noDeck).length,
  ridge: edges.slice(1).map((b, i) => ({ from: edges[i], to: b, ...rate(rows.filter((q) => q.ridge > edges[i] && q.ridge <= b)) })), dormers: [0, 1, 2, 3].map((k) => rate(rows.filter((q) => q.dormers === k))),
  points: [...rows.filter((q) => q.ok).filter((_, i) => i % 13 === 0), ...bad].map((q) => [r2(q.x), r2(q.y), q.ok ? 1 : 0]),
};
fs.writeFileSync(at('error_sample.json'), JSON.stringify(data)); const { points, real, trained: tr, ...short } = data; console.log(JSON.stringify(short, null, 1), points.length, 'points');
