// The verifiable reward as a process: Python training (train_creative.py, grpo_qwen_creative.py) and the app are judged by the same code.
// One JSON line in, one out: { id, items: [{ room, wish, targets?, proposal? , text? }] } -> { id, rewards: [..], parts?: [..], ok?: [..] }
//   text      the raw answer of a language model; anything that is not JSON scores 0
//   mode      'sizes': only the two sizes are rewarded (volume and deck area, as drawn), the way the RLVR paper rewards total area; to measure what the Neufert checks add
//             'lara': the RLVR paper's whole reward (graph match and total size), carried over; needs each item's `solution`
//   detail    true: also the parts of the reward, the measures and the reasons
// Start it with several processes when training: node has one thread each.
import readline from 'node:readline';
import { creativeTargets, rewardCreative } from '../../shared/creativeNeufert.js';
import { dormerRect, sanitizeRoom } from '../../shared/engine.js';
import { creativePrompt, parseProposal, SYSTEM } from './creative_task.mjs';

const sizesOnly = (c, t) => {
  if (!c.gate) return 0;
  const m3 = c.storage.reduce((a, q) => a + q.m3, 0), m2 = c.mezzanine?.m2 || 0;
  return +((Math.min(1, m3 / t.storage_m3) + (t.loft ? Math.max(0, 1 - Math.abs(m2 - t.loft.area) / t.loft.area) : m2 ? 0 : 1)) / 2).toFixed(4);
};
// 'lara': the reward of the RLVR floor plan paper (Lara et al. 2026, arXiv 2605.14117, section 4.2), carried over to the attic as the published baseline.
//   0 when the geometry is impossible. The paper: unreadable JSON or overlapping rooms. Here the same gate as the two other modes, so the three differ only in what they score.
//   Otherwise the plain mean of two parts, as in the paper:
//   conn  the program as a graph against the one of the ground truth (the paper: the room graph of the real plan; here the engine's solution).
//         Nodes: the kinds of things (storage, wardrobe, bed, desk, a mezzanine for its use); edge: the mezzanine reached by a way up.
//         Intersection over union of the two sets, 1 for an exact match. The paper gives no formula, only that 1 is an exact match.
//   size  max(0, 1 - |A - A*| / A*), the paper's equation 5 for the total area, here averaged over the storage volume and, where the roof gives one, the mezzanine area.
// No reach, headroom, dormer or way-up dimensions: those are the Neufert part this project adds.
const kinds = (p) => {
  const k = new Set((Array.isArray(p?.storage) ? p.storage : []).map((s) => (s.use === 'drawers' || s.use === 'shelves' ? 'storage' : s.use)));
  if (p?.mezzanine) { k.add(`mezzanine:${p.mezzanine.use}`); if (p.mezzanine.access) k.add('way up'); }
  return k;
};
const lara = (c, t, p, truth) => {
  if (!c.gate) return 0;
  const want = kinds(truth), got = kinds(p), conn = [...want].filter((k) => got.has(k)).length / Math.max(1, new Set([...want, ...got]).size);
  const err = (x, x0) => Math.max(0, 1 - Math.abs(x - x0) / x0), sizes = [err(c.storageM3, t.storage_m3), ...(t.loft ? [err(c.mezzM2, t.loft.area)] : [])];
  return +((conn + sizes.reduce((a, v) => a + v, 0) / sizes.length) / 2).toFixed(4);
};
// 'window': the Neufert reward plus ONE NEW RULE that the engine's solver does not know, for the experiment "a new rule costs a check, not a new solver":
//   where the roof has dormers, the eaves in front of at least one of them stay free of storage, so that window can be reached, opened and climbed through.
//   Our rule for the experiment, not a quotation of a building code (the LBO asks for a reachable rescue window in some cases: check it). The new check counts like a Neufert check.
const windowFree = (roomIn, p) => {
  const room = sanitizeRoom(roomIn), units = Array.isArray(p?.storage) ? p.storage : [];
  return !room.dormers.length || room.dormers.some((d) => { const r = dormerRect(room, d); return !units.some((s) => s.side === d.side && s.y0 < r[3] - 0.03 && s.y1 > r[1] + 0.03); });
};
const withWindow = (r, room, p) => {
  if (!r.check.gate) return 0;
  const c = r.check, passed = c.checks.filter((k) => k.pass).length + (windowFree(room, p) ? 1 : 0), share = passed / (c.checks.length + 1);
  return +((r.reward * 5 - r.parts.neufert + share) / 5).toFixed(4);
};
const cache = new Map();
const targetsOf = (room, wish) => { const k = JSON.stringify([room, wish]); if (!cache.has(k)) { if (cache.size > 5000) cache.clear(); cache.set(k, creativeTargets(room, wish)); } return cache.get(k); };

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let q; try { q = JSON.parse(line); } catch { process.stdout.write('{"error":"not JSON"}\n'); return; }
  if (q.prompt) { process.stdout.write(`${JSON.stringify({ id: q.id, system: SYSTEM, prompts: q.prompt.map((t) => creativePrompt(t.room, t.wish, { neufert: q.neufert !== false })) })}\n`); return; }
  const out = { id: q.id, rewards: [], parts: [], measures: [] };
  for (const it of q.items || []) {
    const p = it.text != null ? parseProposal(it.text) : it.proposal;
    const t = it.targets || targetsOf(it.room, it.wish);
    let r = null; try { r = p ? rewardCreative(it.room, it.wish, p, t) : null; } catch { r = null; } // a malformed answer must not stop the training
    out.rewards.push(!r ? 0 : q.mode === 'sizes' ? sizesOnly(r.check, t) : q.mode === 'lara' ? lara(r.check, t, p, it.solution) : q.mode === 'window' ? withWindow(r, it.room, p) : r.reward);
    if (q.detail) { const c = r?.check; out.parts.push(r?.parts || null); out.measures.push(c ? { gate: c.gate, ok: c.ok, window: windowFree(it.room, p), storageM3: c.storageM3, mezzM2: c.mezzM2, passShare: c.passShare, errors: c.errors.slice(0, 3), neufert: c.neufert.slice(0, 4), reasons: [...c.errors, ...c.neufert].slice(0, 8) } : { gate: false, ok: false, storageM3: 0, mezzM2: 0, passShare: 0, errors: ['not JSON'], neufert: [], reasons: ['the answer is not JSON'] }); }
  }
  process.stdout.write(`${JSON.stringify(out)}\n`);
});
