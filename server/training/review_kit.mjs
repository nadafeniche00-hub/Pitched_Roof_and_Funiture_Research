// A blind review for architects: is what our Neufert check passes really usable, and is what it fails really wrong? The answer to "the test is circular".
// 12 real roofs (real_roofs.mjs, inside the training range, all with a mezzanine wanted): for each, three proposals in plan and section, in a random order as A, B, C:
//   the engine's solver, the compact model trained with the Neufert reward (test_real_roofs.py answers), and the app's earlier rule (creative_baseline.mjs).
// Half of the roofs are ones where the model fails our check, so the reviewers see wrong proposals too. Nobody on the page is told which is which.
//
//   node server/training/review_kit.mjs   -> server/training/out/review/architect-review.html (the page: send it, or publish it)
//                                            server/training/out/review/key.json (which letter is which, and our check's verdict: NOT for the reviewers)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dormerRect, sanitizeRoom, stairRect } from '../../shared/engine.js';
import { creativeSpace } from '../../shared/roofOptions.js';
import { inside, rewardCreative } from '../../shared/creativeNeufert.js';
import { mulberry } from './creative_task.mjs';

const OUT = new URL('./out/review/', import.meta.url), REAL = new URL('./out/creative_real/', import.meta.url), N = 12, rng = mulberry(4711);
const rows = (u) => readFileSync(u, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const tasks = rows(new URL('tasks.jsonl', REAL)).filter((t) => t.ok && t.inRange && t.targets?.loft);
const model = new Map(rows(new URL('answers_grpo_neufert.jsonl', REAL)).map((a) => [a.task, a]));
const earlier = (t) => {
  const room = sanitizeRoom(t.room), b = inside(room), old = creativeSpace(room).proposal;
  const storage = old.storage.map((s) => ({ ...s, use: s.height > 0.9 ? 'shelves' : 'drawers', y0: Math.max(s.y0, b.y0), y1: Math.min(s.y1, b.y1) }));
  return { storage, mezzanine: old.mezzanine ? { ...old.mezzanine, y1: Math.min(old.mezzanine.y1, b.y1), use: t.targets.loft.use } : null };
};
const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pass = shuffle(tasks.filter((t) => model.get(t.task)?.ok)).slice(0, N / 2), fail = shuffle(tasks.filter((t) => model.get(t.task) && !model.get(t.task).ok)).slice(0, N / 2);
const chosen = shuffle([...pass, ...fail]);

// ---------------------------------------------------------------- drawings
const r1 = (v) => Math.round(v * 10) / 10, esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const FILL = { drawers: '#3f6fb5', shelves: '#6d93c9', wardrobe: '#dd8a4b', bed: '#c4504b', desk: '#7a6a58' };
const WAY = { stair: 'stair', alternating: 'alternating tread stair', steep: 'steep stair', ladder: 'loft ladder' };
function plan(room, p, W = 270, H = 270) {
  const s = Math.min((W - 40) / room.width, (H - 40) / room.depth), ox = 20, oy = 20, X = (x) => ox + x * s, Y = (y) => oy + y * s, b = inside(room), tan = Math.tan((room.pitch * Math.PI) / 180);
  const g = [`<rect x="${X(0)}" y="${Y(0)}" width="${room.width * s}" height="${room.depth * s}" fill="#f4f2ee" stroke="#14161c" stroke-width="1.5"/>`, `<rect x="${X(b.x0)}" y="${Y(b.y0)}" width="${(b.x1 - b.x0) * s}" height="${(b.y1 - b.y0) * s}" fill="#fff" stroke="#14161c" stroke-width="0.8"/>`];
  for (const h of [1, 2]) if (h > room.kneeWall) { const d = (h - room.kneeWall) / tan; if (d < room.width / 2) for (const x of [d, room.width - d]) g.push(`<line x1="${X(x)}" y1="${Y(b.y0)}" x2="${X(x)}" y2="${Y(b.y1)}" stroke="#999" stroke-dasharray="${h === 1 ? '2 3' : '6 3'}"/>`); }
  for (const d of room.dormers) { const r = dormerRect(room, d); g.push(`<rect x="${X(r[0])}" y="${Y(r[1])}" width="${(r[2] - r[0]) * s}" height="${(r[3] - r[1]) * s}" fill="#cfe0f5" stroke="#3f6fb5"/>`); }
  const st = stairRect(room); if (st) g.push(`<rect x="${X(st[0])}" y="${Y(st[1])}" width="${(st[2] - st[0]) * s}" height="${(st[3] - st[1]) * s}" fill="none" stroke="#14161c"/><path d="M${X(st[0])} ${Y(st[1])}L${X(st[2])} ${Y(st[3])}M${X(st[2])} ${Y(st[1])}L${X(st[0])} ${Y(st[3])}" stroke="#14161c" stroke-width="0.6"/>`);
  for (const u of p.storage || []) {
    const x0 = u.side === 'left' ? b.x0 : b.x1 - u.depth;
    g.push(`<rect x="${X(x0)}" y="${Y(u.y0)}" width="${u.depth * s}" height="${(u.y1 - u.y0) * s}" fill="${FILL[u.use] || '#888'}" fill-opacity="0.75" stroke="#14161c" stroke-width="0.6"><title>${esc(`${u.use}, ${r1(u.y1 - u.y0)} m long, ${u.depth} m deep, ${u.height} m high`)}</title></rect>`);
  }
  const m = p.mezzanine;
  if (m) {
    g.push(`<rect x="${X(m.x0)}" y="${Y(m.y0)}" width="${(m.x1 - m.x0) * s}" height="${(m.y1 - m.y0) * s}" fill="url(#hatch)" stroke="#dd8a4b" stroke-width="1.5"/>`);
    if (m.access) g.push(`<rect x="${X(m.access.x0)}" y="${Y(m.access.y0)}" width="${(m.access.x1 - m.access.x0) * s}" height="${(m.access.y1 - m.access.y0) * s}" fill="#14161c" fill-opacity="0.25" stroke="#14161c"/>`);
  }
  g.push(`<line x1="${X(0)}" y1="${H - 6}" x2="${X(1)}" y2="${H - 6}" stroke="#14161c" stroke-width="2"/><text x="${X(1) + 4}" y="${H - 3}" font-size="9">1 m</text>`);
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="plan">${g.join('')}</svg>`;
}
function section(room, p, W = 300, H = 228) {
  const m = p.mezzanine, yc = m ? (m.y0 + m.y1) / 2 : room.depth / 2, tan = Math.tan((room.pitch * Math.PI) / 180), ridge = Math.min(room.maxHeight, room.kneeWall + tan * room.width / 2);
  const s = Math.min((W - 30) / room.width, (H - 52) / Math.max(ridge, 2.5)), ox = 15, base = H - 34, X = (x) => ox + x * s, Z = (z) => base - z * s, b = inside(room);
  const xr = Math.min(room.width / 2, (room.maxHeight - room.kneeWall) / tan);
  const roof = [[0, room.kneeWall], [xr, room.kneeWall + tan * xr], [room.width - xr, room.kneeWall + tan * xr], [room.width, room.kneeWall]].map(([x, z]) => `${X(x)},${Z(z)}`).join(' ');
  const g = [`<polygon points="${X(0)},${Z(0)} ${roof} ${X(room.width)},${Z(0)}" fill="#fff" stroke="#14161c" stroke-width="1.5"/>`];
  for (const u of p.storage || []) if (u.y0 <= yc && u.y1 >= yc) { const x0 = u.side === 'left' ? b.x0 : b.x1 - u.depth; g.push(`<rect x="${X(x0)}" y="${Z(u.height)}" width="${u.depth * s}" height="${u.height * s}" fill="${FILL[u.use] || '#888'}" fill-opacity="0.75" stroke="#14161c" stroke-width="0.6"/>`); }
  if (m && m.deckHeight) {
    g.push(`<rect x="${X(m.x0)}" y="${Z(m.deckHeight)}" width="${(m.x1 - m.x0) * s}" height="${0.2 * s}" fill="#dd8a4b" stroke="#14161c" stroke-width="0.6"/>`);
    if (m.access && m.access.x0 != null) { const ax = (m.access.x0 + m.access.x1) / 2, edge = Math.abs(ax - m.x0) < Math.abs(ax - m.x1) ? m.x0 : m.x1; g.push(`<line x1="${X(ax)}" y1="${Z(0)}" x2="${X(edge)}" y2="${Z(m.deckHeight)}" stroke="#14161c" stroke-width="1.2" stroke-dasharray="3 2"/>`); }
  }
  const fig = (x) => `<g stroke="#999" stroke-width="1" fill="none"><circle cx="${X(x)}" cy="${Z(1.62)}" r="${0.11 * s}"/><line x1="${X(x)}" y1="${Z(1.5)}" x2="${X(x)}" y2="${Z(0.85)}"/><line x1="${X(x)}" y1="${Z(0.85)}" x2="${X(x - 0.15)}" y2="${Z(0)}"/><line x1="${X(x)}" y1="${Z(0.85)}" x2="${X(x + 0.15)}" y2="${Z(0)}"/></g>`;
  g.push(fig(room.width / 2 + (m ? 0 : 0.6)));
  g.push(`<text x="${X(0)}" y="${H - 18}" font-size="10">section across the roof, person 1.75 m</text><text x="${X(0)}" y="${H - 5}" font-size="10">knee wall ${room.kneeWall} m · ridge ${r1(ridge)} m · pitch ${room.pitch}°</text>`);
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="section">${g.join('')}</svg>`;
}
const listing = (p) => {
  const u = (p.storage || []).map((s) => `${s.use} on the ${s.side}, ${r1(s.y1 - s.y0)} m long, ${s.depth} m deep, ${s.height} m high`);
  const m = p.mezzanine;
  return [...u, m ? `mezzanine for ${m.use}, ${r1(m.x1 - m.x0)} x ${r1(m.y1 - m.y0)} m, deck top at ${m.deckHeight} m, way up: ${m.access ? WAY[m.access.type] || m.access.type : 'none drawn'}` : 'no mezzanine'];
};
const brief = (w) => [`about ${w.storage_m3} m³ of storage in the low eaves`, w.hang_m ? `${w.hang_m} m of hanging clothes` : null, w.bed ? 'a bed' : null, w.desk ? 'a desk' : null, w.loft ? `a mezzanine to ${w.loft.use === 'work' ? 'work on' : w.loft.use === 'sleep' ? 'sleep on' : 'store things'} (about ${w.loft.area} m²)` : null].filter(Boolean).join(', ');

// ---------------------------------------------------------------- page and key
const key = [], cards = chosen.map((t, i) => {
  const room = sanitizeRoom(t.room), from = shuffle([['engine solver', t.solution], ['model, Neufert reward', model.get(t.task).one], ['earlier rule', earlier(t)]]);
  const letters = from.map(([src, p], k) => {
    const c = rewardCreative(room, t.wish, p, t.targets).check;
    return { letter: 'ABC'[k], source: src, passesOurCheck: c.ok, buildable: c.gate, problems: [...c.errors, ...c.neufert].slice(0, 6), p };
  });
  key.push({ roof: i + 1, task: t.task, real: t.real, letters: letters.map(({ p, ...x }) => x) });
  const q = (name, opts) => opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}"> ${l}</label>`).join(' ');
  return `<section class="roof" id="roof${i + 1}"><h2>Attic ${i + 1} of ${N}</h2>
<p class="brief">Inner size ${room.width} × ${room.depth} m, pitch ${room.pitch}°, knee wall ${room.kneeWall} m, ${room.dormers.length ? `${room.dormers.length} dormer${room.dormers.length > 1 ? 's' : ''}` : 'no dormer'}. The household wants ${esc(brief(t.wish))}.</p>
${letters.map((x) => `<div class="prop"><h3>Proposal ${x.letter}</h3><div class="draw">${plan(room, x.p)}${section(room, x.p)}</div><ul>${listing(x.p).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
<div class="q"><b>Could it be built and used as drawn?</b> ${q(`r${i + 1}${x.letter}_use`, [['yes', 'yes'], ['changes', 'with small changes'], ['no', 'no']])}</div>
<div class="q"><b>How useful is the storage?</b> ${q(`r${i + 1}${x.letter}_storage`, [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']])} <span class="hint">1 useless, 5 very useful</span></div>
<div class="q"><b>Is the mezzanine usable for what it is labelled?</b> ${q(`r${i + 1}${x.letter}_mezz`, [['yes', 'yes'], ['no', 'no'], ['none', 'none drawn']])}</div>
<div class="q"><b>What is wrong, if anything?</b> <input type="text" name="r${i + 1}${x.letter}_why" size="60"></div></div>`).join('')}
<div class="q pick"><b>Which one would you build?</b> ${q(`r${i + 1}_pick`, [['A', 'A'], ['B', 'B'], ['C', 'C'], ['none', 'none of them']])}</div></section>`;
});
const legend = Object.entries(FILL).map(([k, c]) => `<span class="sw" style="background:${c}"></span>${k}`).join(' ');
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Attic storage and mezzanines: a blind review</title>
<style>body{font-family:system-ui,sans-serif;max-width:1000px;margin:24px auto;padding:0 16px;color:#14161c;line-height:1.45}h1{font-size:24px}.roof{border-top:3px solid #14161c;margin-top:28px;padding-top:6px}.prop{border:1px solid #ccc;border-radius:6px;padding:10px 12px;margin:12px 0}.draw{display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end}.q{margin:6px 0}.q label{margin-right:10px;white-space:nowrap}.hint{color:#666;font-size:13px}.brief{background:#f4f2ee;padding:8px 10px;border-radius:6px}.sw{display:inline-block;width:12px;height:12px;margin:0 4px 0 12px;vertical-align:-1px}.bar{position:sticky;top:0;background:#fff;padding:8px 0;border-bottom:1px solid #ddd;z-index:2}button{font:inherit;padding:6px 12px;margin-right:8px}ul{margin:6px 0 6px 18px;font-size:14px}</style></head><body>
<h1>Attic storage and mezzanines: a blind review</h1>
<p>For each of ${N} real attics you see three proposals, A, B and C, for storage in the eaves and a mezzanine under the ridge, in plan and in section. Please judge each one as you would in practice: could it be built and used as drawn? There are no right answers, and the proposals come from different methods that are not named. About 25 minutes. Your answers stay in this browser until you download them; no names are asked.</p>
<p class="hint">Plan: dashed lines mark 1.0 m (short dashes) and 2.0 m (long dashes) of clear height, the crossed box is the stair opening, blue boxes at the sides are dormers, the hatched area is the mezzanine and the grey box its way up. Colours: ${legend}.</p>
<div class="bar"><label>Years in practice: <select name="years"><option value="">–</option><option>student</option><option>0-5</option><option>5-15</option><option>15+</option></select></label> <button id="dl">Download my answers (CSV)</button><button id="cp">Copy my answers</button><span id="done" class="hint"></span></div>
<svg width="0" height="0" style="position:absolute"><defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fbe9dc"/><line x1="0" y1="0" x2="0" y2="6" stroke="#dd8a4b" stroke-width="1.5"/></pattern></defs></svg>
${cards.join('\n')}
<script>
const K='attic-review-v1', form=()=>[...document.querySelectorAll('input,select')];
const save=()=>{const o={};for(const e of form()){if(e.type==='radio'){if(e.checked)o[e.name]=e.value}else o[e.name]=e.value}try{localStorage.setItem(K,JSON.stringify(o))}catch(_){}const n=Object.keys(o).filter(k=>/_use$|_pick$/.test(k)).length;document.getElementById('done').textContent=n+' of ${N * 4} main answers given';return o};
try{const o=JSON.parse(localStorage.getItem(K)||'{}');for(const e of form()){if(!(e.name in o))continue;if(e.type==='radio')e.checked=e.value===o[e.name];else e.value=o[e.name]}}catch(_){}
document.addEventListener('change',save);document.addEventListener('input',save);save();
const csv=()=>{const o=save();return 'question,answer\\n'+Object.entries(o).map(([k,v])=>k+',"'+String(v).replace(/"/g,'""')+'"').join('\\n')};
document.getElementById('dl').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv()],{type:'text/csv'}));a.download='attic-review-answers.csv';a.click()};
document.getElementById('cp').onclick=async()=>{try{await navigator.clipboard.writeText(csv());document.getElementById('done').textContent='copied: paste it into an e-mail'}catch(_){document.getElementById('done').textContent='copy did not work: use the download'}};
</script></body></html>`;
mkdirSync(OUT, { recursive: true });
writeFileSync(new URL('architect-review.html', OUT), html);
writeFileSync(new URL('key.json', OUT), JSON.stringify({ note: 'which letter is which, and our check verdict. Not for the reviewers.', roofs: key }, null, 2));
const tally = (src) => key.flatMap((k) => k.letters).filter((x) => x.source === src);
console.log(JSON.stringify({ roofs: key.length, passOurCheck: Object.fromEntries(['engine solver', 'model, Neufert reward', 'earlier rule'].map((s) => [s, `${tally(s).filter((x) => x.passesOurCheck).length} of ${tally(s).length}`])), bytes: html.length }));
