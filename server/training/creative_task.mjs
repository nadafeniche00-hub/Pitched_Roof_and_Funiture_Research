// The creative-space task for training: roofs, household wishes, the prompt, wrong answers that look plausible, and short questions on Neufert dimensions with measured answers.
// Used by generate_creative.mjs (data), creative_llm_check.mjs (Qwen as it comes) and reward_server.mjs (GRPO). Everything that judges is in shared/creativeNeufert.js.
import { readFileSync } from 'node:fs';
import { DEFAULT_ROOM, roofHeight, sanitizeRoom } from '../../shared/engine.js';
import { LOFT_USES, PROJECT, checkCreativeNeufert, inside } from '../../shared/creativeNeufert.js';
import { ACCESS, BED, BODY, STORE, WORK, cite, neufertCreativeText, postureFor } from '../../shared/neufert.js';

const LOD2 = JSON.parse(readFileSync(new URL('../../shared/lod2Patterns.json', import.meta.url), 'utf8'));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r2 = (v) => Math.round(v * 100) / 100;

export function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A roof and a household. Roofs follow the measured Detmold roofs (LoD2 percentiles), like generate_variants_v2.mjs. */
export function makeCreativeTask(index, seed) {
  const rng = mulberry(seed * 1000003 + index * 7919 + 29);
  const uni = (a, b) => a + (b - a) * rng(), pick = (xs) => xs[Math.floor(rng() * xs.length)];
  const draw = (t) => {
    const P = [[0.1, t.p10], [0.25, t.p25], [0.5, t.median], [0.75, t.p75], [0.9, t.p90]], u = uni(0.03, 0.97);
    let k = P.findIndex(([q]) => u <= q); if (k < 0) k = P.length - 1; if (k === 0) k = 1;
    const [q0, v0] = P[k - 1], [q1, v1] = P[k];
    return v0 + ((u - q0) / (q1 - q0)) * (v1 - v0);
  };
  const pitch = Math.round(clamp(draw(LOD2.gabled_pitch), 24, 58)), width = +clamp(draw(LOD2.gabled_span_m) - 0.8, 5.2, 10.2).toFixed(1), depth = +clamp(draw(LOD2.gabled_length_m) - 0.8, 5.5, 13).toFixed(1);
  const kneeWall = +uni(0.5, 1.6).toFixed(2), ridge = kneeWall + (width / 2) * Math.tan((pitch * Math.PI) / 180);
  const dormers = Array.from({ length: Math.floor(rng() * 3) + (pitch < 36 ? 1 : 0) }, () => ({ side: pick(['left', 'right']), center: +uni(1.5, depth - 1.5).toFixed(1) }));
  const full = sanitizeRoom({ ...DEFAULT_ROOM, width, depth, kneeWall, pitch, maxHeight: +clamp(ridge + 0.1, 2.5, 6).toFixed(1), dormers, stair: { x: +clamp(width / 2 - 0.45 + uni(-0.8, 0.8), 0.4, width - 1.3).toFixed(2), y: 0, w: 0.9, d: 2.2 } });
  const room = { width: full.width, depth: full.depth, kneeWall: full.kneeWall, pitch: full.pitch, maxHeight: full.maxHeight, dormers: full.dormers, stair: full.stair };
  const wish = {
    storage_m3: +uni(1.5, 9).toFixed(1),
    hang_m: rng() < 0.45 ? pick([1, 1.5, 2, 2.5]) : 0,
    bed: rng() < 0.3, desk: rng() < 0.35,
    loft: rng() < 0.85 ? { use: pick(LOFT_USES), area: Math.round(uni(4, 12)) } : null,
  };
  const u = rng();
  return { room, wish, set: u < 0.8 ? 'train' : u < 0.9 ? 'val' : 'test' };
}

export const SYSTEM = 'You are the planning assistant of an attic design tool. Answer with JSON only, no text around it. Numbers are metres.';
const ridgeOf = (r) => Math.min(r.maxHeight, r.kneeWall + (r.width / 2) * Math.tan((r.pitch * Math.PI) / 180));

