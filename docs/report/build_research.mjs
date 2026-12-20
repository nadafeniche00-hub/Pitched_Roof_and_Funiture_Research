// pitchWise research report: the approach of the creative-space model (eaves storage and mezzanine), its four rewards, and the results of 18-20 Dec 2026 (the checker tested on 20 Dec).
//   node docs/report/build_research.mjs          writes docs/report/pitchwise-research-approach.html and pitchWise-research-approach-19Dec2026.pdf
//   node docs/report/build_research.mjs --html   only the HTML
//   node docs/report/build_research.mjs --web    the page for the claude.ai artifact: pitchwise-research-approach.web.html (no local fonts, no PDF)
// Every number is read from the result files under server/training/out (named in Appendix B) or computed here with the checker the training used (shared/creativeNeufert.js).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../..'), OUT = path.join(ROOT, 'server/training/out');
const J = (p) => JSON.parse(fs.readFileSync(path.join(OUT, p), 'utf8'));
const lines = (p) => fs.readFileSync(path.join(OUT, p), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { checkCreativeNeufert, rewardCreative, inside } = await imp('shared/creativeNeufert.js');
const { dormerRect, sanitizeRoom, roofHeight, stairRect } = await imp('shared/engine.js');

// ---------------------------------------------------------------- the three other rewards, as in server/training/reward_server.mjs (a server: it cannot be imported)
const sizesOnly = (c, t) => {
  if (!c.gate) return 0;
  const m3 = c.storage.reduce((a, q) => a + q.m3, 0), m2 = c.mezzanine?.m2 || 0;
  return +((Math.min(1, m3 / t.storage_m3) + (t.loft ? Math.max(0, 1 - Math.abs(m2 - t.loft.area) / t.loft.area) : m2 ? 0 : 1)) / 2).toFixed(4);
};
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
const windowFree = (roomIn, p) => {
  const room = sanitizeRoom(roomIn), units = Array.isArray(p?.storage) ? p.storage : [];
  return !room.dormers.length || room.dormers.some((d) => { const r = dormerRect(room, d); return !units.some((s) => s.side === d.side && s.y0 < r[3] - 0.03 && s.y1 > r[1] + 0.03); });
};

// ---------------------------------------------------------------- data
const RES = J('creative/results.json'), CMP = J('creative/compare_rewards.json'), REAL = J('creative_real/results.json'), BASE = J('creative/baseline.json'), KEY = J('review/key.json');
const QR = JSON.parse(fs.readFileSync(path.join(ROOT, 'presentation/data/qwen_result.json'), 'utf8'));
const NAMES = ['sft', 'grpo_sizes', 'grpo_lara', 'grpo_neufert', 'grpo_window'];
const LOG = Object.fromEntries(NAMES.map((n) => [n, lines(`creative/${n}_log.jsonl`)]));
const ALL = lines('creative/tasks.jsonl');
const SPLIT = Object.fromEntries(['train', 'val', 'test'].map((s) => [s, ALL.filter((t) => t.set === s && t.ok).length]));
const TEST = ALL.filter((t) => t.set === 'test' && t.ok);
ALL.length = 0;
const RL = lines('creative_rl/tasks.jsonl').length;
const ANS = (name, folder = 'creative') => Object.fromEntries(lines(`${folder}/answers_${name}.jsonl`).map((a) => [a.task, a]));
const R0 = RES.results, ENG = R0['engine (teacher, sets the targets)'], one = (n) => R0[n]['one answer'], best = (n) => R0[n]['best of 10'];
const CM = CMP.results, PAIR = CMP['roof by roof, every rule'];
const cm = (n) => CM[n === 'engine' ? 'engine (solver)' : n];

// the roofs with dormers, and how often the solver blocks all of them (the window experiment)
const withDormers = TEST.filter((t) => t.room.dormers?.length);
const solverBlocks = withDormers.filter((t) => !windowFree(t.room, t.solution)).length;

// real roofs: recount every rule and the window rule from the answers, and split them by pitch
const RT = lines('creative_real/tasks.jsonl');
const RA = Object.fromEntries(NAMES.map((n) => [n, ANS(n, 'creative_real')]));
const realRows = RT.map((t) => {
  const q = t.room, why = [q.pitch < 24 && 'flat', q.pitch > 58 && 'steep', q.width < 5.2 && 'narrow', q.width > 10.2 && 'wide', q.depth < 5.5 && 'short', q.depth > 13 && 'long'].filter(Boolean);
  const row = { task: t.task, pitch: q.pitch, why, dormers: q.dormers.length, inRange: t.inRange, engine: { ok: !!t.ok, win: windowFree(t.room, t.solution) } };
  for (const n of NAMES) { const p = RA[n][t.task]?.one, c = checkCreativeNeufert(t.room, p); row[n] = { ok: c.ok, win: windowFree(t.room, p) }; }
  return row;
});
const share = (rows, f) => (rows.length ? rows.filter(f).length / rows.length : 0);
for (const n of NAMES) {
  const mine = share(realRows, (r) => r[n].ok), theirs = REAL.results[n]['one answer'].all.allRules;
  if (Math.abs(mine - theirs) > 0.0011) console.warn(`real roofs, ${n}: recount ${mine.toFixed(4)} differs from results.json ${theirs}`);
}
if (realRows.some((r) => r.inRange !== (r.why.length === 0))) console.warn('real roofs: the inRange flag and the limits disagree');
const pitchOut = (r) => r.why.includes('flat') || r.why.includes('steep');
const CATS = [
  ['inside the training range', (r) => r.inRange],
  ['only longer than 13 m', (r) => r.why.join() === 'long'],
  ['only flatter than 24°', (r) => r.why.join() === 'flat'],
  ['wider than 10.2 m', (r) => !pitchOut(r) && r.why.includes('wide')],
  ['narrower than 5.2 m', (r) => !pitchOut(r) && r.why.includes('narrow')],
];
const FIVE = [...CATS];
CATS.push(['pitch and size outside, or over 58°', (r) => !FIVE.some(([, f]) => f(r))]);
const catRows = CATS.map(([label, f]) => ({ label, rows: realRows.filter(f) }));
if (catRows.reduce((a, c) => a + c.rows.length, 0) !== realRows.length) console.warn('real roofs: the groups do not add up');
const catShare = (i, n) => share(catRows[i].rows, (r) => r[n].ok);

// examples
const EX1 = TEST.find((t) => t.task === 'c_000008');
const SFT = ANS('sft'), WIN = ANS('grpo_window');
const EX2 = TEST.find((t) => t.task === 'c_005036'), EX2p = SFT[EX2.task].one;
const ex2 = (() => {
  const r = rewardCreative(EX2.room, EX2.wish, EX2p, EX2.targets), c = r.check;
  return { ours: r.reward, sizes: sizesOnly(c, EX2.targets), lara: lara(c, EX2.targets, EX2p, EX2.solution), failed: c.checks.filter((k) => !k.pass), parts: r.parts, solver: rewardCreative(EX2.room, EX2.wish, EX2.solution, EX2.targets).reward };
})();
const EX3 = withDormers.find((t) => !windowFree(t.room, t.solution) && t.solution.mezzanine && t.room.depth <= 10.5 && t.room.dormers.length === 1 && (() => { const p = WIN[t.task].one; return checkCreativeNeufert(t.room, p).ok && windowFree(t.room, p); })());
const EX3p = WIN[EX3.task].one;
const blocker = (t) => { const room = sanitizeRoom(t.room), r = dormerRect(room, room.dormers[0]); return (t.solution.storage.find((s) => s.side === room.dormers[0].side && s.y0 < r[3] - 0.03 && s.y1 > r[1] + 0.03) || {}).use || 'unit'; };
// the review kit
const kitCount = (src) => KEY.roofs.filter((r) => r.letters.some((l) => l.source === src && l.passesOurCheck)).length;
const KIT = { roofs: KEY.roofs.length, sources: [...new Set(KEY.roofs.flatMap((r) => r.letters.map((l) => l.source)))] };

// ---------------------------------------------------------------- the checker under planted faults (server/training/plant_faults.mjs, 20 Dec 2026)
const PF = J('creative/planted_faults.json'), PFC = PF.classes, at5 = (r) => r.sizes['0.05'];
const pfTot = (k) => PFC.reduce((a, r) => a + at5(r)[k], 0), pfPlanted = pfTot('planted'), pfNoticed = pfTot('noticed'), pfNamed = pfTot('named');
const pfTouch = PFC.find((r) => r.expect === 'touch'), pfMin = PFC.reduce((a, r) => (r.planted < a.planted ? r : a));
const DECKIDS = ['below', 'edge', 'width', 'centre', 'kneel', 'sit-up', 'sit-work', 'bed-fits', 'desk-fits'], WAYIDS = ['access', 'touch', 'run', 'wide', 'ladder-height', 'arrive', 'foot', 'landing'];
const PFG = [
  ['cabinets: geometry the gate refuses', (r) => /^gate: (overlaps|the roof|must lie|stands on the stair)/.test(r.expect)],
  ['cabinets: Neufert and project checks', (r) => !/^gate/.test(r.expect) && !DECKIDS.includes(r.expect) && !WAYIDS.includes(r.expect)],
  ['the mezzanine deck', (r) => DECKIDS.includes(r.expect) || /goes through the roof/.test(r.expect)],
  ['the way up', (r) => WAYIDS.includes(r.expect) || /under the deck/.test(r.expect)],
];
const GATENAME = { 'overlaps storage': 'gate: overlap', 'the roof is only': 'gate: through the roof', 'must lie between y': 'gate: past the gable', 'stands on the stair opening': 'gate: stair opening', 'goes through the roof': 'gate: deck in the roof', 'stands under the deck': 'gate: under the deck' };
const pfCheck = (e) => (e.startsWith('gate: ') ? GATENAME[e.slice(6)] || e : e);
const pfRel = (name) => PFC.reduce((a, r) => ({ tried: a.tried + r.relations[name].tried, v: a.v + r.relations[name].verdictChanged, d: a.d + r.relations[name].detailsChanged }), { tried: 0, v: 0, d: 0 });
const MIRROR = PF.baseRelations['mirror end-end'];
const relFaultV = Object.keys(PF.baseRelations).filter((k) => k !== 'cabinets reversed').reduce((a, k) => a + pfRel(k).v, 0);
const relFaultD = Object.keys(PF.baseRelations).filter((k) => k !== 'cabinets reversed').reduce((a, k) => a + pfRel(k).d - pfRel(k).v, 0);
const mirrorY = (room, pp) => {
  const D = room.depth, r = JSON.parse(JSON.stringify(room)), q = JSON.parse(JSON.stringify(pp));
  r.dormers = r.dormers.map((d) => ({ ...d, center: D - d.center }));
  if (r.stair) r.stair.y = D - r.stair.y - r.stair.d;
  q.storage = q.storage.map((u) => ({ ...u, y0: D - u.y1, y1: D - u.y0 }));
  for (const o of [q.mezzanine, q.mezzanine?.access]) if (o) [o.y0, o.y1] = [D - o.y1, D - o.y0];
  return [r, q];
};
const EXM = TEST.find((t) => t.task === MIRROR.examples[0].task), [EXMr, EXMp] = mirrorY(EXM.room, EXM.solution), exmC = checkCreativeNeufert(EXMr, EXMp);
const exmBad = EXMp.storage.map((u, i) => (exmC.checks.some((k) => !k.pass && k.item === `storage ${i + 1}`) ? i : -1)).filter((i) => i >= 0);
const exmFail = exmC.checks.find((k) => !k.pass), exmU0 = EXM.solution.storage[exmBad[0]], exmU1 = EXMp.storage[exmBad[0]];
const exmR = sanitizeRoom(EXMr), exmDorm = exmR.dormers.map((d) => dormerRect(exmR, d)).find((r) => r[1] < exmU1.y1 && r[3] > exmU1.y0);
const exmOut = Math.max(exmDorm[1] - exmU1.y0, exmU1.y1 - exmDorm[3]);
if (!(checkCreativeNeufert(EXM.room, EXM.solution).ok && !exmC.ok && exmOut > 0 && exmOut < 1e-12)) console.warn('the mirror example no longer shows the rounding case');
const CHECKER_AT = '4e01b2b (16 Dec 2026)';

// ---------------------------------------------------------------- drawing helpers
const C = { b: '#3f6fb5', o: '#dd8a4b', r: '#9c2f2b', ink: '#14161c', mute: '#6b7280', grey: '#8a8f98', light: '#b4b9c1', line: '#d9dce2', wall: '#efece6', lb: '#dbe5f3', lo: '#f6e3d2', lr: '#f1d6d3' };
const MONO = "'JetBrains Mono',monospace";
const FONTDIR = path.join(process.env.LOCALAPPDATA || '', 'Microsoft/Windows/Fonts');
const WEB = process.argv.includes('--web');
const FACES = WEB ? '' : [['Regular', 400], ['Bold', 700], ['ExtraBold', 800]].filter(([f]) => fs.existsSync(path.join(FONTDIR, `JetBrainsMono-${f}.ttf`)))
  .map(([f, w]) => `@font-face { font-family: 'JetBrains Mono'; font-weight: ${w}; src: url('${pathToFileURL(path.join(FONTDIR, `JetBrainsMono-${f}.ttf`)).href}') }`).join('\n');
const pc = (v, d = 1) => `${(v * 100).toFixed(d)} %`, p1 = (v) => (v * 100).toFixed(1), en = (n) => Math.round(n).toLocaleString('en-US'), f3 = (v) => +(+v).toFixed(3);
const T = (x, y, s, { size = 10, fill = C.ink, anchor = 'start', weight = 400, font = MONO, extra = '' } = {}) => `<text x="${f3(x)}" y="${f3(y)}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" ${extra}>${s}</text>`;
const R = (x, y, w, h, a = '') => `<rect x="${f3(x)}" y="${f3(y)}" width="${f3(Math.max(0, w))}" height="${f3(Math.max(0, h))}" ${a}/>`;
const L = (x1, y1, x2, y2, a = '') => `<line x1="${f3(x1)}" y1="${f3(y1)}" x2="${f3(x2)}" y2="${f3(y2)}" ${a}/>`;
const svg = (w, h, body) => `<svg viewBox="0 0 ${f3(w)} ${f3(h)}" width="100%" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const isNum = (c) => /^[\d.,−+ %/–-]+$/.test(String(c).replace(/<[^>]+>/g, '').replace(/m[²³]/g, ''));
const TABLE = (head, rows, cls = '') => `<table class="${cls}"><thead><tr>${head.map((h, i) => `<th${i && rows.every((r) => isNum(r[i]) || r[i] === '—') ? ' class="n"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.hl ? ' class="hl"' : ''}>${r.map((c, i) => `<td${i && rows.every((q) => isNum(q[i]) || q[i] === '—') ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const hl = (r) => Object.assign(r, { hl: true });

// models: one colour each, the same in every figure (validated: blue, orange, dark red pass the colour-blind checks; orange needs its labels)
const M = {
  engine: { label: 'solver (engine)', col: C.ink, dash: '' },
  sft: { label: 'stage 1 only (imitation)', col: C.light, dash: '' },
  grpo_sizes: { label: 'sizes-only reward', col: C.grey, dash: '4 3' },
  grpo_lara: { label: 'Lara et al. reward, adapted', col: C.o, dash: '' },
  grpo_neufert: { label: 'Neufert reward (ours)', col: C.b, dash: '' },
  grpo_window: { label: 'Neufert + window rule', col: C.r, dash: '' },
};
const ORDER = ['engine', 'sft', 'grpo_sizes', 'grpo_lara', 'grpo_neufert', 'grpo_window'];

// ---------------------------------------------------------------- plan and section of one attic
const USEFILL = { drawers: [C.lb, C.b], shelves: [C.lb, C.b], wardrobe: [C.lo, '#b5652a'], bed: [C.lr, C.r], desk: ['#e4e4df', '#55595f'] };
const USESHORT = { drawers: 'drawers', shelves: 'shelves', wardrobe: 'wardrobe', bed: 'bed', desk: 'desk' };
function attic(room0, p, { s = 22, cut = null, bad = [], title = '', sub = '' } = {}) {
  const room = sanitizeRoom(room0), box = inside(room), W = room.width, D = room.depth, tan = Math.tan((room.pitch * Math.PI) / 180);
  const mx = 14, top = title ? 30 : 8, X = (x) => mx + x * s, Y = (y) => top + y * s;
  let g = title ? T(mx, 13, title, { size: 10.5, weight: 700 }) + T(mx, 25, sub, { size: 8.5, fill: C.mute }) : '';
  g += R(X(0), Y(0), W * s, D * s, `fill="${C.wall}" stroke="${C.ink}" stroke-width="1.1"`);
  g += R(X(box.x0), Y(box.y0), (box.x1 - box.x0) * s, (box.y1 - box.y0) * s, `fill="#fff" stroke="${C.ink}" stroke-width=".5"`);
  for (const [h, dash] of [[1.0, '1.2 2.2'], [1.8, '5 3']]) {
    if (h <= room.kneeWall) continue;
    const x = (h - room.kneeWall) / tan;
    if (x < W / 2) for (const xx of [x, W - x]) if (xx > box.x0 && xx < box.x1) g += L(X(xx), Y(box.y0), X(xx), Y(box.y1), `stroke="${C.mute}" stroke-width=".7" stroke-dasharray="${dash}"`);
  }
  for (const d of room.dormers) { const r = dormerRect(room, d); g += R(X(r[0]), Y(r[1]), (r[2] - r[0]) * s, (r[3] - r[1]) * s, `fill="#e6eef9" stroke="${C.b}" stroke-width=".8" stroke-dasharray="3 2"`); }
  const st = stairRect(room);
  if (st) g += R(X(st[0]), Y(st[1]), (st[2] - st[0]) * s, (st[3] - st[1]) * s, `fill="#fff" stroke="${C.ink}" stroke-width=".7"`) + L(X(st[0]), Y(st[1]), X(st[2]), Y(st[3]), `stroke="${C.ink}" stroke-width=".5"`) + L(X(st[2]), Y(st[1]), X(st[0]), Y(st[3]), `stroke="${C.ink}" stroke-width=".5"`);
  const m = p?.mezzanine;
  if (m) {
    g += R(X(m.x0), Y(m.y0), (m.x1 - m.x0) * s, (m.y1 - m.y0) * s, `fill="url(#hatch)" stroke="${C.o}" stroke-width="1.3"`);
    const ly = cut != null && Math.abs(cut - (m.y0 + m.y1) / 2) < 0.8 ? m.y0 + 0.55 : (m.y0 + m.y1) / 2;
    g += T(X((m.x0 + m.x1) / 2), Y(ly) + 3, `${m.use} loft`, { size: 8, anchor: 'middle', weight: 700, fill: '#8a4d1c', extra: 'paint-order="stroke" stroke="#fff" stroke-width="3"' });
    const a = m.access;
    if (a) {
      g += R(X(a.x0), Y(a.y0), (a.x1 - a.x0) * s, (a.y1 - a.y0) * s, `fill="#fff" stroke="${C.ink}" stroke-width=".8"`);
      const along = a.y1 - a.y0 >= a.x1 - a.x0, n = Math.max(2, Math.round((along ? a.y1 - a.y0 : a.x1 - a.x0) / 0.22));
      for (let k = 1; k < n; k++) g += along ? L(X(a.x0), Y(a.y0 + ((a.y1 - a.y0) * k) / n), X(a.x1), Y(a.y0 + ((a.y1 - a.y0) * k) / n), `stroke="${C.ink}" stroke-width=".4"`) : L(X(a.x0 + ((a.x1 - a.x0) * k) / n), Y(a.y0), X(a.x0 + ((a.x1 - a.x0) * k) / n), Y(a.y1), `stroke="${C.ink}" stroke-width=".4"`);
    }
  }
  (p?.storage || []).forEach((u, i) => {
    const x0 = u.side === 'left' ? box.x0 : box.x1 - u.depth, [fill, stroke] = USEFILL[u.use] || ['#eee', C.ink], isBad = bad.includes(i);
    g += R(X(x0), Y(u.y0), u.depth * s, (u.y1 - u.y0) * s, `fill="${fill}" stroke="${isBad ? C.r : stroke}" stroke-width="${isBad ? 2 : 0.9}"`);
    if ((u.y1 - u.y0) * s > 34) { const cx = X(x0 + u.depth / 2), cy = Y((u.y0 + u.y1) / 2); g += T(cx, cy, USESHORT[u.use], { size: 7.2, anchor: 'middle', fill: '#3a3e45', extra: `transform="rotate(-90 ${f3(cx)} ${f3(cy)})" dominant-baseline="middle"` }); }
  });
  let y = Y(D) + 8;
  if (cut != null) {
    g += L(X(-0.35), Y(cut), X(W + 0.35), Y(cut), `stroke="${C.ink}" stroke-width=".8" stroke-dasharray="6 2 1.5 2"`) + T(X(W + 0.4), Y(cut) + 3, 'A', { size: 8, weight: 700 });
    // the section at y = cut, drawn below the plan at the same scale
    const H = Math.min(room.maxHeight, room.kneeWall + tan * (W / 2)), base = y + 8 + H * s, Z = (h) => base - h * s;
    const pts = []; for (let x = 0; x <= W + 1e-9; x += 0.05) pts.push(`${f3(X(x))},${f3(Z(roofHeight(room, x, cut)))}`);
    g += `<polygon points="${f3(X(0))},${f3(base)} ${pts.join(' ')} ${f3(X(W))},${f3(base)}" fill="#fff" stroke="${C.ink}" stroke-width="1.1"/>`;
    if (room.kneeWall < 1.8) { const x = (1.8 - room.kneeWall) / tan; if (x < W / 2) g += L(X(x), Z(1.8), X(W - x), Z(1.8), `stroke="${C.mute}" stroke-width=".7" stroke-dasharray="5 3"`) + T(X(W / 2), Z(1.8) - 3, '1.80 m', { size: 7, anchor: 'middle', fill: C.mute }); }
    (p?.storage || []).forEach((u, i) => {
      if (!(u.y0 < cut && u.y1 > cut)) return;
      const x0 = u.side === 'left' ? box.x0 : box.x1 - u.depth, [fill, stroke] = USEFILL[u.use] || ['#eee', C.ink], isBad = bad.includes(i);
      g += R(X(x0), Z(u.height), u.depth * s, u.height * s, `fill="${fill}" stroke="${isBad ? C.r : stroke}" stroke-width="${isBad ? 2 : 0.9}"`);
    });
    if (m && m.y0 < cut && m.y1 > cut) g += R(X(m.x0), Z(m.deckHeight), (m.x1 - m.x0) * s, 0.2 * s, `fill="url(#hatch)" stroke="${C.o}" stroke-width="1"`);
    g += L(X(-0.2), base, X(W + 0.2), base, `stroke="${C.ink}" stroke-width="1.4"`) + T(X(0), base + 11, 'section A', { size: 7.5, fill: C.mute });
    y = base + 16;
  }
  return { body: g, w: mx * 2 + W * s + 10, h: y };
}
const atticSVG = (...a) => { const r = attic(...a); return svg(r.w, r.h, r.body); };
const LEGEND = `<div class="leg"><span><i style="background:${C.lb};border-color:${C.b}"></i>drawers, shelves</span><span><i style="background:${C.lo};border-color:#b5652a"></i>wardrobe</span><span><i style="background:${C.lr};border-color:${C.r}"></i>bed</span><span><i style="background:#e4e4df;border-color:#55595f"></i>desk</span><span><i class="hatch"></i>mezzanine deck</span><span><i style="background:#e6eef9;border-color:${C.b};border-style:dashed"></i>dormer</span><span><i class="x"></i>stair opening</span><span><b class="dash"></b>1.80 m clear height</span><span><b class="dot"></b>1.00 m</span></div>`;

// ---------------------------------------------------------------- charts
function lineChart({ series, w = 360, h = 230, xs, xmax, ymin, ymax, ystep, title, ylab = '%', xlab = 'training step', refs = [] }) {
  const ml = 34, mr = 46, mt = 22, mb = 30, X = (x) => ml + (x / xmax) * (w - ml - mr), Y = (v) => mt + (1 - (v - ymin) / (ymax - ymin)) * (h - mt - mb);
  let g = T(3, 11, title, { size: 10, weight: 700 });
  for (let v = ymin; v <= ymax + 1e-9; v += ystep) g += L(ml, Y(v), w - mr, Y(v), `stroke="${C.line}" stroke-width=".6"`) + T(ml - 5, Y(v) + 3, v.toFixed(ystep < 1 ? 1 : 0), { size: 7.5, anchor: 'end', fill: C.mute });
  for (const x of xs) g += T(X(x), h - mb + 12, x, { size: 7.5, anchor: 'middle', fill: C.mute });
  g += T((ml + w - mr) / 2, h - 4, xlab, { size: 7.5, anchor: 'middle', fill: C.mute }) + T(2, mt - 6, ylab, { size: 7.5, fill: C.mute });
  for (const r of refs) g += L(ml, Y(r.v), w - mr, Y(r.v), `stroke="${C.ink}" stroke-width=".8" stroke-dasharray="1.5 2"`) + T(ml + 4, Y(r.v) - 3, r.label, { size: 7, fill: C.ink });
  const ends = [];
  for (const s of series) {
    const pts = s.pts.filter(([, v]) => v != null);
    if (pts.length < 2) continue;
    g += `<polyline points="${pts.map(([x, v]) => `${f3(X(x))},${f3(Y(v))}`).join(' ')}" fill="none" stroke="${s.col}" stroke-width="1.8" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}/>`;
    g += pts.map(([x, v]) => `<circle cx="${f3(X(x))}" cy="${f3(Y(v))}" r="2.2" fill="${s.col}" stroke="#fff" stroke-width=".8"/>`).join('');
    const [lx, lv] = pts[pts.length - 1]; ends.push({ y: Y(lv), v: lv, x: X(lx), col: s.col });
  }
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].ly = Math.max(ends[i].y, (ends[i - 1].ly ?? ends[i - 1].y) + 9);
  for (const e of ends) g += L(e.x + 5, e.ly ?? e.y, e.x + 12, e.ly ?? e.y, `stroke="${e.col}" stroke-width="2.2"`) + T(e.x + 15, (e.ly ?? e.y) + 3, e.v.toFixed(1), { size: 7.5, fill: C.ink, weight: 700 });
  return svg(w, h, g);
}
function dotPlot({ rows, min, max, step, title, w = 360, unit = '%' }) {
  const ml = 150, mr = 30, rh = 20, mt = 24, h = mt + rows.length * rh + 22, X = (v) => ml + ((v - min) / (max - min)) * (w - ml - mr);
  let g = T(3, 11, title, { size: 10, weight: 700 });
  for (let v = min; v <= max + 1e-9; v += step) g += L(X(v), mt - 4, X(v), mt + rows.length * rh, `stroke="${C.line}" stroke-width=".6"`) + T(X(v), mt + rows.length * rh + 11, v, { size: 7.5, anchor: 'middle', fill: C.mute });
  g += T((ml + w - mr) / 2, h - 2, `${unit} of test roofs (axis from ${min})`, { size: 7.5, anchor: 'middle', fill: C.mute });
  rows.forEach((r, i) => {
    const y = mt + i * rh + rh / 2;
    g += T(ml - 8, y + 3, r.label, { size: 8, anchor: 'end' }) + L(X(min), y, X(r.v), y, `stroke="${r.col}" stroke-width="1.2" ${r.dash ? `stroke-dasharray="${r.dash}"` : ''}`);
    g += `<circle cx="${f3(X(r.v))}" cy="${f3(y)}" r="4.2" fill="${r.col}" stroke="#fff" stroke-width="1.2"/>` + T(X(r.v) + 8, y + 3, r.v.toFixed(1), { size: 8, weight: 700 });
  });
  return svg(w, h, g);
}
function mcnemar(pairs, { w = 720 } = {}) {
  const ml = 260, mid = 450, mr = 120, rh = 24, mt = 30, h = mt + pairs.length * rh + 18, max = Math.max(...pairs.map((p) => Math.max(p.fixed, p.broken))), S = (v) => (v / max) * (mid - ml - 20);
  let g = T(mid - 6, 12, '◀ roofs broken', { size: 8, anchor: 'end', fill: C.r, weight: 700 }) + T(mid + 6, 12, 'roofs fixed ▶', { size: 8, fill: C.b, weight: 700 });
  g += T(w - 4, 12, 'McNemar z', { size: 8, anchor: 'end', fill: C.mute });
  pairs.forEach((p, i) => {
    const y = mt + i * rh;
    g += T(ml - 30, y + 12, p.label, { size: 8.5, anchor: 'end' });
    g += R(mid - S(p.broken), y + 3, S(p.broken), rh - 8, `fill="${C.r}" rx="1.5"`) + T(mid - S(p.broken) - 4, y + 13, p.broken, { size: 8, anchor: 'end' });
    g += R(mid, y + 3, S(p.fixed), rh - 8, `fill="${C.b}" rx="1.5"`) + T(mid + S(p.fixed) + 4, y + 13, p.fixed, { size: 8 });
    g += T(w - 4, y + 13, (p.z > 0 ? '+' : '−') + Math.abs(p.z).toFixed(2), { size: 9, anchor: 'end', weight: 700, fill: Math.abs(p.z) >= 1.96 ? C.ink : C.mute });
  });
  g += L(mid, mt - 4, mid, mt + pairs.length * rh, `stroke="${C.ink}" stroke-width="1"`);
  g += T(w - 4, h - 2, '|z| ≥ 1.96: not chance at the 5 % level', { size: 7.5, anchor: 'end', fill: C.mute });
  return svg(w, h, g);
}
function realChart({ w = 720 } = {}) {
  const models = ['sft', 'grpo_lara', 'grpo_neufert', 'grpo_window'], ml = 200, mr = 36, bh = 7, mt = 34, gh = models.length * (bh + 1.6) + 13, h = mt + catRows.length * gh + 22, X = (v) => ml + v * (w - ml - mr);
  let g = T(0, 11, 'Real roofs of Detmold: every rule kept, by what lies outside the training range', { size: 10, weight: 700 });
  g += models.map((n, i) => { const x = ml + [0, 126, 264, 376][i]; return R(x, 18, 10, 7, `fill="${M[n].col}"`) + T(x + 14, 24.5, M[n].label, { size: 7.4 }); }).join('');
  for (const v of [0, 0.25, 0.5, 0.75, 1]) g += L(X(v), mt - 3, X(v), h - 22, `stroke="${C.line}" stroke-width=".6"`) + T(X(v), h - 10, `${v * 100}`, { size: 7.5, anchor: 'middle', fill: C.mute });
  g += T(X(1), h - 1, '% of the roofs in the group (the solver: 100 % in every group)', { size: 7.3, anchor: 'end', fill: C.mute });
  catRows.forEach((c, i) => {
    const y = mt + i * gh;
    if (i) g += L(0, y - 6, w - mr, y - 6, `stroke="${C.line}" stroke-width=".5"`);
    g += T(ml - 10, y + 11, c.label, { size: 8.3, anchor: 'end', weight: i ? 400 : 700 }) + T(ml - 10, y + 22, `${c.rows.length} roofs`, { size: 7.3, anchor: 'end', fill: C.mute });
    models.forEach((n, k) => { const v = catShare(i, n), yy = y + k * (bh + 1.6); g += R(X(0), yy, X(v) - X(0), bh, `fill="${M[n].col}"`) + T(X(v) + 4, yy + 6.3, (v * 100).toFixed(1), { size: 6.8 }); });
  });
  return svg(w, h, g);
}
function pfTable() {
  const sizes = ['0.01', '0.03', '0.05', '0.1'];
  const dot = (r, z) => {
    const c = r.sizes[z];
    if (!c) return '<span class="dn">·</span>';
    const v = c.named / c.planted, miss = c.predicted ? v < 0.999 : v > 0.001;
    return `<i class="dt${v >= 0.999 ? ' on' : ''}${miss ? ' miss' : ''}"></i>${v > 0.001 && v < 0.999 ? ` ${(v * 100).toFixed(0)}` : ''}`;
  };
  const head = `<tr><th>kind of fault</th><th>expected check</th><th class="n">planted</th><th class="c">slack</th>${sizes.map((z) => `<th class="c">${Math.round(+z * 100)} cm</th>`).join('')}</tr>`;
  const body = PFG.map(([name, f]) => `<tr class="g"><td colspan="8">${name}</td></tr>` + PFC.filter(f).map((r) => `<tr><td>${r.class}</td><td>${pfCheck(r.expect)}</td><td class="n">${en(r.planted)}</td><td class="c">${r.slack ? `${Math.round(r.slack * 100)} cm` : 'none'}</td>${sizes.map((z) => `<td class="c">${dot(r, z)}</td>`).join('')}</tr>`).join('')).join('');
  return `<table class="pf"><thead>${head}</thead><tbody>${body}</tbody></table><p class="leg pfleg"><span><i class="dt on"></i> every planted fault named</span><span><i class="dt"></i> none named: inside the slack</span><span><i class="dt miss"></i> prediction failed</span><span><span class="dn">·</span> not planted at this size</span></p>`;
}
function approach() {
  const W = 720, box = (x, y, w, h, title, lines2, col = C.ink, fill = '#fff') => R(x, y, w, h, `fill="${fill}" stroke="${col}" stroke-width="1.3" rx="3"`) + T(x + 8, y + 15, title, { size: 9, weight: 700, fill: col }) + lines2.map((l, i) => T(x + 8, y + 28 + i * 11, l, { size: 7.6, fill: '#3a3e45' })).join('');
  const arrow = (x1, y1, x2, y2, col = C.ink, lab = '') => L(x1, y1, x2, y2, `stroke="${col}" stroke-width="1.2" marker-end="url(#ah)"`) + (lab ? T((x1 + x2) / 2, (y1 + y2) / 2 - 4, lab, { size: 7, anchor: 'middle', fill: C.mute }) : '');
  let g = `<defs><marker id="ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="${C.ink}"/></marker></defs>`;
  g += T(0, 10, 'DATA', { size: 8, weight: 700, fill: C.mute }) + T(0, 112, 'TRAINING', { size: 8, weight: 700, fill: C.mute }) + T(0, 254, 'TESTING', { size: 8, weight: 700, fill: C.mute });
  g += box(0, 18, 160, 62, 'Roof stock', ['NRW LoD2, Detmold:', 'pitch, span, length', 'as percentiles']);
  g += box(186, 18, 170, 62, 'Task generator', ['roof + knee wall, dormers,', 'stair + household wishes', `${en(SPLIT.train + SPLIT.val + SPLIT.test)} + ${en(RL)} tasks`]);
  g += box(382, 18, 150, 62, 'Solver (engine)', ['places units and a deck', 'until every check passes', 'deterministic, 100 %']);
  g += box(558, 18, 162, 62, 'Stage 1 targets', [`${en(SPLIT.train)} solved roofs`, 'x 2 (mirrored)', 'as token sequences']);
  g += arrow(160, 49, 184, 49) + arrow(356, 49, 380, 49) + arrow(532, 49, 556, 49);
  g += box(0, 122, 168, 74, 'Model (5.07 M)', ['transformer, 6 layers', 'reads 33 numbers +', '31-point section', 'writes ≤ 61 tokens'], C.b, '#f3f6fb');
  g += box(196, 122, 150, 74, 'Proposal', ['≤ 8 storage units', '+ mezzanine and', 'its way up', '(5 cm grid)']);
  g += box(374, 122, 168, 74, 'Checker (verifier)', ['gate: can it be built?', '30 checks, 23 on Neufert', 'dimensions (page, fig.)', 'same code as the app'], C.o, '#fcf5ef');
  g += box(570, 122, 150, 74, 'Reward 0 to 1', ['0 if not buildable,', 'else mean of 5 parts', '4 variants compared', '(section 3.6)']);
  g += arrow(168, 159, 194, 159) + arrow(346, 159, 372, 159) + arrow(542, 159, 568, 159);
  g += `<path d="M645,196 L645,216 L84,216 L84,200" fill="none" stroke="${C.b}" stroke-width="1.3" marker-end="url(#ah)"/>` + T(364, 228, 'stage 2 (GRPO): 4 proposals per roof, push towards the better ones; KL to stage 1', { size: 7.5, anchor: 'middle', fill: C.b });
  g += `<path d="M639,80 L639,100 L84,100 L84,118" fill="none" stroke="${C.ink}" stroke-width="1.1" stroke-dasharray="4 3" marker-end="url(#ah)"/>` + T(364, 95, 'stage 1 (imitation): cross-entropy on the solver\'s tokens', { size: 7.5, anchor: 'middle', fill: C.mute });
  g += box(0, 262, 230, 50, `${en(SPLIT.test)} held-out roofs`, ['synthetic, never seen in training;', 'read once, at the end']);
  g += box(245, 262, 230, 50, `${en(RT.length)} real roofs`, ['Detmold LoD2 gable dwellings;', `${realRows.filter((r) => r.inRange).length} inside, ${realRows.filter((r) => !r.inRange).length} outside the range`]);
  g += box(490, 262, 230, 50, `Blind review, ${KIT.roofs} roofs`, ['3 proposals each, letters hidden;', 'kit built, not yet sent'], C.mute);
  return svg(W, 318, g);
}

// ---------------------------------------------------------------- tokens of the example
const WORDCOL = (t) => (/^(use|side|loft|way):/.test(t) ? 'w' : /^</.test(t) ? 's' : 'n');
function tokens(p) {
  const n = (v) => (Math.round(v / 0.05) * 0.05).toFixed(2), out = [['<go>', '']];
  const m = p.mezzanine;
  if (m) {
    const a = m.access;
    out.push([`loft:${m.use}`, 'mezzanine'], [n(m.x0), 'x0'], [n(m.x1), 'x1'], [n(m.y0), 'y0'], [n(m.y1), 'y1'], [n(m.deckHeight), 'deck'], [`way:${a.type}`, 'way up'], [n(a.x0), 'x0'], [n(a.x1), 'x1'], [n(a.y0), 'y0'], [n(a.y1), 'y1']);
  } else out.push(['<no loft>', '']);
  p.storage.forEach((u, i) => out.push([`use:${u.use}`, `unit ${i + 1}`], [`side:${u.side}`, ''], [n(u.y0), 'y0'], [n(u.y1), 'y1'], [n(u.depth), 'depth'], [n(u.height), 'height']));
  out.push(['<end>', '']);
  return `<div class="toks">${out.map(([t, l]) => `<span class="tk ${WORDCOL(t)}"><b>${t.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</b><i>${l}</i></span>`).join('')}</div>`;
}

// ---------------------------------------------------------------- numbers used in the text
const evr = (n) => cm(n)['every rule'], rw = (n) => cm(n)['every rule + window'], dk = (n) => cm(n)['dormer kept free (roofs with dormers)'], ours = (n) => cm(n)['our score'], paper = (n) => cm(n)['paper reward'];
const P = (a, b) => PAIR[`${a === 'engine' ? 'engine (solver)' : a} -> ${b}`];
const realAll = (n, f = () => true) => share(realRows.filter(f), (r) => r[n].ok);
const realWin = (n, f = () => true) => share(realRows.filter(f), (r) => r[n].ok && r[n].win);
const realDorm = (n) => share(realRows.filter((r) => r.dormers), (r) => r[n].win);
const inR = (r) => r.inRange, outR = (r) => !r.inRange;
const lastLog = (n) => LOG[n][LOG[n].length - 1], at = (n, step, k) => LOG[n].find((r) => r.step === step)?.[k];
const sftBest = LOG.sft.reduce((a, r) => (r.valReward > a.valReward ? r : a));
const peak = (n, k) => LOG[n].reduce((a, r) => (r[k] > a[k] ? r : a));
const ckpt = (n) => R0[n].checkpoint;
const sec = (n) => Math.round(lastLog(n).seconds / 60);
const params = RES.parameters;

// ---------------------------------------------------------------- the page
const results = TABLE(['model (one answer each)', 'buildable', 'every rule', 'our score', 'Lara et al. reward', 'dormer kept free', 'every rule + window', 'best of 10: every rule'], [
  ['Solver (engine), the teacher', pc(ENG.buildable), pc(evr('engine')), ours('engine').toFixed(3), paper('engine').toFixed(3), pc(dk('engine')), pc(rw('engine')), '—'],
  ['Earlier hand rule (no learning)', pc(BASE.buildable), pc(BASE.allRules), BASE.reward.toFixed(3), '—', '—', '—', '—'],
  ...NAMES.map((n) => { const r = [M[n].label, pc(one(n).buildable), pc(evr(n)), ours(n).toFixed(3), paper(n).toFixed(3), pc(dk(n)), pc(rw(n)), pc(best(n).allRules)]; return n === 'grpo_neufert' || n === 'grpo_window' ? hl(r) : r; }),
], 'res');
const partsTable = TABLE(['model', 'storage', 'loft', 'wishes', 'Neufert checks', 'low floor', 'storage, m³', 'usable loft where wanted'], [
  ['Solver (engine)', ...['storage', 'loft', 'wishes', 'neufert', 'low'].map((k) => ENG.parts[k].toFixed(3)), ENG.storage_m3.toFixed(2), pc(ENG.usableMezzanineWhereWanted)],
  ...NAMES.map((n) => [M[n].label, ...['storage', 'loft', 'wishes', 'neufert', 'low'].map((k) => one(n).parts[k].toFixed(3)), one(n).storage_m3.toFixed(2), pc(one(n).usableMezzanineWhereWanted)]),
]);
const realTable = TABLE(['model', `all ${RT.length} roofs`, `inside range (${realRows.filter(inR).length})`, `outside range (${realRows.filter(outR).length})`, 'every rule + window, inside', `dormer kept free (${realRows.filter((r) => r.dormers).length} with dormers)`], [
  ['Solver (engine)', pc(share(realRows, (r) => r.engine.ok)), pc(share(realRows.filter(inR), (r) => r.engine.ok)), pc(share(realRows.filter(outR), (r) => r.engine.ok)), pc(share(realRows.filter(inR), (r) => r.engine.ok && r.engine.win)), pc(realDorm('engine'))],
  ...NAMES.map((n) => { const r = [M[n].label, pc(realAll(n)), pc(realAll(n, inR)), pc(realAll(n, outR)), pc(realWin(n, inR)), pc(realDorm(n))]; return n === 'grpo_neufert' || n === 'grpo_window' ? hl(r) : r; }),
], 'real');
const PAIRS = [
  ['stage 1 → sizes-only', 'sft', 'grpo_sizes'], ['stage 1 → Lara et al.', 'sft', 'grpo_lara'], ['stage 1 → Neufert (ours)', 'sft', 'grpo_neufert'], ['stage 1 → Neufert + window', 'sft', 'grpo_window'],
  ['sizes-only → Lara et al.', 'grpo_sizes', 'grpo_lara'], ['Lara et al. → Neufert (ours)', 'grpo_lara', 'grpo_neufert'], ['Neufert → Neufert + window', 'grpo_neufert', 'grpo_window'],
].map(([label, a, b]) => ({ label, fixed: P(a, b).fixed, broken: P(a, b).broken, z: P(a, b).mcnemar_z }));
const realPair = (a, b) => REAL['roof by roof, every rule'][`${a} -> ${b}`];

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>pitchWise: verifiable Neufert rewards for the space under a pitched roof</title>
<meta name="claude:search" content="A research report on training a small planner that proposes eaves storage and a mezzanine under a pitched roof, rewarded by a checker built from architectural dimension standards. Readers scroll through the method, equations, plan and section drawings, training curves, result tables and paired comparisons on synthetic and real roofs. It reads like a printed technical paper: white page, serif text, monospace headings.">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:ital,wght@0,400;0,600;0,700;1,400&family=IBM+Plex+Serif:ital,wght@0,400;0,600;1,400&family=JetBrains+Mono:wght@400;700;800&display=swap" rel="stylesheet">
<style>
${FACES}
@page { size: A4; margin: 17mm 17mm 18mm;
  @bottom-left { content: "pitchWise · research report · 20 Dec 2026"; font: 7.5pt ${MONO}; color: #8a919d; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 7.5pt ${MONO}; color: #8a919d; } }
@page :first { @bottom-left { content: none } @bottom-right { content: none } }
* { box-sizing: border-box }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact }

body { margin: 0; font: 9.6pt/1.52 'IBM Plex Serif', Georgia, serif; color: ${C.ink}; text-align: justify; hyphens: auto }
h1 { font: 800 26pt/1.06 ${MONO}; margin: 0 0 10pt; letter-spacing: -.01em; text-align: left }
h2 { font: 800 13pt/1.2 ${MONO}; text-transform: uppercase; margin: 18pt 0 6pt; break-after: avoid; text-align: left }
h2 .n, h3 .n { color: #9aa1ad; margin-right: .45em }
h3 { font: 700 10pt/1.3 ${MONO}; margin: 12pt 0 4pt; break-after: avoid; text-align: left }
p { margin: 0 0 6.5pt } ul, ol { margin: 0 0 7pt; padding-left: 15pt } li { margin-bottom: 2.5pt }
.kb { color: ${C.b} } .ko { color: #b5652a } .kr { color: ${C.r} }
.page { break-before: page }
table { border-collapse: collapse; width: 100%; font: 7.9pt/1.35 'IBM Plex Sans', 'Segoe UI', sans-serif; margin: 4pt 0 10pt; text-align: left }
tr { break-inside: avoid } figure table { break-inside: avoid }
th { font: 700 7.3pt ${MONO}; text-align: left; border-bottom: 1.3pt solid ${C.ink}; border-top: 1.3pt solid ${C.ink}; padding: 3pt 4pt; color: #3b414c; vertical-align: bottom }
td { border-bottom: .5pt solid ${C.line}; padding: 2.4pt 4pt; vertical-align: top }
.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap }
tr.hl td { font-weight: 700; background: #f5f7fb }
table.checks td:first-child { width: 16% } table.checks td:last-child { width: 23% }
table.res, table.real { table-layout: fixed } table.res th, table.real th { white-space: normal }
table.pf { table-layout: fixed } table.pf col, table.pf th:nth-child(1) { width: 38% } table.pf th:nth-child(2) { width: 19% } table.pf th:nth-child(3) { width: 9% } table.pf th:nth-child(4) { width: 7% }
table.pf td.c, table.pf th.c { text-align: center } table.pf td { padding-top: 1.2pt; padding-bottom: 1.2pt } table.pf tr.g td { font-weight: 700; padding-top: 5pt; border-bottom: 0.6pt solid #d9dce2 }
.dt { display: inline-block; width: 6.5pt; height: 6.5pt; border-radius: 50%; border: 1pt solid #3f6fb5; vertical-align: -0.5pt; background: #fff } .dt.on { background: #3f6fb5 } .dt.miss { box-shadow: 0 0 0 1.4pt #fff, 0 0 0 2.5pt #9c2f2b }
.dn { color: #b4b9c1 } .pfleg { margin-top: -6pt } .pfleg span { margin-right: 12pt }
table.res td:first-child, table.res th:first-child { width: 21% }
table.rw td:first-child { width: 15% } table.rw td:last-child { width: 33% }
table.real td:first-child, table.real th:first-child { width: 24% }
.tcap { font: 7.6pt/1.45 ${MONO}; color: #4b5260; margin: 8pt 0 2pt; text-align: left; break-after: avoid } .tcap b { color: ${C.ink} }
figure { margin: 6pt 0 11pt; break-inside: avoid }
.fig { break-inside: avoid; margin-bottom: 4pt }
figcaption { font: 7.6pt/1.45 ${MONO}; color: #4b5260; margin-top: 4pt; text-align: left } figcaption b { color: ${C.ink} }
.cover { height: 257mm; display: flex; flex-direction: column; break-after: page }
.eyebrow { font: 700 8.5pt ${MONO}; color: #6b7280; text-transform: uppercase; letter-spacing: .08em; margin-bottom: 20mm }
.sub { font-size: 11pt; max-width: 160mm; margin-bottom: 8mm; text-align: left }
.find { border: 1.6pt solid ${C.ink}; box-shadow: 4pt 4pt 0 ${C.b}; padding: 9pt 13pt 5pt; margin-bottom: 8mm; font: 9pt/1.45 'IBM Plex Sans', 'Segoe UI', sans-serif; text-align: left }
.find h3 { margin-top: 0 }
.kf { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10pt; margin: auto 0 6mm }
.kf div { border-top: 3pt solid var(--c); padding-top: 4pt; text-align: left } .kf b { display: block; font: 800 18pt ${MONO}; color: var(--c) } .kf span { font: 7.8pt/1.35 'IBM Plex Sans', sans-serif; color: #4b5260 }
.by { font: 8.3pt/1.5 ${MONO}; color: #4b5260; text-align: left }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 14pt; align-items: start }
.three { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10pt; align-items: end }
.note { border-left: 3pt solid ${C.b}; padding: 2pt 0 2pt 9pt; margin: 6pt 0 9pt; font: 8.6pt/1.45 'IBM Plex Sans', sans-serif; text-align: left }
.warn { border-left-color: ${C.r} }
.rq { border: 1pt solid ${C.line}; background: #fafbfc; padding: 7pt 10pt 3pt; margin: 6pt 0 10pt; text-align: left }
.rq p { margin-bottom: 4pt }
.eq { font: 9pt/1.6 'IBM Plex Serif', serif; margin: 5pt 0 8pt 14pt; text-align: left } .eq i { font-style: italic } .eq .no { float: right; font: 8pt ${MONO}; color: ${C.mute} }
.refs p { font-size: 8.4pt; padding-left: 14pt; text-indent: -14pt; margin-bottom: 3.5pt; text-align: left }
code { font: 7.8pt ${MONO}; background: #f2f3f5; padding: 0 2pt }
.leg { display: flex; flex-wrap: wrap; gap: 3pt 11pt; font: 7.2pt ${MONO}; color: #4b5260; margin: 3pt 0 0 } .leg span { display: inline-flex; align-items: center; gap: 4pt }
.leg i { display: inline-block; width: 11pt; height: 8pt; border: 1pt solid } .leg i.hatch { background: repeating-linear-gradient(45deg, #e9cfb0 0 2px, #fff 2px 4px); border-color: ${C.o} } .leg i.x { background: linear-gradient(45deg, transparent 46%, #14161c 46% 54%, transparent 54%), linear-gradient(-45deg, transparent 46%, #14161c 46% 54%, transparent 54%); border-color: ${C.ink} }
.leg b.dash, .leg b.dot { display: inline-block; width: 16pt; border-top: 1pt dashed ${C.mute} } .leg b.dot { border-top-style: dotted }
.toks { display: flex; flex-wrap: wrap; gap: 2pt; margin: 4pt 0 2pt } .tk { display: inline-flex; flex-direction: column; align-items: center; border: .8pt solid ${C.line}; padding: 1pt 3pt; border-radius: 2pt; min-width: 22pt }
.tk b { font: 700 7pt ${MONO} } .tk i { font: 5.8pt ${MONO}; color: ${C.mute}; font-style: normal; min-height: 7pt } .tk.w { border-color: ${C.b}; background: #f1f5fb } .tk.w b { color: ${C.b} } .tk.s { background: #f2f3f5 }
.small { font-size: 8.4pt }
.lab { font: 700 7.6pt ${MONO}; color: ${C.mute}; text-transform: uppercase; letter-spacing: .05em }
@media screen {
  html { background: #fff; color-scheme: light }
  body { max-width: 860px; margin: 0 auto; padding: 28px 20px 60px; font-size: 16px }
  table { font-size: 13px } th { font-size: 11.5px } figcaption, .tcap, .leg { font-size: 12px } .by { font-size: 12.5px } .find, .note { font-size: 14.5px } .kf span { font-size: 12.5px }
  .small, .refs p { font-size: 14px } code { font-size: 12.5px } .tk b { font-size: 11px } .tk i { font-size: 9px } .lab { font-size: 11.5px } .eq { font-size: 15px }
  .cover { height: auto; border-bottom: 1px solid ${C.line}; padding-bottom: 28px; margin-bottom: 18px } .eyebrow { margin-bottom: 36px } .kf { margin-top: 28px }
}
@media screen and (max-width: 600px) {
  .two, .three, .kf { grid-template-columns: minmax(0, 1fr) !important } figure.two { display: block !important } figure.two > div { margin: 0 auto 12px; max-width: 330px }
  table { display: block; overflow-x: auto } table.res, table.real { white-space: nowrap } h1 { font-size: 30px } body { text-align: left }
}
</style></head><body>
<svg width="0" height="0" style="position:absolute"><defs><pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#fbf1e6"/><line x1="0" y1="0" x2="0" y2="4" stroke="#d9a372" stroke-width="1.4"/></pattern></defs></svg>

<section class="cover">
  <div class="eyebrow"><span>pitchWise</span> · research report · 20 December 2026</div>
  <h1>Verifiable <span class="kb">Neufert</span> rewards for the space under a <span class="ko">pitched roof</span></h1>
  <p class="sub">The approach behind pitchWise's creative-space model: a compact planner that proposes eaves storage and a mezzanine, trained first by imitating a solver and then by reinforcement learning against a checker built from Neufert dimensions. Four rewards compared on ${en(SPLIT.test)} held-out roofs and ${en(RT.length)} real roofs of Detmold.</p>
  <div class="find">
    <h3>Findings</h3>
    <ul>
      <li><b>The Neufert reward helps beyond imitation:</b> every rule kept on ${pc(evr('grpo_neufert'))} of the held-out roofs, against ${pc(evr('sft'))} after stage 1 (${P('sft', 'grpo_neufert').fixed} roofs fixed, ${P('sft', 'grpo_neufert').broken} broken, McNemar z = ${P('sft', 'grpo_neufert').mcnemar_z.toFixed(1)}).</li>
      <li><b>It also beats the published reward on our yardstick:</b> the reward of Lara et al. (2026), carried over to this task, reaches ${pc(evr('grpo_lara'))}; ours fixes ${P('grpo_lara', 'grpo_neufert').fixed} of its roofs and breaks ${P('grpo_lara', 'grpo_neufert').broken} (z = ${P('grpo_lara', 'grpo_neufert').mcnemar_z.toFixed(1)}). On their yardstick theirs wins (${paper('grpo_lara').toFixed(3)} against ${paper('grpo_neufert').toFixed(3)}).</li>
      <li><b>Rewarding sizes alone makes it worse</b> than imitation: ${pc(evr('grpo_sizes'))} (z = ${P('sft', 'grpo_sizes').mcnemar_z.toFixed(1)}).</li>
      <li><b>A new rule costs one check, not a new solver:</b> trained with a window rule the solver does not know, the model keeps a dormer free on ${pc(dk('grpo_window'))} of the roofs with dormers (solver ${pc(dk('engine'))}) and still keeps every old rule on ${pc(evr('grpo_window'))}.</li>
      <li><b>Real roofs:</b> ${pc(realAll('grpo_neufert', inR))} keep every rule where the roof lies inside the training range, ${pc(realAll('grpo_neufert', outR))} outside it. The failures sit on roofs wider or narrower than any training roof (${p1(catShare(3, 'grpo_neufert'))} and ${pc(catShare(4, 'grpo_neufert'))}), much less on flat ones; the solver keeps 100 %.</li>
      <li><b>The solver still wins on the old rules</b> (100 % on every set). What learning adds is the route for new rules and a model that can later read wishes in words.</li>
      <li><b>The checker was tested too:</b> of ${en(pfPlanted)} faults planted in correct answers, every one larger than the slack of its check was named by that check. A flight 5 cm short of the deck passes (6 cm slack), and on ${MIRROR.verdictChanged} of ${en(MIRROR.tried)} roofs mirroring the attic flips a verdict, by rounding at a dormer edge.</li>
    </ul>
  </div>
  <div class="kf">
    <div style="--c:${C.b}"><b>${pc(evr('grpo_neufert'))}</b><span>every rule kept, Neufert reward, ${en(SPLIT.test)} held-out roofs (stage 1: ${pc(evr('sft'))})</span></div>
    <div style="--c:${C.r}"><b>${pc(dk('grpo_window'))}</b><span>dormer kept free after training on the window rule (solver: ${pc(dk('engine'))})</span></div>
    <div style="--c:${C.ink}"><b>${p1(realAll('grpo_neufert', inR))} / ${p1(realAll('grpo_neufert', outR))}</b><span>% every rule on real roofs inside / outside the training range</span></div>
    <div style="--c:${C.o}"><b>${(params / 1e6).toFixed(2)} M</b><span>weights of the model, trained from zero; stage 2 took ${Math.min(...NAMES.slice(1).map(sec))}–${Math.max(...NAMES.slice(1).map(sec))} min a run</span></div>
  </div>
  <div class="by">Nada Feniche · pitchWise, open research project · 20 December 2026 (first version 19 December)<br>Experiments run and report compiled with Claude (Anthropic); see the AI-use note at the end. Every number is read from the result files listed in Appendix B.</div>
</section>

<h2><span class="n">0</span>Summary</h2>
<p>The storey under a pitched roof loses much of its floor to the slope: below about 1.80 m of clear height a person cannot stand, and these strips are usually left empty. pitchWise proposes how to use them: storage units along the eaves (drawers, shelves, wardrobes, a bed, a desk) and a mezzanine under the ridge with a way up. A deterministic solver already produces proposals that pass every rule. This report asks whether a learned model, trained against a <i>verifiable</i> reward, can match it, and what learning adds when a solver exists.</p>
<p>A transformer of ${(params / 1e6).toFixed(2)} M weights was trained in two stages: imitation of the solver on ${en(SPLIT.train)} synthetic roofs, then Group Relative Policy Optimization (GRPO) on ${en(RL)} further roofs, with the reward computed by the same checker the app uses. Four rewards were compared: ours (a gate, then five parts including the share of Neufert checks passed), sizes only, the reward of Lara et al. (2026) carried over to this task, and ours plus a new window rule. The models were tested once, on ${en(SPLIT.test)} held-out roofs and on ${en(RT.length)} real gable roofs measured in the NRW LoD2 models of Detmold, with McNemar tests roof by roof.</p>
<p>Because the same checker trains the models and grades them, it was tested as well: ${en(pfPlanted)} faults planted on purpose into correct answers, ${PFC.length} kinds covering all 30 kinds of check, and three changes to the attic that must not change any verdict (section 4.9).</p>

<h2><span class="n">1</span>Problem and research questions</h2>
<p>Under a pitched roof the clear height changes across the room: it starts at the knee wall, rises with the slope and ends at the ridge or the collar beam. A cabinet against the knee wall is used sitting or kneeling; a wardrobe needs standing height; a bed needs room to sit up; a mezzanine needs head room above its deck, clear height below it and a way up that arrives where a person can stand, kneel or crawl. These are dimensional rules. pitchWise takes them from Neufert's <i>Architects' Data</i> (4th edition, 2012), each with page and figure, and checks them in code.</p>
<p>The solver places units and a deck greedily until every check passes; by construction it is right on every rule it knows. A learned model has to earn its place in another way. Two arguments are tested here. First, a learned planner trained against a checker can take a <b>new rule as one more check</b>, without anyone rewriting the solver. Second, the trained planner is the base for a language model that reads the household's wishes in plain words (section 4.8).</p>
<div class="rq">
<p><b>RQ1.</b> Does a verifiable reward built from Neufert dimensions improve a planner beyond imitation, compared with a reward on sizes only and with the published reward of Lara et al. (2026) carried over to the attic?</p>
<p><b>RQ2.</b> Can a rule the solver does not know be added as one check in the reward, and be learned without losing the old rules?</p>
<p><b>RQ3.</b> How do the trained models carry over to real roofs, inside and outside the range of the training roofs?</p>
<p><b>RQ4.</b> Does the checker that trains and grades the models notice the mistakes it should, by the check that should notice them, and does its verdict stay the same when nothing that matters changes?</p>
</div>

<h2><span class="n">2</span>Related work</h2>
<p><b>Verifiable rewards for plans.</b> Lara et al. (2026) train a language model to write floor plans as JSON and improve it with GRPO against rewards a program can compute: zero for an unreadable or overlapping plan, otherwise a match of the room graph against the real plan and the error of the total area (their equation 5). This report adopts their two-stage recipe and their group size, temperature and KL weight, and carries their reward over as the baseline. Their reward has no notion of height; under a roof, height is what decides whether a place can be used.</p>
<p><b>GRPO.</b> Shao et al. (2024) replace the value network of PPO (Schulman et al., 2017) by the mean and spread of the rewards of a group of answers to the same prompt. With a checker as the reward, no learned reward model is needed.</p>
<p><b>Data.</b> Plan datasets such as ResPlan (Abouagour &amp; Garyfallidis, 2025) and MSD (van Engelenburg et al., 2024) hold floor plans, not sections; none of the datasets checked for this project hold the clear height under a slope. The roofs here are therefore generated from measured statistics (NRW LoD2, Detmold), and the target proposals come from the solver.</p>
<p><b>Testing the checker.</b> A test needs an oracle that says what a correct result is, and finding one is a long-standing limit of test automation (Barr et al., 2015). The oracle itself can be tested by planting faults and counting how many it notices, as in mutation analysis (Jia &amp; Harman, 2011), and by metamorphic relations, changes to the input that must not change the verdict (Chen et al., 2018). A second implementation written from the same description is no proof of independent judgement (Knight &amp; Leveson, 1986). Feniche (2026) applies these ideas to three projects, pitchWise among them, and draws four practices from them: some expected values from outside the code, planted faults with a detection rate per class of fault, the version of the checker beside every pass rate, and one observer that does not share the checker's rules. Section 4.9 applies the second and third to the checker of this report.</p>
<p class="small"><i>This section is short; a full literature review is still to be done (section 7).</i></p>

<h2><span class="n">3</span>Method</h2>
<figure>${approach()}<figcaption><b>Figure 1.</b> The approach. Roofs are generated from measured roof statistics; the solver solves them and becomes the teacher of stage 1. In stage 2 the model's own proposals are scored by the checker, which also scores every test. Real roofs and a blind review by architects test what the checker cannot.</figcaption></figure>

<h3><span class="n">3.1</span>The task</h3>
<p><b>Input.</b> One attic: inner width and depth, knee wall height, pitch, highest clear height (ridge or collar beam), 0 to 3 dormers (side and position), and the stair opening. One household: the storage volume wanted (m³), a length of hanging clothes, whether a bed and a desk are wanted under the slope, and the use and area of a mezzanine (storage, sleeping or working).</p>
<p><b>Output.</b> Up to 8 storage units, each with a use (drawers, shelves, wardrobe, bed, desk), a side (left or right eaves), a start and end along the eaves, a depth and a height; and either no mezzanine or one deck (use, rectangle, deck height) with its way up (additional stair, alternating-tread stair, 63° stair or loft ladder, with its rectangle). Figure 2 shows the solver's proposal for one test roof.</p>


<h3><span class="n">3.2</span>The checker</h3>
<p>The checker (<code>shared/creativeNeufert.js</code>) is the verifier of the whole approach: the app, the solver, the training reward and every test call the same function. It works in two steps.</p>
<p><b>Gate: can it be built?</b> A proposal fails the gate, and scores 0, if it cannot be read, has more than 8 units, or if a unit lies outside the gable walls, is shorter than 0.60 m, has a depth outside 0.30–1.40 m or a height outside 0.30–2.00 m, is taller than the roof at its front edge, stands in an outer wall, on the stair opening or on another unit; if the deck lies outside the room, goes through the roof, covers the stair opening or reaches into a wall; or if the way up stands outside the room, on the stair opening, under the deck or on a unit.</p>
<p><b>Checks: can it be used?</b> A buildable proposal then meets 30 kinds of checks. ${'23'} rest on a Neufert dimension with its page and figure; 7 are limits set by the project. Table 1 lists them. Only the dimensions are used, in our own words; no text, table or drawing of the book is reproduced.</p>
<div class="fig"><figure class="two" style="grid-template-columns:0.8fr 1.2fr;align-items:center">
  <div>${atticSVG(EX1.room, EX1.solution, { cut: EX1.solution.mezzanine ? (EX1.solution.mezzanine.y0 + EX1.solution.mezzanine.y1) / 2 : null, title: `Test roof ${EX1.task}`, sub: `${EX1.room.width} × ${EX1.room.depth} m, pitch ${EX1.room.pitch}°, knee wall ${EX1.room.kneeWall} m` })}</div>
  <div><p class="lab">The household</p>
  ${TABLE(['wish', 'wanted', 'the roof can give'], [
    ['storage volume', `${EX1.wish.storage_m3} m³`, `${EX1.targets.storage_m3} m³`],
    ['hanging clothes', `${EX1.wish.hang_m} m`, `${EX1.targets.hang_m} m`],
    ['bed, desk', `${EX1.wish.bed ? 'bed' : 'no bed'}, ${EX1.wish.desk ? 'desk' : 'no desk'}`, `${EX1.targets.bed ? 'bed' : 'no bed'}, ${EX1.targets.desk ? 'desk' : 'no desk'}`],
    ['mezzanine', EX1.wish.loft ? `${EX1.wish.loft.use}, ${EX1.wish.loft.area} m²` : 'none', EX1.targets.loft ? `${EX1.targets.loft.use}, ${EX1.targets.loft.area} m²` : 'none'],
  ])}
  <p class="lab">The solver's answer as tokens (section 3.4)</p>
  ${tokens(EX1.solution)}</div>
</figure>
<figcaption style="margin-top:-6pt;margin-bottom:10pt"><b>Figure 2.</b> One task and the solver's proposal. Plan above (stair opening at the top gable), section A below, at the same scale. ${LEGEND}</figcaption></div>
<p class="tcap"><b>Table 1.</b> The checks. Neufert = <i>Architects' Data</i>, 4th ed. (2012), page and figure. "Project" = our own limit.</p>
${TABLE(['item', 'what is checked', 'source'], [
  ['every unit', 'free floor in front of it to use it (0.66–0.71 m, by posture)', 'Neufert p. 28 f. 16, 17, 19'],
  ['drawers, shelves, wardrobe', 'clear height at the head of the user. Up to 0.90 m high: used sitting on the floor, 1.02 m; up to 1.22 m: kneeling, 1.42 m; higher, or a wardrobe: standing, 1.93 m', 'Neufert p. 28 f. 16, 17, 19'],
  ['drawers', 'at most 0.90 m high; at most 0.90 m deep', 'Neufert p. 28 f. 19; project'],
  ['shelves', 'at most 0.60 m deep', 'Neufert p. 159 f. 1'],
  ['wardrobe', '1.60 m clear for hanging clothes over 0.60 m of depth; at most 1.00 m deep', 'Neufert p. 159 f. 1–3'],
  ['bed', '0.90 × 2.00 m; mattress top at most 0.60 m; 0.875 m above the middle of the mattress (sitting up); 0.30 m above it at the wall (lying)', 'Neufert p. 158 f. 3; project; p. 28 f. 20, 23'],
  ['desk', 'at least 1.20 m long; 1.35 m clear at its front edge (sitting)', 'project; Neufert p. 28 f. 12'],
  ['unit in front of a dormer', 'at most 0.90 m high, below the sill', 'Neufert p. 102 f. 7'],
  ['mezzanine', '2.00 m clear below the deck (deck 0.20 m thick, assumed); centred on the ridge within 0.10 m; 0.75 m above its long edges (crawling); at least 0.90 m wide', 'Neufert p. 121 f. 2; project; p. 28 f. 1; project'],
  ['— for storage', '1.00 m under the ridge (kneeling)', 'Neufert p. 28 f. 5'],
  ['— for sleeping', '0.20 m mattress + 0.875 m under the ridge; at least 2.00 + 0.71 m long', 'Neufert p. 158 f. 3, 10; p. 28 f. 20'],
  ['— for working', '1.45 m over a strip 0.875 m wide (sitting on a chair); at least 1.50 m long', 'Neufert p. 28 f. 12, 18; project'],
  ['way up', 'exists and touches the deck; length and width by type (stair 21/21 at least 0.50 m wide; alternating-tread 0.80 m; 63° stair 0.60 m; loft ladder 0.60 m, deck at most 3.00 m); head room where one arrives: 2.00 / 1.375 / 1.125 / 1.00 m; 2.00 m at its foot; 0.65 m of free floor before the first step', 'Neufert p. 121 f. 2, 3; p. 122 f. 6–10; project'],
], 'checks')}
<p><b>Score.</b> A unit that fails one of its checks does not count as storage. The score of a buildable proposal <i>p</i> is the mean of five parts, in the form of Lara et al. (an impossible answer scores 0, otherwise a mean of parts):</p>
<div class="eq"><i>R</i>(<i>p</i>) = 0 if <i>p</i> fails the gate, else ⅕ ( <i>s</i><sub>storage</sub> + <i>s</i><sub>loft</sub> + <i>s</i><sub>wishes</sub> + <i>s</i><sub>Neufert</sub> + <i>s</i><sub>low</sub> )<span class="no">(1)</span></div>
<ul class="small">
  <li><i>s</i><sub>storage</sub> = min(1, <i>V</i> / <i>V</i>*): usable volume against the wanted volume the roof can give (computed by the solver once per task). More than wanted earns nothing.</li>
  <li><i>s</i><sub>loft</sub> = max(0, 1 − |<i>A</i> − <i>A</i>*| / <i>A</i>*) for a usable deck of the wanted use, else 0; where the roof allows no deck, 1 for proposing none.</li>
  <li><i>s</i><sub>wishes</sub>: the share of the hanging length, bed and desk given, as far as this roof can give them.</li>
  <li><i>s</i><sub>Neufert</sub>: the share of checks passed.</li>
  <li><i>s</i><sub>low</sub>: the share of storage floor (without wardrobes) on floor too low to stand on, against what this roof allows. This is the point of the exercise: use the low strips.</li>
</ul>

<h3><span class="n">3.3</span>Data</h3>
<p>Roofs are drawn from the percentiles (10th to 90th) of the gable roofs measured in the NRW LoD2 building models of Detmold: pitch (clamped to 24–58°), span and length (minus 0.80 m of wall, clamped to 5.2–10.2 m and 5.5–13 m). LoD2 holds only the outer shape, so the rest is drawn: a knee wall of 0.50–1.60 m, 0 to 2 dormers (one more under 36°), and a stair opening of 0.90 × 2.20 m near the middle of the first gable. Wishes are drawn too: 1.5–9 m³ of storage; hanging clothes (45 %, 1–2.5 m); a bed (30 %) and a desk (35 %) under the slope; a mezzanine (85 %, storage, sleeping or working, 4–12 m²). The solver answers every task and fixes what the roof can give for the wish (<i>V</i>*, <i>A</i>*).</p>
<p class="tcap"><b>Table 2.</b> The data sets. Each split is used for one purpose only.</p>
${TABLE(['set', 'roofs', 'used for'], [
  ['stage 1, training', en(SPLIT.train), 'gradients of stage 1; mirrored left to right, so 2 × ' + en(SPLIT.train) + ' examples'],
  ['stage 1, validation', en(SPLIT.val), 'choosing the stage 1 checkpoint (1,000 of them); the first 4,000 choose and log stage 2'],
  ['stage 2 roofs', en(RL), 'roofs stage 1 never saw (on its own training roofs stage 1 already scores 0.99 and the four answers of a group are the same)'],
  ['test', en(SPLIT.test), 'read once, by the final test, after all training'],
  ['real roofs', en(RT.length), 'NRW LoD2 Detmold, 11 tiles: gable dwellings with measured pitch, span and length; knee wall, dormers, stair and wishes drawn as in training (seed 2027)'],
])}

<h3><span class="n">3.4</span>The model</h3>
<p>The model is a small transformer trained from zero (it is not Qwen; section 4.8 covers the language model). Its input is a prefix of 34 vectors: 33 numbers describing the roof, the dormers and the wishes, each embedded with Fourier features (Tancik et al., 2020) plus a learned slot vector, and one vector for a 31-point section profile: the clear height every 10 cm from the knee wall inwards (24 points), and, for seven deck heights from 2.20 to 3.00 m, the width of a deck that leaves 0.75 m to crawl above it. It then writes the proposal as a sequence of at most 61 tokens (Figure 2, right): 281 number tokens for 0.00 to 14.00 m on a 5 cm grid, and 18 word tokens (5 uses, 2 sides, 3 mezzanine uses, 4 ways up, start, end, no mezzanine, padding). A grammar mask allows only the tokens that may come next, so every sequence can be read back into a proposal; whether it can be built is left to the checker.</p>
<p>The network has 6 blocks of width 256 with 8 attention heads (pre-norm, GELU, dropout 0.1). The prefix attends to itself in both directions, the proposal tokens causally. Each token embedding adds its position, its grammar state and, for numbers, the Fourier embedding of its value. In all ${en(params)} weights.</p>

<h3><span class="n">3.5</span>Stage 1: imitation</h3>
<p>Stage 1 minimises the cross-entropy of the solver's tokens (teacher forcing) for 20 epochs with AdamW (learning rate 6·10<sup>−4</sup>, betas 0.9/0.95, weight decay 0.01, batch 256, 300 warm-up steps and a cosine decay to 2 %, gradient clipping at 1). Every two epochs the model writes one answer for 1,000 validation roofs; the checkpoint with the best mean score is kept (epoch ${ckpt('sft').epoch}).</p>

<h3><span class="n">3.6</span>Stage 2: GRPO against the checker</h3>
<p>Each step draws 128 roofs; the model samples <i>G</i> = 4 proposals for each at temperature 0.9; the checker scores them. The advantage of answer <i>i</i> is its reward against the others of its group:</p>
<div class="eq"><i>A<sub>i</sub></i> = ( <i>r<sub>i</sub></i> − mean(<i>r</i><sub>1..G</sub>) ) / ( std(<i>r</i><sub>1..G</sub>) + 10<sup>−4</sup> )<span class="no">(2)</span></div>
<p>The loss is the clipped policy objective with a KL penalty to the stage 1 model, averaged over the tokens of each answer and over the batch:</p>
<div class="eq"><i>L</i> = − mean<sub><i>i</i></sub> (1/|<i>o<sub>i</sub></i>|) Σ<sub><i>t</i></sub> [ min( ρ<sub><i>t</i></sub> <i>A<sub>i</sub></i>, clip(ρ<sub><i>t</i></sub>, 1 − ε, 1 + ε) <i>A<sub>i</sub></i> ) − β KL<sub><i>t</i></sub>(π<sub>θ</sub> ‖ π<sub>ref</sub>) ]<span class="no">(3)</span></div>
<p>with ρ<sub><i>t</i></sub> the ratio of new to old token probability, ε = 0.2, β = 0.04, the KL computed exactly over the vocabulary at every position, AdamW at 3·10<sup>−5</sup>, 600 steps. Group size, temperature and β follow Lara et al. One update is made per batch of samples, so ρ<sub><i>t</i></sub> = 1 and the clip never acts: in effect the update is a policy gradient with the group-normalised advantage and the KL penalty. Answers that all score the same in a group carry no signal.</p>

<h3><span class="n">3.7</span>Four rewards</h3>
<p>All four rewards share the gate of section 3.2, so they differ only in what they score once a proposal can be built.</p>
${TABLE(['reward', 'what it scores', 'formula'], [
  ['Neufert (ours)', 'the five parts of equation 1, including the share of Neufert checks passed', 'equation 1'],
  ['sizes only', 'storage volume and mezzanine area, nothing else', '½ [ min(1, <i>V</i>/<i>V</i>*) + max(0, 1 − |<i>A</i> − <i>A</i>*|/<i>A</i>*) ]'],
  ['Lara et al., adapted', 'their two parts: the program as a graph against the truth, and the size error of their equation 5. "Rooms" become the kinds of things (storage, wardrobe, bed, desk, a mezzanine for its use, a way up); the truth is the solver\'s answer', '½ [ IoU(<i>K</i>(<i>p</i>), <i>K</i>(<i>p</i>*)) + mean<sub><i>j</i></sub> max(0, 1 − |<i>x<sub>j</sub></i> − <i>x<sub>j</sub></i>*|/<i>x<sub>j</sub></i>*) ]'],
  ['Neufert + window rule', 'ours, with one more check counted in <i>s</i><sub>Neufert</sub>: where the roof has dormers, the eaves in front of at least one of them stay free of storage', 'equation 1, <i>s</i><sub>Neufert</sub> over <i>n</i> + 1 checks'],
], 'rw')}
<p>The paper gives no formula for its graph match, only that 1 is an exact match; intersection over union of the two sets is our choice. Their code is public but carries no licence, so the reward was rebuilt from the paper's text and no file was copied. Figure 3 shows why the choice of reward matters: a stage 1 answer whose desk lacks ${(ex2.failed[0] ? (ex2.failed[0].need - ex2.failed[0].got) * 100 : 0).toFixed(0)} cm of head room scores ${ex2.ours.toFixed(3)} on ours, but ${ex2.sizes.toFixed(3)} on sizes only and ${ex2.lara.toFixed(3)} on the adapted reward of Lara et al., because neither looks at height.</p>


<h3><span class="n">3.8</span>The window rule (RQ2)</h3>
<p>To test RQ2, one rule was added that the solver does not know: <i>where the roof has dormers, the eaves in front of at least one of them stay free of storage</i>, so that a window can be reached, opened and, if need be, climbed through. It is our rule for the experiment, not a quotation of a building code. It was added to the reward as one more check (a few lines in <code>reward_server.mjs</code>) and to the measures; the solver was not changed. The solver blocks every dormer on ${en(solverBlocks)} of the ${en(withDormers.length)} test roofs with dormers (${pc(solverBlocks / withDormers.length)}).</p>

<div class="fig"><figure class="two" style="grid-template-columns:1fr 1fr 1.1fr;display:grid;gap:10pt;align-items:center">
  <div>${atticSVG(EX2.room, EX2.solution, { title: 'the solver', sub: `score ${ex2.solver.toFixed(3)}`, cut: (() => { const i = EX2p.storage.findIndex((u) => u.use === 'desk'); return i >= 0 ? (EX2p.storage[i].y0 + EX2p.storage[i].y1) / 2 : null; })() })}</div>
  <div>${atticSVG(EX2.room, EX2p, { title: 'stage 1 answer', sub: 'the desk breaks a rule', bad: EX2p.storage.map((u, i) => (ex2.failed.some((f) => f.item === `storage ${i + 1}`) ? i : -1)).filter((i) => i >= 0), cut: (() => { const i = EX2p.storage.findIndex((u) => u.use === 'desk'); return i >= 0 ? (EX2p.storage[i].y0 + EX2p.storage[i].y1) / 2 : null; })() })}</div>
  <div>${TABLE(['reward', 'stage 1 answer'], [['Neufert (ours)', ex2.ours.toFixed(3)], ['sizes only', ex2.sizes.toFixed(3)], ['Lara et al., adapted', ex2.lara.toFixed(3)]])}
  <p class="small" style="text-align:left">${ex2.failed.map((f) => `<b>${f.item}:</b> ${f.msg} (${f.cite})`).join('<br>')}</p>
  <p class="small" style="text-align:left">Ours drops because a unit that fails a check no longer counts: ${Object.entries(ex2.parts).filter(([, v]) => v < 1).map(([k, v]) => `${k === 'neufert' ? 'the share of checks passed' : `the ${k} part`} falls to ${v}`).join(', ')}; the other parts stay at 1.</p></div>
</figure>
<figcaption style="margin-top:-6pt;margin-bottom:10pt"><b>Figure 3.</b> Test roof ${EX2.task}: the same answer under the three rewards. Section A cuts through the desk (outlined red).</figcaption></div>
<h3><span class="n">3.9</span>Evaluation</h3>
<ul>
  <li><b>One answer:</b> the most likely token at every step (greedy). <b>Best of 10:</b> ten samples at temperature 0.7 and top-p 0.9; the checker keeps the best, as Lara et al. do.</li>
  <li><b>Measures:</b> buildable (passes the gate); <b>every rule</b> (buildable and every check passed, the main measure); our score (equation 1); the adapted reward of Lara et al.; dormer kept free (roofs with dormers); every rule + window.</li>
  <li><b>Paired test:</b> every model answers the same roofs, so two models are compared roof by roof. With <i>b</i> roofs fixed and <i>c</i> broken, McNemar's z = (<i>b</i> − <i>c</i>) / √(<i>b</i> + <i>c</i>); |z| ≥ 1.96 is not chance at the 5 % level (McNemar, 1947).</li>
  <li><b>Checkpoints:</b> the Neufert run keeps its best step on the validation roofs (step ${ckpt('grpo_neufert').step} of 600); the other runs keep their last step (section 6).</li>
  <li><b>Checker version:</b> every number in this report was measured with <code>shared/creativeNeufert.js</code>, <code>neufert.js</code> and <code>engine.js</code> as of commit ${CHECKER_AT}.</li>
  <li><b>Compute:</b> stage 1 and the Neufert and sizes runs on a laptop GPU (RTX 5070); the Lara and window runs on the shared GX10 server, capped at 10 GiB of GPU memory. Stage 1 took ${Math.round(lastLog('sft').seconds / 60)} min, each stage 2 run ${Math.min(...NAMES.slice(1).map(sec))}–${Math.max(...NAMES.slice(1).map(sec))} min. One seed (7) for every run.</li>
</ul>

<h3><span class="n">3.10</span>Testing the checker (RQ4)</h3>
<p>The solver's answer to each of the ${en(PF.roofs)} held-out roofs passes every check. Into each, one fault at a time was planted, of ${PFC.length} kinds (Table 6): ${PFC.filter((r) => /^gate/.test(r.expect)).length} that the gate must refuse (a cabinet drawn twice, a deck in the roof, a flight under the deck) and ${PFC.filter((r) => !/^gate/.test(r.expect)).length} that one Neufert or project check must name. Each of the 30 kinds of check has at least one kind of fault. A fault is <b>noticed</b> when the answer no longer passes, and <b>named</b> when the check that should catch it is among those that fail. The main size is 5 cm beyond the limit; on the first ${en(PF.sizesOnFirst)} roofs also 1, 3 and 10 cm. Before the runs, the slack each check grants was read from its code (2 cm on every measure, 3 cm on overlaps with floor strips and the deck, 6 cm on the flight touching the deck, none on cabinets overlapping each other or the stair opening) and the expected result was written down: a fault larger than the slack is named on every roof, a smaller one passes.</p>
<p>The faults are placed with a second clear-height function written from the geometry (knee wall at the footprint line, the slope at the pitch, cut at the collar), not with the checker's helpers; at ${en(PF.heights.points)} points away from dormers it agreed with the engine ${PF.heights.maxDiff ? `to ${PF.heights.maxDiff} m` : 'exactly'}. Cabinets and decks next to a dormer are left out of the height faults. Three changes must not change a verdict: mirroring the attic left to right, mirroring it end to end, and reversing the list of cabinets. They were applied to every correct answer and, on the first ${en(PF.sizesOnFirst)} roofs, to every planted fault. Script: <code>server/training/plant_faults.mjs</code>.</p>

<h2><span class="n">4</span>Results</h2>
<h3><span class="n">4.1</span>Learning curves</h3>
<p>Stage 1 ends at a validation loss of ${ckpt('sft').valLoss} (training loss ${ckpt('sft').trainLoss}) and keeps every rule on ${pc(ckpt('sft').valAllRules)} of 1,000 validation roofs. Figure 4 follows stage 2 on 4,000 validation roofs. The Neufert and Lara runs rise together in the first 100 steps; the Lara run peaks at ${pc(peak('grpo_lara', 'valAllRules').valAllRules)} (step ${peak('grpo_lara', 'valAllRules').step}) and then falls to ${pc(lastLog('grpo_lara').valAllRules)}, while the Neufert run stays near ${pc(at('grpo_neufert', 600, 'valAllRules'))}. The sizes-only run falls below its start. The window rule is learned late: every rule + window stays near ${pc(at('grpo_window', 300, 'valAllRulesAndWindow'))} until step 300 and climbs to ${pc(lastLog('grpo_window').valAllRulesAndWindow)} by step 600, with a KL to stage 1 of ${lastLog('grpo_window').kl} against ${lastLog('grpo_lara').kl} for the Lara run.</p>
<figure><div class="two">
${lineChart({ title: 'every rule (validation roofs)', xs: [0, 100, 200, 300, 400, 500, 600], xmax: 600, ymin: 92, ymax: 98, ystep: 1, series: ['grpo_neufert', 'grpo_lara', 'grpo_window', 'grpo_sizes'].map((n) => ({ col: M[n].col, dash: M[n].dash, pts: LOG[n].map((r) => [r.step, r.valAllRules * 100]) })) })}
${lineChart({ title: 'every rule + window rule (validation roofs)', xs: [0, 100, 200, 300, 400, 500, 600], xmax: 600, ymin: 80, ymax: 98, ystep: 2, refs: [{ v: rw('engine') * 100, label: `solver on the test roofs, ${p1(rw('engine'))}` }], series: ['grpo_lara', 'grpo_window'].map((n) => ({ col: M[n].col, dash: M[n].dash, pts: LOG[n].map((r) => [r.step, r.valAllRulesAndWindow == null ? null : r.valAllRulesAndWindow * 100]) })) })}
</div><div class="leg">${['grpo_neufert', 'grpo_lara', 'grpo_window', 'grpo_sizes'].map((n) => `<span><b style="display:inline-block;width:16pt;border-top:2pt ${M[n].dash ? 'dashed' : 'solid'} ${M[n].col}"></b>${M[n].label}</span>`).join('')}</div>
<figcaption><b>Figure 4.</b> Stage 2, step by step, on the 4,000 validation roofs (step 0 = stage 1). Left: every rule; the y axis starts at 92 %. Right: every rule + window, logged only for the two runs of 19 Dec; the dotted line is the solver on the test roofs, for orientation.</figcaption></figure>

<h3><span class="n">4.2</span>Held-out roofs (RQ1)</h3>
<p class="tcap"><b>Table 3.</b> The ${en(SPLIT.test)} held-out roofs, one answer per model (last column: best of 10). Bold: the two models trained with the Neufert reward. The earlier hand rule is the rule pitchWise used before this work, judged by the same checker.</p>
${results}
<figure><div class="two">
${dotPlot({ title: 'every rule', min: 90, max: 100, step: 2, rows: ORDER.map((n) => ({ label: M[n].label, v: evr(n) * 100, col: M[n].col, dash: M[n].dash })) })}
${dotPlot({ title: 'every rule + window rule', min: 80, max: 100, step: 5, rows: ORDER.map((n) => ({ label: M[n].label, v: rw(n) * 100, col: M[n].col, dash: M[n].dash })) })}
</div><figcaption><b>Figure 5.</b> Table 3 as dots. Every model is below the solver on the old rules; only the model trained on the window rule passes the solver once the window rule counts.</figcaption></figure>
<p>On every rule the Neufert reward is the best of the learned models (${pc(evr('grpo_neufert'))}), followed by Neufert + window (${pc(evr('grpo_window'))}), Lara et al. (${pc(evr('grpo_lara'))}), stage 1 (${pc(evr('sft'))}) and sizes only (${pc(evr('grpo_sizes'))}). Each reward wins on its own yardstick: our score is highest for the Neufert reward (${ours('grpo_neufert').toFixed(4)}), the adapted Lara reward is highest for the model trained on it (${paper('grpo_lara').toFixed(4)}). With ten samples and the checker choosing, the gap to the solver shrinks to ${pc(1 - best('grpo_neufert').allRules)} (${pc(best('grpo_neufert').allRules)} every rule). The earlier hand rule keeps every rule on only ${pc(BASE.allRules)}: ${pc(BASE.cabinetsInFrontOfDormer)} of its cabinets stand in front of a dormer window.</p>
<p>Table 4 splits our score into its parts. The models lose most on the Neufert checks and the low floor, the parts that depend on height; the sizes-only model gains storage volume (${one('grpo_sizes').storage_m3.toFixed(2)} m³ against ${one('sft').storage_m3.toFixed(2)}) at the cost of the checks.</p>
<p class="tcap"><b>Table 4.</b> The five parts of our score (equation 1), means over the held-out roofs, one answer each.</p>
${partsTable}

<h3><span class="n">4.3</span>Roof by roof</h3>
<figure>${mcnemar(PAIRS)}<figcaption><b>Figure 6.</b> Paired comparisons on the ${en(SPLIT.test)} held-out roofs. For each pair: roofs where the second model keeps every rule and the first does not (fixed, blue), and the reverse (broken, red).</figcaption></figure>
<p>Every reinforcement run except sizes-only fixes far more roofs than it breaks. Against the adapted reward of Lara et al., ours fixes ${P('grpo_lara', 'grpo_neufert').fixed} roofs and breaks ${P('grpo_lara', 'grpo_neufert').broken} (z = ${P('grpo_lara', 'grpo_neufert').mcnemar_z.toFixed(2)}). Adding the window rule costs old rules: ${P('grpo_neufert', 'grpo_window').broken} roofs broken against ${P('grpo_neufert', 'grpo_window').fixed} fixed (z = ${P('grpo_neufert', 'grpo_window').mcnemar_z.toFixed(2)}), a loss of ${((evr('grpo_neufert') - evr('grpo_window')) * 100).toFixed(1)} points.</p>

<h3><span class="n">4.4</span>The window rule (RQ2)</h3>
<p>Trained with the window rule, the model keeps a dormer free on ${pc(dk('grpo_window'))} of the held-out roofs with dormers, against ${pc(dk('engine'))} for the solver and ${pc(dk('grpo_neufert'))} for the Neufert model. Counting the new rule with the old ones, it reaches ${pc(rw('grpo_window'))}; the solver reaches ${pc(rw('engine'))}, because it does not know the rule. Figure 7 shows a roof where the solver puts a ${blocker(EX3)} in front of the only dormer and the model leaves the eaves there free while keeping every other rule.</p>


<h3><span class="n">4.5</span>Real roofs (RQ3)</h3>
<p>On the ${en(RT.length)} real roofs of Detmold the picture splits by the training range (Table 5, Figure 8). Inside it (${realRows.filter(inR).length} roofs) the models keep every rule on ${p1(realAll('sft', inR))} (stage 1) to ${pc(realAll('grpo_neufert', inR))} (Neufert), close to the held-out roofs. Outside it (${realRows.filter(outR).length} roofs) they fall to ${p1(Math.min(...NAMES.map((n) => realAll(n, outR))))}–${pc(Math.max(...NAMES.map((n) => realAll(n, outR))))}. The solver keeps every rule everywhere, so the drop belongs to the learned models, not to the roofs. Figure 8 shows where: roofs that are only longer than 13 m are no problem (${pc(catShare(1, 'grpo_neufert'))} for the Neufert model), roofs that are only flatter than 24° cost some (${pc(catShare(2, 'grpo_neufert'))}), but roofs wider than 10.2 m or narrower than 5.2 m fail on most roofs (${pc(catShare(3, 'grpo_neufert'))} and ${pc(catShare(4, 'grpo_neufert'))}). The width decides the section, and with it every height check. Roof by roof inside and outside together, the Neufert reward beats stage 1 (${realPair('sft', 'grpo_neufert').fixed} fixed, ${realPair('sft', 'grpo_neufert').broken} broken, z = ${realPair('sft', 'grpo_neufert').mcnemar_z}) and the adapted Lara reward (${realPair('grpo_lara', 'grpo_neufert').fixed} / ${realPair('grpo_lara', 'grpo_neufert').broken}, z = ${realPair('grpo_lara', 'grpo_neufert').mcnemar_z}); Neufert and Neufert + window do not differ (${realPair('grpo_neufert', 'grpo_window').fixed} / ${realPair('grpo_neufert', 'grpo_window').broken}, z = ${realPair('grpo_neufert', 'grpo_window').mcnemar_z}). The window model keeps a dormer free on ${pc(realDorm('grpo_window'))} of the real roofs with dormers (solver ${pc(realDorm('engine'))}).</p>
<p class="tcap"><b>Table 5.</b> Real roofs, every rule kept, one answer each. Inside range: pitch 24–58°, inner width 5.2–10.2 m and depth 5.5–13 m, like the training roofs.</p>
${realTable}
<div class="fig"><figure class="two" style="grid-template-columns:1fr 1fr 1fr;display:grid;gap:10pt;align-items:center">
  <div>${atticSVG(EX3.room, EX3.solution, { title: 'the solver', sub: `a ${blocker(EX3)} in front of the dormer`, cut: (() => { const r = dormerRect(sanitizeRoom(EX3.room), EX3.room.dormers[0]); return (r[1] + r[3]) / 2; })() })}</div>
  <div>${atticSVG(EX3.room, EX3p, { title: 'trained with the window rule', sub: 'the dormer stays free; every rule kept', cut: (() => { const r = dormerRect(sanitizeRoom(EX3.room), EX3.room.dormers[0]); return (r[1] + r[3]) / 2; })() })}</div>
  <div class="small" style="text-align:left"><p><b>Roof ${EX3.task}:</b> ${EX3.room.width} × ${EX3.room.depth} m, pitch ${EX3.room.pitch}°, knee wall ${EX3.room.kneeWall} m, one dormer on the ${EX3.room.dormers[0].side}.</p><p>Section A cuts through the dormer. The model keeps the wish (storage ${checkCreativeNeufert(EX3.room, EX3p).storageM3.toFixed(1)} m³ against the solver's ${checkCreativeNeufert(EX3.room, EX3.solution).storageM3.toFixed(1)} m³, target ${EX3.targets.storage_m3} m³) and moves the storage elsewhere along the eaves.</p></div>
</figure>
<figcaption style="margin-top:-6pt;margin-bottom:10pt"><b>Figure 7.</b> One held-out roof: the solver against the model trained with the window rule (one answer). ${LEGEND}</figcaption></div>


<h3><span class="n">4.6</span>A review by architects (planned)</h3>
<p>The checker trains and judges the models, so the results above measure them by what they were trained on. An independent judgement is planned: a blind review kit (<code>server/training/review_kit.mjs</code>) shows ${KIT.roofs} real roofs with three proposals each, under letters in random order: the solver, the Neufert model and the earlier hand rule. Reviewers rate each proposal and export a CSV; the key stays with us. On these ${KIT.roofs} roofs our checker passes the solver on ${kitCount('engine solver')} of ${KIT.roofs}, the model on ${kitCount('model, Neufert reward')} and the earlier rule on ${kitCount('earlier rule')}. The kit has not been sent yet.</p>


<h3><span class="n">4.7</span>The earlier hand rule</h3>
<p>Before this work, pitchWise placed eaves cabinets by a fixed rule. Judged by the same checker it keeps every rule on ${pc(BASE.allRules)} of the held-out roofs, with a mean score of ${BASE.reward.toFixed(3)}, ${BASE.storage_m3.toFixed(2)} m³ of storage and no mezzanine; ${pc(BASE.cabinetsInFrontOfDormer)} of its cabinets stand in front of a dormer. It is the floor every later model is measured against.</p>

<h3><span class="n">4.8</span>The language model (Qwen 7B)</h3>
<p>The same checker also trains a language model that reads the household's wishes in words: Qwen2.5-7B-Instruct with LoRA adapters (Hu et al., 2021) of rank 64 (${QR.stage1.trainedM} M of ${en(QR.stage1.allM)} M weights trained), on the GX10 on 16–17 December. Stage 1 ran ${QR.stage1.steps} steps on ${en(QR.stage1.examples)} examples (${QR.stage1.hours} h); stage 2 (GRPO, ${QR.stage2.answersPerRoof} answers per roof on ${QR.stage2.roofs} roofs) ran ${QR.stage2.steps} steps (${QR.stage2.hours} h) and kept step ${QR.stage2.kept}. On 200 held-out roofs, untrained it built nothing; after stage 1 ${pc(QR.all200.stage1.buildable)} of its answers can be built and ${pc(QR.all200.stage1.allRules)} keep every rule; after stage 2 ${pc(QR.all200.stage2.buildable)} and ${pc(QR.all200.stage2.allRules)}. Stage 2 helped on average (+${QR.paired.mean.toFixed(3)} score), but the 95 % range (${QR.paired.range95[0].toFixed(3).replace('-', '−')} to +${QR.paired.range95[1].toFixed(3)}) includes zero: not shown beyond chance. On 60 roofs the team's untrained 27B model built ${pc(QR.same60.team.buildable)} and kept every rule on ${pc(QR.same60.team.allRules)}; the compact model of this report kept every rule on all 60. More roofs for the stage 2 statistics are planned (section 7).</p>

<figure>${realChart()}<figcaption><b>Figure 8.</b> The ${en(RT.length)} real roofs in six groups: inside the training range, and by the limit they exceed (pitch 24–58°, inner width 5.2–10.2 m, depth 5.5–13 m). "Wider" and "narrower" include roofs that are also too long or too short. One answer per roof.</figcaption></figure>
<h3><span class="n">4.9</span>Testing the checker (RQ4)</h3>
<p>Of ${en(pfPlanted)} faults planted at 5 cm, ${en(pfNoticed)} were noticed and ${en(pfNamed)} were named by the expected check (Table 6). The rest are all of one kind: a flight that stops 5 cm short of the deck (${en(pfTouch.planted)} answers) passes its check, which grants 6 cm; ${pc(at5(pfTouch).noticed / pfTouch.planted)} of them were still noticed, through the landing. No fault was noticed for a wrong reason. Every kind of fault larger than its slack was named on every roof, the rarest included (${en(pfMin.planted)} answers, ${pfMin.class}). Of ${PF.predictions.cells} predictions, ${PF.predictions.held} held. The one that failed: a deck reaching 1 cm into the roof was refused, although 2 cm of slack had been predicted. The check refuses a deck whose edge comes within 2 cm of the roof, so its slack lies on the safe side.</p>
<p class="tcap"><b>Table 6.</b> Planted faults named by the check that should name them. Each row is one kind of fault planted into the solver's correct answers; "planted" counts the answers at 5 cm. Slack: what the check allows, read from its code before the run. Sizes 1, 3 and 10 cm on the first ${en(PF.sizesOnFirst)} roofs. A fault noticed by another check only (the flight 5 cm short of the deck, through its landing) counts as not named.</p>
${pfTable()}
<div class="fig"><figure class="two" style="grid-template-columns:1fr 1fr 1fr;display:grid;gap:10pt;align-items:center">
  <div>${atticSVG(EXM.room, EXM.solution, { title: 'as generated', sub: 'every rule kept', cut: (exmU0.y0 + exmU0.y1) / 2 })}</div>
  <div>${atticSVG(EXMr, EXMp, { title: 'mirrored end to end', sub: `${exmFail.id} fails`, bad: exmBad, cut: (exmU1.y0 + exmU1.y1) / 2 })}</div>
  <div class="small" style="text-align:left"><p><b>Roof ${EXM.task}:</b> ${EXM.room.width} × ${EXM.room.depth} m, pitch ${EXM.room.pitch}°, knee wall ${EXM.room.kneeWall} m.</p><p>The ${exmU0.use} runs from y = ${exmU0.y0} to ${exmU0.y1} m, exactly the width of the dormer. Mirrored, it runs from ${exmU1.y0.toFixed(2)} to ${exmU1.y1.toFixed(2)} m and sticks out of the dormer by ${(() => { const [m, e] = exmOut.toExponential(0).split('e'); return `${m} × 10<sup>${Number(e) < 0 ? '−' + -Number(e) : Number(e)}</sup>`; })()} m. The check then reads the slope at that end: ${exmFail.got} m above the mattress, ${exmFail.need} m needed to sit up.</p></div>
</figure>
<figcaption style="margin-top:-6pt;margin-bottom:10pt"><b>Figure 9.</b> The same answer, mirrored end to end: the drawings are the same, the verdicts are not. Section A cuts through the ${exmU0.use}. ${LEGEND}</figcaption></div>
<p>The three changes that must not matter (Table 7): mirroring left to right changed no verdict. Reversing the cabinets changed none either, only which of two overlapping cabinets is blamed (${en(pfRel('cabinets reversed').d)} answers with a cabinet drawn twice). Mirroring end to end changed the verdict on ${MIRROR.verdictChanged} of ${en(MIRROR.tried)} correct answers. In each, a bed or a desk ends exactly on the edge of a dormer (Figure 9). Mirrored, its end lies about 10<sup>−15</sup> m outside the dormer, the check reads the slope there instead of the dormer, and the answer fails. On planted faults, mirroring changed ${relFaultV} verdict${relFaultV === 1 ? '' : 's'} and only the list of failed checks in ${relFaultD} more, with the same causes: the dormer edge, and overlaps of exactly the 1 or 3 cm the checker allows. In all of them rounding decided. They are few (${pc(MIRROR.verdictChanged / MIRROR.tried, 2)} of the correct answers), but they sit where the solver puts things: it places cabinets exactly at dormer edges and flights exactly at the allowed overlap, because it was tuned against this checker, and the model learned from its answers.</p>
<p class="tcap"><b>Table 7.</b> Changes that must not change a verdict. Correct answers: the solver's, on every held-out roof. Planted faults: every fault on the first ${en(PF.sizesOnFirst)} roofs.</p>
${TABLE(['change', 'correct answers', 'verdict changed', 'planted faults', 'verdict changed', 'only the failed checks changed'], Object.keys(PF.baseRelations).map((k) => { const b = PF.baseRelations[k], f = pfRel(k); return [k, en(b.tried), String(b.verdictChanged), en(f.tried), String(f.v), en(f.d - f.v)]; }))}


<h2><span class="n">5</span>Discussion</h2>
<p><b>RQ1: what the Neufert reward adds.</b> Rewarding sizes alone made the model worse than imitation (z = ${P('sft', 'grpo_sizes').mcnemar_z.toFixed(1)}): it learned to fill more volume and broke more height rules. The adapted reward of Lara et al. helped (z = ${P('sft', 'grpo_lara').mcnemar_z.toFixed(1)} against stage 1), because it still contains the gate and rewards matching the solver's program; but it rewards matching, not usability, and drifted down after step ${peak('grpo_lara', 'valAllRules').step}. Ours rewards the checks themselves and gave the best every-rule rate of the learned models on held-out and on real roofs. The gain is a few points on a high base (${pc(evr('sft'))} to ${pc(evr('grpo_neufert'))}), but it holds roof by roof (z = ${P('sft', 'grpo_neufert').mcnemar_z.toFixed(1)}) and it halves the failing roofs (${en(P('engine', 'sft').broken)} to ${en(P('engine', 'grpo_neufert').broken)}).</p>
<p><b>RQ2: a new rule as a check.</b> The window rule was added in a few lines of the reward, the model was trained for 600 steps, and it now keeps a dormer free far more often than the solver, which would need new code to do so. The price is ${((evr('grpo_neufert') - evr('grpo_window')) * 100).toFixed(1)} points on the old rules, measurable roof by roof (z = ${P('grpo_neufert', 'grpo_window').mcnemar_z.toFixed(1)}) on held-out roofs, not on real ones (z = ${realPair('grpo_neufert', 'grpo_window').mcnemar_z}). This is the strongest argument for learning when a solver exists: rules change faster than solvers.</p>
<p><b>RQ3: real roofs.</b> Inside the training range the models behave as on synthetic roofs; outside it they fail about every second roof. Figure 8 locates the gap: it is the width of the roof, which sets the whole section, far more than the pitch or the length. This is a limit of the training data, not of the method, and the next step is plain: generate roofs as wide and as narrow as the real stock.</p>
<p><b>RQ4: the checker.</b> Within what it was written to check, the checker does its job: every planted fault larger than its slack was named, on every roof, by the check that should name it. Two things deserve attention. The slack is a choice: most of it follows the 5 cm grid of the proposals, but 6 cm on the flight touching the deck lets a stair stop 5 cm short of the deck, which a person would notice on the first step. And verdicts at the exact edge of a slack or a dormer are decided by rounding; the solver lands on such edges because it was built against the same checker, the shared origin Feniche (2026) warns about. What this test cannot show is whether the rules are right. The faults were planted with the numbers of <code>shared/neufert.js</code>, the file the checker reads, and written with the same assistant that helped write the checker. Whether those numbers match the book, and whether a plan that keeps them is good, needs a person (sections 4.6 and 7).</p>
<p><b>Why not just use the solver?</b> On the rules it knows, the solver is better and should stay in the product as the fallback and the teacher. The learned planner is worth keeping where rules are added or changed, where many alternatives are wanted (best of 10), and as the base for the language model that reads wishes in words.</p>

<h2><span class="n">6</span>Limits</h2>
<ul>
  <li><b>One seed per run.</b> The McNemar tests cover the sampling of roofs, not the variation between training runs. Small differences between runs (Neufert against Neufert + window on old rules) need several seeds before they are claimed.</li>
  <li><b>Checkpoints are not chosen alike.</b> The Neufert run keeps its best validation step (${ckpt('grpo_neufert').step}), the others their last. The Lara run peaked at ${pc(peak('grpo_lara', 'valAllRules').valAllRules)} on validation at step ${peak('grpo_lara', 'valAllRules').step}; with the same rule it might close part of the gap. Its comparison should be repeated with the same rule for all runs.</li>
  <li><b>The baseline is an adaptation.</b> The reward of Lara et al. was written for floor plans; its graph part was mapped to kinds of furniture and measured as intersection over union, our choice.</li>
  <li><b>The checker trains and judges.</b> The models are measured by the rules they were trained on. The planted faults (section 4.9) show that the checker applies its rules as written, not that the rules are right: the Neufert numbers have not been ticked against the book by a person, and the architects' review (section 4.6), the independent test, has not been done.</li>
  <li><b>Verdicts on an edge.</b> On ${MIRROR.verdictChanged} of ${en(MIRROR.tried)} held-out roofs the verdict on the solver's answer depends on rounding at a dormer edge. A tolerance of a micrometre in the dormer test of <code>shared/engine.js</code> would remove it. It was not applied, because it would make a new checker version, and every number here was measured with the current one (commit ${CHECKER_AT}).</li>
  <li><b>What is not checked.</b> Structure, fire safety, the building permit and daylight are not checked; the deck thickness of 0.20 m is an assumption to be replaced by an engineer's number. The window rule is ours, not a building code.</li>
  <li><b>Real roofs are real only outside.</b> Pitch, span and length are measured; knee wall, dormers, stair and wishes are drawn. Nobody measured these attics inside.</li>
  <li><b>Simple roofs only.</b> One gable roof over a rectangle; irregular outlines are handled elsewhere in pitchWise, not by this model.</li>
</ul>

<h2><span class="n">7</span>Next steps (until 20 January 2027)</h2>
<ol>
  <li>Widen the generated roofs to the range of the real stock (first the width below 5.2 m and above 10.2 m, then pitch under 24°) and train again on the server (about 40 minutes).</li>
  <li>Repeat the four runs with three seeds and the same checkpoint rule for all.</li>
  <li>Send the blind review kit to architects and compare their ratings with the checker.</li>
  <li>Run the Qwen stage 2 test on more roofs, so that its effect can be shown or ruled out.</li>
  <li>Add a second new rule to test RQ2 again.</li>
  <li>A full literature review for the related work.</li>
  <li>Make the dormer test tolerant of rounding (checker version 2), run every result again and report what moves; consider 3 cm instead of 6 cm for a flight touching the deck.</li>
  <li>Have a person tick the Neufert dimensions of <code>shared/neufert.js</code> against the book, page by page.</li>
</ol>

<h2><span class="n">A</span>Appendix: settings</h2>
<p class="tcap"><b>Table A1.</b> Settings of the five runs, as stored in the checkpoints.</p>
${TABLE(['run', 'reward', 'steps or epochs', 'batch', 'learning rate', 'group', 'temperature', 'β (KL)', 'kept', 'last KL', 'minutes'], [
  ['stage 1', 'cross-entropy', `${R0.sft.settings.epochs} epochs`, R0.sft.settings.batch, '6e−4', '—', '—', '—', `epoch ${ckpt('sft').epoch}`, '—', String(Math.round(lastLog('sft').seconds / 60))],
  ...['grpo_sizes', 'grpo_lara', 'grpo_neufert', 'grpo_window'].map((n) => { const a = R0[n].settings; return [M[n].label, a.reward, `${lastLog(n).step} steps`, `${a.tasks} roofs × ${a.group}`, '3e−5', a.group, a.temp, a.beta, `step ${ckpt(n).step}`, lastLog(n).kl, String(sec(n))]; }),
])}
<p class="small">The Neufert run was set to 1,000 steps; its log ends at step 600, and it keeps step ${ckpt('grpo_neufert').step}. Stage 2 always samples at temperature 0.9, clip 0.2, one update per batch, AdamW without weight decay, gradient clipping at 1, 4,000 validation roofs every 50 or 100 steps.</p>
<p class="tcap"><b>Table A2.</b> Stage 1, every two epochs (validation: 1,000 roofs, one answer).</p>
${TABLE(['epoch', 'training loss', 'validation loss', 'validation score', 'buildable', 'every rule'], LOG.sft.map((r) => { const row = [r.epoch, r.trainLoss, r.valLoss, r.valReward, pc(r.valBuildable), pc(r.valAllRules)]; return r.epoch === ckpt('sft').epoch ? hl(row) : row; }))}
<p class="small">The validation loss is lowest at epoch ${LOG.sft.reduce((a, r) => (r.valLoss < a.valLoss ? r : a)).epoch} and then rises while the training loss keeps falling, yet the checker's score is highest at epoch ${ckpt('sft').epoch}: the checkpoint is chosen by the score, not by the loss.</p>

<h2><span class="n">B</span>Appendix: files to reproduce</h2>
${TABLE(['step', 'file or command'], [
  ['Neufert dimensions, checker, reward', '<code>shared/neufert.js</code>, <code>shared/creativeNeufert.js</code>'],
  ['the three other rewards, the reward server', '<code>server/training/reward_server.mjs</code>'],
  ['tasks and roofs', '<code>server/training/creative_task.mjs</code>, <code>generate_creative.mjs</code>'],
  ['model, stage 1, stage 2, final test', '<code>server/training/train_creative.py</code> (<code>sft</code>, <code>grpo --reward neufert|sizes|lara|window</code>, <code>final</code>)'],
  ['the server job of 19 Dec', '<code>server/training/run_creative_server.sh</code>'],
  ['paired comparison', '<code>server/training/compare_rewards.py</code> → <code>out/creative/compare_rewards.json</code>'],
  ['real roofs', '<code>pipeline/analysis/lod2_roofs.py</code>, <code>server/training/real_roofs.mjs</code>, <code>test_real_roofs.py</code>'],
  ['review kit', '<code>server/training/review_kit.mjs</code> → <code>out/review/</code>'],
  ['planted faults and mirrors', '<code>server/training/plant_faults.mjs</code> → <code>out/creative/planted_faults.json</code>'],
  ['results read by this report', '<code>out/creative/results.json</code>, <code>*_log.jsonl</code>, <code>answers_*.jsonl</code>, <code>baseline.json</code>, <code>out/creative_real/</code>, <code>presentation/data/qwen_result.json</code>'],
  ['walk-through notebook', '<code>pipeline/notebooks/41_creative_training_walkthrough.ipynb</code>'],
  ['this report', '<code>node docs/report/build_research.mjs</code>'],
])}

<h2><span class="n">C</span>References</h2>
<div class="refs">
<p>Abouagour, M. &amp; Garyfallidis, E. (2025). ResPlan: a large-scale vector-graph dataset of 17,000 residential floor plans. arXiv 2508.14006.</p>
<p>Barr, E. T., Harman, M., McMinn, P., Shahbaz, M. &amp; Yoo, S. (2015). The oracle problem in software testing: a survey. <i>IEEE Transactions on Software Engineering</i> 41(5), 507–525. doi:10.1109/TSE.2014.2372785 ‡</p>
<p>Chen, T. Y., Kuo, F.-C., Liu, H., Poon, P.-L., Towey, D., Tse, T. H. &amp; Zhou, Z. Q. (2018). Metamorphic testing: a review of challenges and opportunities. <i>ACM Computing Surveys</i> 51(1), 1–27. doi:10.1145/3143561 ‡</p>
<p>Feniche, N. (2026). Who checks the code the AI wrote? Test oracles as headless watchers for AI-generated code and building models. Advanced Theory elective, Master of Integrated Design, TH OWL. Unpublished course paper, 17 December 2026.</p>
<p>Hu, E. J. et al. (2021). LoRA: low-rank adaptation of large language models. arXiv 2106.09685.</p>
<p>Jia, Y. &amp; Harman, M. (2011). An analysis and survey of the development of mutation testing. <i>IEEE Transactions on Software Engineering</i> 37(5), 649–678. doi:10.1109/TSE.2010.62 ‡</p>
<p>Knight, J. C. &amp; Leveson, N. G. (1986). An experimental evaluation of the assumption of independence in multiversion programming. <i>IEEE Transactions on Software Engineering</i> SE-12(1), 96–109. doi:10.1109/TSE.1986.6312924 ‡</p>
<p>Land NRW. LoD2 building models (CityGML), opengeodata.nrw.de, open data; 11 tiles of Detmold.</p>
<p>Lara, Milios, Luo, Sharma, Luo, Beckham, Golemo &amp; Pal (2026). Generative floor plan design with LLMs via reinforcement learning with verifiable rewards. Findings of ACL 2026, 26612–26627. doi:10.18653/v1/2026.findings-acl.1326 ‡; arXiv 2605.14117.</p>
<p>McNemar, Q. (1947). Note on the sampling error of the difference between correlated proportions or percentages. <i>Psychometrika</i> 12(2), 153–157. †</p>
<p>Neufert, E. &amp; Neufert, P. (2012). <i>Architects' Data</i>, 4th edition. Wiley-Blackwell. Only dimensions with page and figure are used.</p>
<p>Qwen Team (2024). Qwen2.5 technical report. arXiv 2412.15115.</p>
<p>Schulman, J., Wolski, F., Dhariwal, P., Radford, A. &amp; Klimov, O. (2017). Proximal policy optimization algorithms. arXiv 1707.06347. †</p>
<p>Shao, Z. et al. (2024). DeepSeekMath: pushing the limits of mathematical reasoning in open language models (GRPO). arXiv 2402.03300.</p>
<p>Tancik, M. et al. (2020). Fourier features let networks learn high frequency functions in low dimensional domains. NeurIPS 2020. arXiv 2006.10739. †</p>
<p>van Engelenburg, C. et al. (2024). MSD: a benchmark dataset for floor plan generation of building complexes. ECCV 2024. arXiv 2407.10121.</p>
<p class="small" style="text-indent:0;padding:0;margin-top:5pt">† Added from memory for this report; check against the source before citing. ‡ Details taken from the reference list of Feniche (2026).</p>
</div>

<h2><span class="n">D</span>AI-use note</h2>
<p class="small">This report was compiled by Claude (Anthropic, Claude Opus 5.5) at the request of the project owner, from the project's code and result files. Claude also wrote much of the training code and ran the experiments under the owner's direction. The report records the method and the results; it is not the text of a paper. Every number is read from the files in Appendix B by <code>docs/report/build_research.mjs</code>.</p>
</body></html>`;

const out = path.join(HERE, WEB ? 'pitchwise-research-approach.web.html' : 'pitchwise-research-approach.html');
fs.writeFileSync(out, html);
if (WEB) { if (/file:\/\//.test(html)) throw new Error('the web page must not name local files'); process.exit(0); }
console.log('html', (html.length / 1e3).toFixed(0), 'KB', '| examples', EX1.task, EX2.task, EX3.task, '| solver blocks', solverBlocks, 'of', withDormers.length);
if (!process.argv.includes('--html')) {
  const browsers = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'];
  const exe = browsers.find((b) => fs.existsSync(b));
  if (!exe) throw new Error('no Edge or Chrome found to print the PDF');
  const pdf = path.join(HERE, 'pitchWise-research-approach-19Dec2026.pdf'), prof = path.join(process.env.TEMP || HERE, 'pw-research-print');
  execFileSync(exe, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--user-data-dir=${prof}`, '--virtual-time-budget=15000', `--print-to-pdf=${pdf}`, pathToFileURL(out).href], { stdio: 'ignore', timeout: 120000 });
  console.log('pdf', (fs.statSync(pdf).size / 1e3).toFixed(0), 'KB', pdf);
}
