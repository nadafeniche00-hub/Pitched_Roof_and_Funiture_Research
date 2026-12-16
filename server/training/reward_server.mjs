// The verifiable reward as a process: Python training (train_creative.py, grpo_qwen_creative.py) and the app are judged by the same code.
// One JSON line in, one out: { id, items: [{ room, wish, targets?, proposal? , text? }] } -> { id, rewards: [..], parts?: [..], ok?: [..] }
//   text      the raw answer of a language model; anything that is not JSON scores 0
//   mode      'sizes': only the two sizes are rewarded (volume and deck area, as drawn), the way the RLVR paper rewards total area; to measure what the Neufert checks add
//   detail    true: also the parts of the reward, the measures and the reasons
// Start it with several processes when training: node has one thread each.
import readline from 'node:readline';
import { creativeTargets, rewardCreative } from '../../shared/creativeNeufert.js';
import { creativePrompt, parseProposal, SYSTEM } from './creative_task.mjs';

const sizesOnly = (c, t) => {
  if (!c.gate) return 0;
  const m3 = c.storage.reduce((a, q) => a + q.m3, 0), m2 = c.mezzanine?.m2 || 0;
  return +((Math.min(1, m3 / t.storage_m3) + (t.loft ? Math.max(0, 1 - Math.abs(m2 - t.loft.area) / t.loft.area) : m2 ? 0 : 1)) / 2).toFixed(4);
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
    out.rewards.push(!r ? 0 : q.mode === 'sizes' ? sizesOnly(r.check, t) : r.reward);
    if (q.detail) { const c = r?.check; out.parts.push(r?.parts || null); out.measures.push(c ? { gate: c.gate, ok: c.ok, storageM3: c.storageM3, mezzM2: c.mezzM2, passShare: c.passShare, errors: c.errors.slice(0, 3), neufert: c.neufert.slice(0, 4), reasons: [...c.errors, ...c.neufert].slice(0, 8) } : { gate: false, ok: false, storageM3: 0, mezzM2: 0, passShare: 0, errors: ['not JSON'], neufert: [], reasons: ['the answer is not JSON'] }); }
  }
  process.stdout.write(`${JSON.stringify(out)}\n`);
});