/** The task as text. neufert: with the dimensions in the prompt, or only the geometry rules the project used before. */
export function creativePrompt(room, wish, { neufert = true } = {}) {
  const b = inside(room), slope = Math.tan((room.pitch * Math.PI) / 180), wants = [`about ${wish.storage_m3} m3 of storage in the low eaves`];
  if (wish.hang_m) wants.push(`${wish.hang_m} m of hanging clothes`);
  if (wish.bed) wants.push('a bed built into the eaves');
  if (wish.desk) wants.push('a desk under the slope or in a dormer');
  wants.push(wish.loft ? `a mezzanine under the ridge for ${{ storage: 'storage', sleep: 'sleeping', work: 'working' }[wish.loft.use]}, about ${wish.loft.area} m2` : 'no mezzanine');
  return [
    `Attic ${room.width} x ${room.depth} m (x across the slope, y along the ridge). Pitch ${room.pitch} degrees. The roof is ${room.kneeWall} m high at x = 0 and x = ${room.width} and rises ${slope.toFixed(2)} m per metre to ${ridgeOf(room).toFixed(2)} m at the ridge, x = ${r2(room.width / 2)}.`,
    `Inner faces of the walls: x ${r2(b.x0)} to ${r2(b.x1)}, y ${r2(b.y0)} to ${r2(b.y1)}. Stair opening: x ${room.stair.x} to ${r2(room.stair.x + room.stair.w)}, y ${room.stair.y} to ${r2(room.stair.y + room.stair.d)}. Dormers (1.5 m wide): ${room.dormers.length ? room.dormers.map((d) => `${d.side} at y ${d.center}`).join(', ') : 'none'}.`,
    `The household wants: ${wants.join('; ')}. If the roof is too low for the wanted use of the mezzanine, take the next lower use (work, sleep, storage) or null.`,
    'Storage units stand against the side walls; depth is measured from the inner face, the front edge must be under the roof. Nothing may stand on the stair opening or on something else. The mezzanine is centred on the ridge, deckHeight is the top of its 0.2 m thick deck, 2 m stay clear below. Its way up lies outside the deck and touches its edge, with 0.65 m of free floor before the first step.',
    ...(neufert ? [neufertCreativeText()] : ['A unit is 0.3 to 0.9 m deep and at least 0.6 m long. At least 1.0 m must stay free above the deck of the mezzanine along both long edges.']),
    'Answer with JSON only: {"storage":[{"use":"drawers|shelves|wardrobe|bed|desk","side":"left|right","y0":..,"y1":..,"depth":..,"height":..}],"mezzanine":{"use":"storage|sleep|work","x0":..,"x1":..,"y0":..,"y1":..,"deckHeight":..,"access":{"type":"stair|alternating|steep|ladder","x0":..,"x1":..,"y0":..,"y1":..}} or null}',
  ].join('\n');
}

export function parseProposal(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { const p = JSON.parse(m[0]); return p && typeof p === 'object' && !Array.isArray(p) ? p : null; } catch { return null; }
}

const copy = (p) => JSON.parse(JSON.stringify(p));
/** Mistakes a designer who forgets the slope makes. Each changes one thing in a good proposal; the checker then says what is wrong with it. */
export const MISTAKES = {
  'too tall for the slope': (p, rng) => { const s = p.storage[Math.floor(rng() * p.storage.length)]; if (!s) return null; s.height = r2(Math.min(2, s.height + 0.35)); return p; },
  'too deep to reach': (p, rng) => { const s = p.storage.filter((q) => q.use === 'shelves' || q.use === 'drawers')[0]; if (!s) return null; s.depth = r2(s.depth + 0.4 + 0.2 * rng()); return p; },
  'clothes under the low edge': (p) => { const s = p.storage.find((q) => q.use === 'drawers' || q.use === 'shelves'); if (!s) return null; s.use = 'wardrobe'; s.depth = 0.6; return p; },
  'no way up': (p) => { if (!p.mezzanine) return null; delete p.mezzanine.access; return p; },
  'flight too short': (p) => { const a = p.mezzanine?.access; if (!a) return null; const len = a.y1 - a.y0; if (Math.abs(a.y1 - p.mezzanine.y0) < 0.06) a.y0 = r2(a.y1 - len * 0.5); else a.y1 = r2(a.y0 + len * 0.5); return p; },
  'deck too wide to crawl': (p, rng) => { const m = p.mezzanine; if (!m) return null; const d = 0.3 + 0.3 * rng(); m.x0 = r2(m.x0 - d); m.x1 = r2(m.x1 + d); return p; },
  'deck too low to walk under': (p) => { if (!p.mezzanine) return null; p.mezzanine.deckHeight = 1.9; return p; },
  'mezzanine left out': (p) => { if (!p.mezzanine) return null; p.mezzanine = null; return p; },
  'eaves left empty': (p) => { if (p.storage.length < 2) return null; p.storage = p.storage.slice(0, 1); return p; },
};
export function spoil(proposal, name, rng) { const p = MISTAKES[name](copy(proposal), rng); return p; }

/**
 * Short questions about one roof, answered by measuring, with the page the dimension comes from. They carry the book into the language model as facts applied to a slope, in our own words: no text of the book.
 */
export function factQuestion(roomIn, rng) {
  const room = sanitizeRoom({ ...roomIn, dormers: [], stair: null }), uni = (a, b, s = 0.05) => r2(Math.round((a + (b - a) * rng()) / s) * s), W = room.width, y0 = r2(room.depth / 2 - 1), roof = `Attic ${W} m wide, pitch ${room.pitch} degrees, knee wall ${room.kneeWall} m, outer wall 0.365 m thick.`;
  const kind = ['cabinet', 'cabinet', 'hanging', 'bed', 'loft', 'loft', 'access'][Math.floor(rng() * 7)];
  const yes = (c, ids) => c.checks.filter((x) => ids.includes(x.id)), answer = (o) => ({ role: 'assistant', content: JSON.stringify(o) }), q = (text) => ({ role: 'user', content: `${roof} ${text} Answer with JSON only.` });
  if (kind === 'cabinet') {
    const height = uni(0.4, 1.6), depth = uni(0.35, 0.8), front = roofHeight(room, 0.365 + depth, y0), w = postureFor(height), has = roofHeight(room, 0.365 + depth + w.gap, y0), fits = front >= height;
    return { kind, messages: [q(`A cabinet in the eaves is ${depth} m deep (from the inner face) and ${height} m high. Does it fit under the roof, and in which posture can a person use it? {"fits":..,"usable":..,"posture":"..","headNeeds_m":..,"headHas_m":..,"source":".."}`), answer({ fits, usable: fits && has >= w.head - 0.02, posture: w.label, headNeeds_m: w.head, headHas_m: r2(has), source: cite(w) })] };
  }
  if (kind === 'hanging') {
    const depth = uni(0.6, 1.0), back = roofHeight(room, 0.365 + depth - STORE.hangingDepth.v, y0);
    return { kind, messages: [q(`Can clothes hang in an eaves wardrobe ${depth} m deep, hanging row at the front? {"hangs":..,"needs_m":..,"has_m":..,"source":".."}`), answer({ hangs: back >= STORE.hangingHeight.v - 0.02, needs_m: STORE.hangingHeight.v, has_m: r2(back), source: cite(STORE.hangingHeight) })] };
  }
  if (kind === 'bed') {
    const height = uni(0.35, 0.6), c = checkCreativeNeufert(room, { storage: [{ use: 'bed', side: 'left', y0, y1: y0 + 2, depth: 0.9, height }], mezzanine: null }), sit = yes(c, ['bed-sit'])[0], lie = yes(c, ['bed-lie'])[0];
    if (!sit || !lie) return null;
    return { kind, messages: [q(`A bed 0.90 x 2.00 m stands along the eaves, top of the mattress at ${height} m. Can one sit up in its middle, and lie at the wall? {"sitUp":..,"sitHas_m":..,"sitNeeds_m":..,"lie":..,"lieHas_m":..,"lieNeeds_m":..,"source":".."}`), answer({ sitUp: sit.pass, sitHas_m: sit.got, sitNeeds_m: BODY.sittingMattress.v, lie: lie.pass, lieHas_m: lie.got, lieNeeds_m: BODY.lying.v, source: `${cite(BODY.sittingMattress)}, ${cite(BODY.lying)}` })] };
  }
  const ridge = roofHeight(room, W / 2, y0), deck = uni(2.2, 2.8, 0.1), free = r2(ridge - deck);
  if (kind === 'loft') {
    const half = roofHeight(room, W / 2 - 0.4375, y0) - deck, use = half >= BODY.sittingChair.v ? 'work' : free >= BED.mattress.v + BODY.sittingMattress.v ? 'sleep' : free >= BODY.kneeling.v ? 'storage' : 'none';
    const t = Math.tan((room.pitch * Math.PI) / 180), width = use === 'none' ? 0 : Math.max(0, r2(2 * (W / 2 - (deck + BODY.crawling.v - room.kneeWall) / t)));
    if (use !== 'none' && width < PROJECT.minDeckWidth) return null;
    return { kind, messages: [q(`A mezzanine deck is planned ${deck} m above the floor under the ridge. What is it good for, and how wide can it be so that one can still crawl at its edges? {"use":"work|sleep|storage|none","ridgeFree_m":..,"maxWidth_m":..,"source":".."}`), answer({ use, ridgeFree_m: free, maxWidth_m: Math.min(width, r2(W - 0.73)), source: `${cite(BODY.crawling)}, ${cite(use === 'work' ? BODY.sittingChair : use === 'sleep' ? BODY.sittingMattress : BODY.kneeling)}` })] };
  }
  const A = Object.values(ACCESS).find((a) => free >= a.arrive);
  return { kind, messages: [q(`Which is the most comfortable way up to a mezzanine deck ${deck} m above the floor under the ridge, and how much floor does it take? {"type":"stair|alternating|steep|ladder|none","arriveFree_m":..,"arriveNeeds_m":..,"length_m":..,"width_m":..,"source":".."}`), answer(A ? { type: A.id, arriveFree_m: free, arriveNeeds_m: A.arrive, length_m: r2(A.run(deck)), width_m: A.width, source: cite(A) } : { type: 'none', arriveFree_m: free, arriveNeeds_m: BODY.kneeling.v, length_m: 0, width_m: 0, source: cite(BODY.kneeling) })] };
}
export { WORK };
