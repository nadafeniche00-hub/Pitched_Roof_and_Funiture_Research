// pitchWise: the layout variants of the optimization space, as a deck module (12 slides) in the nada_presentations style.
//   node presentation/build-variants.mjs        (needs server/training/out/ from server/training/generate_variants.mjs)
// Writes presentation/pitchwise-variants.src.html, .html (stand-alone) and .fragment.html (for the Artifact tool).
// Every number comes from server/training/out/summary.json, variants.jsonl, pairs.jsonl and shared/lod2Patterns.json; the floor plans are drawn from the stored layouts.
import fs from 'node:fs';
import { sanitizeRoom, dormerRect } from '../shared/engine.js';
import { resolveDormer } from '../shared/params.js';
import { roofOptions, usableShare, mezzanineOptions } from '../server/training/roof_options.mjs';
const HOME = new URL('..', import.meta.url), P = (p) => new URL(p, HOME);
const TEMPLATE = (() => {
  try { return fs.readFileSync('C:/Users/nadaf/.claude/skills/nada_presentations/template.src.html', 'utf8'); }
  catch { return fs.readFileSync(P('presentation/proposal-deck.src.html'), 'utf8'); }
})();
const OUT = P('server/training/out/');
const summary = JSON.parse(fs.readFileSync(new URL('summary.json', OUT), 'utf8'));
const ranker = (() => { try { return JSON.parse(fs.readFileSync(new URL('ranker_results.json', OUT), 'utf8')); } catch { return null; } })();
const v2Summary = (() => { try { return JSON.parse(fs.readFileSync(new URL('v2/summary.json', OUT), 'utf8')); } catch { return null; } })();
const v2Ranker = (() => { try { return JSON.parse(fs.readFileSync(new URL('v2/ranker_results.json', OUT), 'utf8')); } catch { return null; } })();
const bench = (() => { try { return JSON.parse(fs.readFileSync(P('server/eval/agent_bench_results.json'), 'utf8')); } catch { return null; } })();
const lod = JSON.parse(fs.readFileSync(P('shared/lod2Patterns.json'), 'utf8'));
const tasks = fs.readFileSync(new URL('variants.jsonl', OUT), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const pairs = fs.readFileSync(new URL('pairs.jsonl', OUT), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const fmt = (n) => n.toLocaleString('en-US');
const FILL = { bedroom: '#c9d8ee', child: '#dfe8f5', study: '#b7c9e6', living: '#f4d9bf', kitchen: '#f8e6d3', bath: '#efc7c4', wc: '#f5dad8', storage: '#e6e8ec', hall: '#f3f4f6' };
const SHORT = { bedroom: 'bed', child: 'child', study: 'study', living: 'living', kitchen: 'kitchen', bath: 'bath', wc: 'wc', storage: 'store', hall: 'hall' };
const band = (s) => (s >= 0.85 ? 'var(--b)' : s >= 0.7 ? 'var(--o)' : 'var(--m)');

// one floor plan as inline SVG: rooms by type, the ridge dashed in the middle (x runs across the slope)
function planSvg(plan, W, H, { labels = true, sw = 3, fs = 15, edge = false } = {}) {
  const w = plan.footprint.w, d = plan.footprint.d, s = Math.min((W - 8) / w, (H - 8) / d), ox = (W - w * s) / 2, oy = (H - d * s) / 2;
  const rooms = plan.rooms.map((r) => {
    const x = ox + r.x * s, y = oy + r.y * s, rw = r.w * s, rh = r.d * s;
    const t = labels && rw > 62 && rh > 26 ? `<text x="${(x + rw / 2).toFixed(1)}" y="${(y + rh / 2 + fs / 3).toFixed(1)}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="#14161c">${SHORT[r.type] || r.type}</text>` : '';
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${edge ? 'none' : FILL[r.type] || '#eee'}" stroke="${edge ? '#fff' : '#14161c'}" stroke-width="${sw}"/>${edge ? '' : t}`;
  }).join('');
  const rx = (ox + (w * s) / 2).toFixed(1);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block"${edge ? ' shape-rendering="crispEdges"' : ''}>${rooms}<line x1="${rx}" y1="${(oy - 3).toFixed(1)}" x2="${rx}" y2="${(oy + d * s + 3).toFixed(1)}" stroke="${edge ? '#8b93a1' : '#c4504b'}" stroke-width="${edge ? 1 : 2}" stroke-dasharray="7 6" opacity=".75"/></svg>`;
}
const chips = (room, brief) => `<span class="chip" style="--c:var(--b)">${room.width} × ${room.depth} m</span><span class="chip" style="--c:var(--o)">${room.pitch}° · knee ${room.kneeWall} m</span><span class="chip" style="--c:var(--m)">${room.dormers.length} dormer${room.dormers.length === 1 ? '' : 's'}</span>${brief.rooms.map((r) => `<span class="chip">${SHORT[r.type]} ${r.area}</span>`).join('')}`;
const spread = (rows, n) => { const idx = [...new Set(Array.from({ length: n }, (_, k) => Math.round((k * (rows.length - 1)) / (n - 1))))]; return idx.map((i) => ({ ...rows[i], rank: i + 1 })); };


// a roof as a small axonometric (isometric, x across the slope, y along the ridge, z up): cut away so that the floor shows its three height zones
// (blue: 2.0 m and higher, counted in full; orange: 1.0 to 2.0 m, counted half; red: under 1.0 m, not counted: WoFlV), the far slope and gable in grey, the near ones as wire, dormers as boxes.
function axoSvg(room, W, H, { sw = 2, edge = false, creative = null, delay = 0 } = {}) {
  const w = room.width, d = room.depth, k = room.kneeWall, t = Math.tan((room.pitch * Math.PI) / 180), top = Math.min(room.maxHeight, k + t * (w / 2));
  const xa = Math.min(w / 2, Math.max(0, (2 - k) / t)), xb = Math.min(xa, Math.max(0, (1 - k) / t));
  const sh = [];
  const add = (pts, fill, op = 1, stroke = '#14161c', dash = '', width = sw, anim = null) => sh.push({ pts, fill, op, stroke, dash, width, anim });
  const box = (x0, y0, z0, x1, y1, z1, cs, anim) => { add([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], cs[0], 1, '#14161c', '', sw, anim); add([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], cs[1], 1, '#14161c', '', sw, anim); add([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], cs[2], 1, '#14161c', '', sw, anim); };
  const ORANGE = ['#f4d9bf', '#f8e6d3', '#fff7ee'], BLUE = ['#b7c9e6', '#c9d8ee', '#e4ecf7'];
  add([[0, 0, 0], [0, 0, k], [w / 2, 0, top], [w, 0, k], [w, 0, 0]], '#eef0f4');
  add([[0, 0, k], [0, d, k], [w / 2, d, top], [w / 2, 0, top]], '#e2e6ee');
  const strips = [[0, xb, '#efc7c4'], [xb, xa, '#f4d9bf'], [xa, w - xa, '#c9d8ee'], [w - xa, w - xb, '#f4d9bf'], [w - xb, w, '#efc7c4']];
  for (const [x0, x1, f] of strips) if (x1 - x0 > 0.01) add([[x0, 0, 0], [x1, 0, 0], [x1, d, 0], [x0, d, 0]], f, 1, f === '#c9d8ee' ? '#14161c' : '#14161c', '', 1);
  add([[w, 0, 0], [w, d, 0], [w, d, k], [w, 0, k]], '#ffffff', 0.35);
  add([[w, 0, k], [w, d, k], [w / 2, d, top], [w / 2, 0, top]], '#ffffff', 0.12, '#14161c', '6 5', sw * 0.8);
  add([[0, d, 0], [0, d, k], [w / 2, d, top], [w, d, k], [w, d, 0]], '#ffffff', 0.1, '#14161c', '6 5', sw * 0.8);
  for (const dm of room.dormers) {
    const [x0, y0, x1, y1] = dormerRect(room, dm), h = resolveDormer(room, dm).height, z0 = k;
    add([[x1, y0, z0], [x1, y1, z0], [x1, y1, h], [x1, y0, h]], '#f4d9bf');
    add([[x0, y1, z0], [x1, y1, z0], [x1, y1, h], [x0, y1, h]], '#f8e6d3');
    add([[x0, y0, h], [x1, y0, h], [x1, y1, h], [x0, y1, h]], '#fff7ee');
  }

  if (creative) { // storage cabinets slide in, the mezzanine deck rises, then posts, rail, ladder and bed appear (CSS .an, one after the other from `delay` seconds)
    const cs = creative, W_ = w;
    cs.storage.forEach((b, i) => { const x0 = b.side === 'left' ? 0 : W_ - b.depth, x1 = b.side === 'left' ? b.depth : W_; box(x0, b.y0, 0, x1, b.y1, b.height, ORANGE, { delta: [b.side === 'left' ? 1.4 : -1.4, 0, 0], d: delay + 0.3 + i * 0.25 }); });
    const m = cs.mezzanine;
    if (m) {
      const dk = m.deckHeight, xc = (m.x0 + m.x1) / 2, t1 = delay + 1.6;
      box(m.x0, m.y0, dk - 0.15, m.x1, m.y1, dk, BLUE, { delta: [0, 0, -dk], d: t1 });
      for (const [px, py] of [[m.x0, m.y0], [m.x1, m.y0], [m.x0, m.y1], [m.x1, m.y1]]) add([[px, py, 0], [px, py, dk - 0.15]], 'none', 1, '#14161c', '', sw, { delta: [0, 0, 0], d: t1 + 1.0 });
      add([[m.x0, m.y0, dk], [m.x0, m.y0, dk + 0.9], [m.x1, m.y0, dk + 0.9], [m.x1, m.y0, dk]], 'none', 1, '#14161c', '', sw, { delta: [0, 0, -0.4], d: t1 + 1.4 });
      for (const lx of [xc - 0.25, xc + 0.25]) add([[lx, m.y0 - 0.7, 0], [lx, m.y0, dk]], 'none', 1, '#14161c', '', sw, { delta: [0, 0, 0], d: t1 + 1.7 });
      for (let k = 1; k <= 4; k++) add([[xc - 0.25, m.y0 - 0.7 + (0.7 * k) / 5, (dk * k) / 5], [xc + 0.25, m.y0 - 0.7 + (0.7 * k) / 5, (dk * k) / 5]], 'none', 1, '#14161c', '', sw, { delta: [0, 0, 0], d: t1 + 1.8 });
      box(Math.max(m.x0 + 0.2, xc - 0.7), Math.min(m.y1 - 0.2, m.y0 + 2.4) - 1.9, dk, Math.min(m.x1 - 0.2, xc + 0.7), Math.min(m.y1 - 0.2, m.y0 + 2.4), dk + 0.4, ORANGE, { delta: [0, 0, 0.7], d: t1 + 2.1 });
    }
  }
  add([[w / 2, 0, top], [w / 2, d, top]], 'none', 1, '#c4504b', '', sw * 1.6);
  const c = Math.cos(Math.PI / 6), P = ([x, y, z]) => [(x - y) * c, (x + y) * 0.5 - z];
  const all = sh.flatMap((q) => q.pts.map(P)), x0 = Math.min(...all.map((a) => a[0])), x1 = Math.max(...all.map((a) => a[0])), y0 = Math.min(...all.map((a) => a[1])), y1 = Math.max(...all.map((a) => a[1]));
  const sc = Math.min((W - 10) / (x1 - x0), (H - 10) / (y1 - y0)), ox = (W - (x1 - x0) * sc) / 2 - x0 * sc, oy = (H - (y1 - y0) * sc) / 2 - y0 * sc;
  const vec = ([a, b, cz]) => { const [xa, ya] = P([0, 0, 0]), [xb, yb] = P([a, b, cz]); return [(xb - xa) * sc, (yb - ya) * sc]; };
  const body = sh.map((q) => {
    const pts = q.pts.map(P).map(([a, b]) => `${(a * sc + ox).toFixed(1)},${(b * sc + oy).toFixed(1)}`).join(' ');
    const fill = edge ? 'none' : q.fill, stroke = edge ? (q.stroke === '#c4504b' ? '#8b93a1' : '#fff') : q.stroke;
    const el = q.pts.length === 2 || q.fill === 'none' && q.pts.length > 4 ? `<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="${q.width}" stroke-linecap="round"/>` : `<polygon points="${pts}" fill="${fill}" fill-opacity="${q.op}" stroke="${stroke}" stroke-width="${q.width}" stroke-linejoin="round"${q.dash ? ` stroke-dasharray="${q.dash}"` : ''}/>`;
    if (!q.anim) return el;
    const [tx, ty] = vec(q.anim.delta);
    return `<g class="an" style="--tx:${tx.toFixed(1)}px; --ty:${ty.toFixed(1)}px; --d:${q.anim.d.toFixed(2)}s">${el}</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block"${edge ? ' shape-rendering="geometricPrecision"' : ''}>${body}</svg>`;
}
const pct = (v) => Math.round(v * 100);
const dpts = (v) => (v >= 0 ? '+' : '−') + Math.abs(Math.round(v * 100)) + ' pts';
const dcol = (v, eps = 0.01) => (v > eps ? 'var(--b)' : v < -eps ? 'var(--m)' : 'var(--mute)');

// tasks for the variant sheets: test split, at least 8 layouts, a wide score range, different numbers of rooms
const test = tasks.filter((t) => t.set === 'test' && t.candidates.length >= 8 && t.candidates[0].score - t.candidates[t.candidates.length - 1].score >= 0.1);
const sheets = [];
for (const k of [3, 4, 5, 6]) { const t = test.filter((x) => x.brief.rooms.length === k && !sheets.includes(x)).sort((a, b) => (b.candidates[0].score - b.candidates.at(-1).score) - (a.candidates[0].score - a.candidates.at(-1).score))[0]; if (t) sheets.push(t); }

function sheetSlide(t, n, id) {
  const cs = spread(t.candidates, 8), best = t.candidates[0].score, worst = t.candidates.at(-1).score;
  const cells = cs.map((c, i) => `<div class="card cell pop" style="--i:${i + 3}; --c:${band(c.score)}"><div class="rk">${c.rank === 1 ? '#1 best' : '#' + c.rank + ' of ' + t.candidates.length}</div>${planSvg(c.plan, 360, 250)}<div class="sc" style="color:${band(c.score)}">${c.score.toFixed(2)}</div><div class="bar"><i style="width:${Math.round(c.score * 100)}%; background:${band(c.score)}"></i></div></div>`).join('');
  return `<!-- sheet ${id} -->
<section class="slide" id="${id}">
  <div class="tag pop" style="--i:0">Variants · ${t.task} · test split · ${t.candidates.length} layouts found</div>
  <h2 class="pop" style="--i:1"><span class="kb">${t.brief.rooms.length} rooms</span>, one roof, <span class="km">${(best - worst).toFixed(2)}</span> apart</h2>
  <div class="abs pop cl" style="--i:2; left:90px; top:212px; width:1740px">${chips(t.room, t.brief)}</div>
  <div class="abs sheet" style="left:90px; top:290px; width:1740px">${cells}</div>
</section>`;
}

// wall: five tasks, one row each, all layouts side by side
const wallTasks = tasks.filter((t) => t.set === 'test' && t.candidates.length >= 8).sort((a, b) => b.candidates.length - a.candidates.length).slice(0, 5);
const wall = wallTasks.map((t, r) => `<div class="wr pop" style="--i:${r + 3}"><div class="wl"><b>${t.room.width}×${t.room.depth}</b><br>${t.room.pitch}° · ${t.brief.rooms.length} rooms</div>${t.candidates.slice(0, 8).map((c) => `<div class="wc"><div style="border:3px solid #14161c; box-shadow:5px 5px 0 ${band(c.score)}; background:#fff">${planSvg(c.plan, 170, 104, { labels: false, sw: 1.6 })}</div><div class="ws" style="color:${band(c.score)}">${c.score.toFixed(2)}</div></div>`).join('')}</div>`).join('');

// score spread of all layouts
const all = tasks.flatMap((t) => t.candidates.map((c) => c.score));
const bins = Array.from({ length: 12 }, (_, i) => ({ lo: 0.4 + i * 0.05, n: 0 })); all.forEach((s) => { bins[Math.min(11, Math.max(0, Math.floor((s - 0.4) / 0.05)))].n++; });
const bmax = Math.max(...bins.map((b) => b.n));
const hist = `<svg viewBox="0 0 1000 480" width="1000" height="480">${bins.map((b, i) => { const h = (b.n / bmax) * 380, x = 20 + i * 80, c = band(b.lo + 0.025); return `<rect class="pop" style="--i:${i / 3 + 3}" x="${x}" y="${420 - h}" width="64" height="${h}" fill="${c}" stroke="#14161c" stroke-width="4"/><text x="${x + 32}" y="458" text-anchor="middle" font-size="20" font-weight="800" fill="#5d626b">${b.lo.toFixed(2)}</text><text x="${x + 32}" y="${410 - h}" text-anchor="middle" font-size="20" font-weight="800" fill="#14161c">${fmt(b.n)}</text>`; }).join('')}<line x1="10" y1="420" x2="990" y2="420" stroke="#14161c" stroke-width="4"/></svg>`;

// the pair: best against worse of one test task
const pr = pairs.filter((p) => p.set === 'test').sort((a, b) => (b.chosen_score - b.rejected_score) - (a.chosen_score - a.rejected_score))[0];
const prTask = tasks.find((t) => t.task === pr.task), cj = JSON.parse(pr.chosen), rj = JSON.parse(pr.rejected);

const stat = (icon, col, big, small) => `<div class="card pop" style="--c:var(--${col})"><div class="row" style="justify-content:flex-start; gap:22px"><div class="pc s" style="--c:var(--${col})"><i data-ico="${icon}" data-size="64"></i></div><div><div class="big k${col}" style="font-size:56px">${big}</div></div></div><p class="t" style="margin-top:16px; font-size:28px">${small}</p></div>`;
const arrow = '<svg class="arrow" viewBox="0 0 90 40" fill="none" stroke="#14161c" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 20H80M62 6L80 20L62 34"/></svg>';
const step = (i, icon, col, title, sub) => `<div class="tile pop" style="--i:${i}; width:300px"><div class="pc" style="--c:var(--${col})"><i data-ico="${icon}" data-size="90"></i></div><h3 style="font-size:30px">${title}</h3><p class="small" style="margin-top:8px">${sub}</p></div>`;
const g = lod;


// roof shapes: 12 roofs of the test split from flat to steep, usable share now and after the best change
const shapeTasks = (() => { const L = tasks.filter((t) => t.set === 'test').sort((a, b) => a.room.pitch - b.room.pitch); return Array.from({ length: 12 }, (_, i) => L[Math.round((i * (L.length - 1)) / 11)]); })();
const shapes = shapeTasks.map((t) => { const room = sanitizeRoom(t.room), o = roofOptions(room, t.brief), b = o.options.find((x) => x.id === o.bestOption); return { t, room, o, b }; });
const shapeCells = shapes.map(({ t, o, b }, i) => `<div class="card cell2 pop" style="--i:${i + 2}; --c:${b ? 'var(--b)' : 'var(--mute)'}"><div class="rk">${t.room.width}×${t.room.depth} m · ${t.room.pitch}° · knee ${t.room.kneeWall} · ${t.room.dormers.length} dorm.</div>${axoSvg(sanitizeRoom(t.room), 360, 150)}<div class="nums"><span style="color:var(--o)">${pct(o.base.share)}%</span><i>→</i><span style="color:var(--b)">${b ? pct(b.share) : pct(o.base.share)}%</span><em>usable floor</em></div><div class="sol">${b ? b.label + ' · score ' + o.base.score.toFixed(2) + ' → ' + b.score.toFixed(2) : 'no change helps'}</div></div>`).join('');
// the two roofs where a roof change helps most (best option: floor share plus layout score), with different numbers of rooms
const solTasks = (() => { const R = tasks.filter((t) => t.set === 'test' && t.brief.rooms.length >= 3).slice(0, 160).map((t) => { const o = roofOptions(sanitizeRoom(t.room), t.brief), b = o.options.find((x) => x.id === o.bestOption); return { t, gain: b ? b.dShare + b.dScore : 0 }; }).sort((a, b) => b.gain - a.gain); const a = R[0].t, b = R.find((x) => x.t.brief.rooms.length !== a.brief.rooms.length)?.t || R[1].t; return [a, b]; })();
const solSlide = (t, id) => {
  const room = sanitizeRoom(t.room), o = roofOptions(room, t.brief), bestId = o.bestOption;
  const opts = o.options.map((x, i) => `<div class="card opt pop" style="--i:${i + 4}; --c:${x.id === bestId ? 'var(--b)' : 'var(--ink)'}">${x.id === bestId ? '<div class="crown">best</div>' : ''}<div class="rk">${x.label}</div>${axoSvg(sanitizeRoom(x.roof), 330, 135)}<div class="on"><span style="color:${dcol(x.dShare, 0.005)}">${dpts(x.dShare)}</span> floor <span style="color:${dcol(x.dScore)}; margin-left:14px">${x.dScore >= 0 ? '+' : '−'}${Math.abs(x.dScore).toFixed(2)}</span> score</div></div>`).join('');
  return `<!-- solutions ${id} -->
<section class="slide" id="${id}">
  <div class="tag pop" style="--i:0">Solutions · ${t.task} · ${t.brief.rooms.length} rooms · every change re-scored</div>
  <h2 class="pop" style="--i:1"><span class="kb">Solutions</span>: one roof, <span class="ko">six</span> changes</h2>
  <div class="abs card pop cl" style="--i:2; --c:var(--o); left:90px; top:240px; width:560px; height:640px; padding:14px 18px"><div class="rk" style="font-size:22px">Now</div><div style="margin-top:10px">${chips(t.room, t.brief).replace(/<span class="chip">[^]*$/, '')}</div>${axoSvg(room, 520, 290)}<div class="nums" style="margin-top:14px"><span style="color:var(--o)">${pct(o.base.share)}%</span><em>usable floor</em></div><div class="sc" style="color:${band(o.base.score)}; font-size:50px">${o.base.score.toFixed(2)}<span style="font-size:24px; color:var(--mute); font-weight:800"> layout score</span></div><p class="cite" style="margin-top:12px">blue: counted in full (≥ 2.0 m) · orange: half (1.0 to 2.0 m) · red: not counted</p></div>
  <div class="abs sol3" style="left:690px; top:240px; width:1140px">${opts}</div>
</section>`;
};
const axSlides = `<!-- roof shapes -->
<section class="slide" id="ax">
  <div class="tag pop" style="--i:0">Roofs · 12 from the test split · usable floor now → after the best change</div>
  <h2 class="pop" style="--i:1"><span class="kb">Roof shapes</span> and how far they <span class="ko">go</span></h2>
  <div class="abs sheet3" style="left:90px; top:215px; width:1740px">${shapeCells}</div>
</section>
${solSlide(solTasks[0], 'sol1')}
${solSlide(solTasks[1], 'sol2')}
`;

// proposals made by the language model (server/training/llm_generate.mjs: Qwen as it comes, reasoning off, not fine-tuned) and measured by the engine; drawn Canny-edge style (white edges on black)
const readJl = (f) => { try { return fs.readFileSync(new URL(f, OUT), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const llmCre = readJl('llm_creative.jsonl'), llmPlans = readJl('llm_plans.jsonl');
const short = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
const creCells = llmCre.map((r, i) => { const f = r.final, ok = f && f.ok, m = ok ? f.measured : null, room = sanitizeRoom(r.roof);
  return `<div class="cell3 pop" style="--i:${i + 2}; --c:${ok && m.mezzanine ? 'var(--b)' : ok ? 'var(--o)' : 'var(--m)'}"><div class="edge">${axoSvg(room, 390, 168, { sw: 1.3, edge: true, creative: m, delay: i * 0.15 })}</div>
    <div class="nums">${ok && m.mezzanine ? `<span style="color:var(--b)">${m.mezzM2} m²</span><em>mezzanine</em>` : ok ? `<span style="color:var(--mute)">no mezzanine</span>` : `<span style="color:var(--m)">rejected</span>`}</div>
    <div class="sol">${ok ? `storage ${m.storageM3} m³ · ${m.storage.length} cabinet${m.storage.length === 1 ? '' : 's'} · ${r.attempts.length} ${r.attempts.length === 1 ? 'try' : 'tries'}` : short(f?.errors?.[0] || f?.error || 'no answer', 46)}</div></div>`; }).join('');
const planCells = llmPlans.map((r, i) => { const f = r.final, pl = f && f.plan && Array.isArray(f.plan.rooms) && f.plan.footprint ? f.plan : null, ok = f && f.ok, sc = f?.score;
  return `<div class="cell3 pop" style="--i:${i + 2}; --c:${ok ? band(sc ?? 0) : 'var(--m)'}"><div class="edge">${pl ? planSvg(pl, 390, 168, { labels: false, sw: 1.4, edge: true }) : ''}</div>
    <div class="nums">${sc != null ? `<span style="color:${ok ? band(sc) : 'var(--m)'}">${sc.toFixed(2)}</span><em>layout score${ok ? '' : ' · not valid'}</em>` : `<span style="color:var(--m)">no score</span>`}</div>
    <div class="sol">${ok ? `${r.roof.width}×${r.roof.depth} m · ${r.roof.pitch}° · checker ok` : short(f?.errors?.[0] || f?.error || 'no answer', 46)}</div></div>`; }).join('');
const bestCre = llmCre.filter((r) => r.final?.ok && r.final.measured.mezzanine).sort((a, b) => b.final.measured.mezzM2 - a.final.measured.mezzM2)[0];
const croSlide = bestCre ? (() => { const f = bestCre.final, m = f.measured, room = sanitizeRoom(bestCre.roof), mz = m.mezzanine;
  return `<!-- creative space, animated -->
<section class="slide" id="cr1">
  <div class="tag pop" style="--i:0">Creative space · Qwen proposes, the engine measures · ${bestCre.task}</div>
  <h2 class="pop" style="--i:1"><span class="kb">Creative space</span>: storage, <span class="ko">mezzanine</span></h2>
  <div class="abs edge pop" style="--i:2; left:90px; top:215px; width:1080px; height:690px; box-shadow:12px 12px 0 var(--b)">${axoSvg(room, 1070, 680, { sw: 1.8, edge: true, creative: m, delay: 0.5 })}</div>
  <div class="abs" style="left:1230px; top:215px; width:600px; display:grid; gap:26px">
    <div class="card pop" style="--i:3; --c:var(--ink)"><p class="small" style="font-size:22px">Qwen's idea</p><p class="t" style="font-size:26px; margin-top:6px">“${short(m.idea || f.idea || '', 120)}”</p></div>
    <div class="card pop" style="--i:7; --c:var(--o)"><div class="row" style="justify-content:flex-start; gap:20px"><div class="pc s" style="--c:var(--o)"><i data-ico="cube" data-size="64"></i></div><div><div class="big ko" style="font-size:46px">${m.storageM3} m³</div><p class="small" style="font-size:22px">${m.storage.length} eaves cabinets · ${m.storageM2} m²</p></div></div></div>
    <div class="card pop" style="--i:19; --c:var(--b)"><div class="row" style="justify-content:flex-start; gap:20px"><div class="pc s" style="--c:var(--b)"><i data-ico="building" data-size="64"></i></div><div><div class="big kb" style="font-size:46px">${m.mezzM2} m²</div><p class="small" style="font-size:22px">mezzanine · deck ${mz.deckHeight} m · ${mz.freeAbove} m above</p></div></div></div>
    <div class="card pop" style="--i:27; --c:var(--ink)"><p class="small" style="font-size:22px">Engine check</p><p class="t" style="font-size:26px; margin-top:6px">${f.ok ? 'passed' : 'failed'} after ${bestCre.attempts.length} ${bestCre.attempts.length === 1 ? 'try' : 'tries'}${bestCre.attempts.length > 1 ? ' (first answer repaired)' : ''}</p></div>
  </div>
  <p class="cite abs pop" style="--i:30; left:90px; top:950px; width:1700px">Geometry and ergonomics only: fire, stair and guard-rail rules differ by Land and are not checked (verify). The edge look follows a Canny edge map: white edges on black.</p>
</section>`; })() : '';
const llmN = (arr, f) => arr.filter(f).length;
const llmSlides = bestCre ? `${croSlide}
<!-- many roofs -->
<section class="slide" id="cr2">
  <div class="tag pop" style="--i:0">${llmCre.length} proposals by Qwen · ${llmN(llmCre, (r) => r.final?.ok)} pass the engine · ${llmN(llmCre, (r) => r.final?.ok && r.final.measured.mezzanine)} with a mezzanine</div>
  <h2 class="pop" style="--i:1"><span class="kb">Roof models</span>: ${llmCre.length} <span class="ko">proposals</span></h2>
  <div class="abs sheet3" style="left:90px; top:215px; width:1740px">${creCells}</div>
</section>
<!-- many floor plans -->
<section class="slide" id="cr3">
  <div class="tag pop" style="--i:0">${llmPlans.length} proposals by Qwen · ${llmN(llmPlans, (r) => r.final?.ok)} pass the checker · same roofs</div>
  <h2 class="pop" style="--i:1"><span class="kb">Floor plans</span>: ${llmPlans.length} <span class="ko">proposals</span></h2>
  <div class="abs sheet3" style="left:90px; top:215px; width:1740px">${planCells}</div>
</section>` : '';

// every mezzanine a roof allows, centred on the ridge (server/training/roof_options.mjs mezzanineOptions), Canny-edge style
const mezAll = tasks.filter((t) => t.set === 'test').map((t) => { const room = sanitizeRoom(t.room), o = mezzanineOptions(room); return { t, room, o, n: o.filter((x) => x.ok).length }; });
const mezPick = mezAll.filter((x) => x.n === 9).sort((a, b) => a.room.pitch - b.room.pitch)[Math.floor(mezAll.filter((x) => x.n === 9).length / 2)] || mezAll.sort((a, b) => b.n - a.n)[0];
const mezSome = mezAll.filter((x) => x.n > 0).length, mezTotal = mezAll.length;
const FR = { 1: 'full run', 0.75: '75 % of run', 0.5: '50 % of run' };
const mezCells = mezPick.o.map((v, i) => `<div class="cell3 pop" style="--i:${i + 2}; --c:${v.ok ? 'var(--b)' : 'var(--m)'}"><div class="edge">${axoSvg(mezPick.room, 390, 168, { sw: 1.3, edge: true, creative: v.ok ? { storage: [], mezzanine: v.m } : null, delay: i * 0.25 })}</div>
  <div class="nums">${v.ok ? `<span style="color:var(--b)">${v.area} m²</span><em>deck ${v.deck} m</em>` : `<span style="color:var(--m)">not possible</span>`}</div>
  <div class="sol">${v.ok ? `${FR[v.frac]} · ${(v.m.x1 - v.m.x0).toFixed(1)} m wide · ${v.m.freeAbove} m above` : short(v.error, 46)}</div></div>`).join('');
const mezSlide = `<!-- mezzanine possibilities -->
<section class="slide" id="mz">
  <div class="tag pop" style="--i:0">${mezPick.t.task} · ${mezPick.room.width}×${mezPick.room.depth} m · ${mezPick.room.pitch}° · always on the ridge · ${mezSome} of ${mezTotal} test roofs allow one</div>
  <h2 class="pop" style="--i:1"><span class="kb">Mezzanine</span>: all ${mezPick.o.length} <span class="ko">options</span></h2>
  <div class="abs sheet3" style="left:90px; top:215px; width:1740px">${mezCells}</div>
  <p class="cite abs pop" style="--i:12; left:90px; top:1030px; width:1740px; white-space:nowrap">Rows: deck 2.1 / 2.3 / 2.6 m. Columns: length along the ridge. At least 1.0 m free above both edges, 4 m² or more. Geometry only.</p>
</section>`;
const exSlide = `<!-- built examples -->
<section class="slide" id="mx">
  <div class="tag pop" style="--i:0">Built examples · pages read on 9 Dec 2026 · only stated facts</div>
  <h2 class="pop" style="--i:1"><span class="kb">Examples</span>: mezzanines under roofs</h2>
  <div class="abs grid g2" style="left:90px; top:215px; width:1740px; gap:36px">
    ${[['105JON · Vallribera Arquitectes', 'Vallès, Spain · 90 m² · Dezeen, 25 Mar 2022', 'envelope kept, so the mezzanine sits beneath the ridge: a blue steel deck over the living area with the children’s bedrooms, a bathroom and a study', 'b'],
       ['Vaulting Loft · Mata Architects', 'Hampstead, London · Dezeen, 8 Feb 2026', 'new roof fills the valley between two ridges, 4.8 m at its highest; an oak block holds storage and a bathroom and carries the skylit mezzanine', 'o'],
       ['Apartment with a Mezzanine · Office Ten', 'London · 60 m² · completed 2022 · ArchDaily', 'old roof replaced by an energy-efficient one to gain a mezzanine level; a one-bedroom flat becomes a family home', 'm'],
       ['Mezzanine House Refurbishment · Sergi Pons', 'Barcelona · 645 ft² · 2019 · ArchDaily', 'top-floor refurbishment; the page text does not describe a mezzanine, only drawings do (not read): weak example', 'b']].map(([n, w, d, c], i) => `<div class="card pop" style="--i:${i + 2}; --c:var(--${c}); min-height:290px"><p class="t k${c}" style="font-size:30px">${n}</p><p class="small" style="font-size:22px; margin-top:8px">${w}</p><p class="t" style="font-size:24px; margin-top:14px">${d}</p></div>`).join('')}
  </div>
  <p class="cite abs pop" style="--i:8; left:90px; top:900px; width:1700px">None of the four pages states a deck height, headroom or a mezzanine area, so they cannot confirm our 2.1 to 2.6 m deck rule or the 1.0 m free-above rule: those stay engineering assumptions (verify against the Land building code and DIN 18065 for stairs). Sources: dezeen.com and archdaily.com project pages.</p>
</section>`;

// five pitch categories of German gabled roofs (NRW LoD2 histogram, 1,379 gables) and the mezzanine options of a typical roof of each, centred on the ridge
const BANDS = [[10, 25], [25, 35], [35, 45], [45, 55], [55, 90]];
const hist2 = Object.entries(lod.gabled_pitch_hist).map(([k, n]) => ({ lo: +k.split('-')[0], hi: +k.split('-')[1], n }));
const catRows = BANDS.map(([lo, hi], bi) => {
  const bins = hist2.filter((b) => b.lo >= lo && b.lo < hi), n = bins.reduce((a, b) => a + b.n, 0), pitch = Math.round(bins.reduce((a, b) => a + ((b.lo + b.hi) / 2) * b.n, 0) / n);
  const W = +(lod.gabled_span_m.median - 0.8).toFixed(1), D = +lod.gabled_length_m.median.toFixed(1), kw = 0.9, t = Math.tan((pitch * Math.PI) / 180);
  const mk = (k) => sanitizeRoom({ width: W, depth: D, kneeWall: k, pitch, maxHeight: +(k + (W / 2) * t + 0.1).toFixed(2), dormers: [], stair: { x: +(W / 2 - 0.45).toFixed(2), y: 0, w: 0.9, d: 2.2 } });
  const room = mk(kw), opts = mezzanineOptions(room).filter((o) => o.frac === 1);
  let need = null; for (let k = 0.3; k <= 1.61; k += 0.1) { if (mezzanineOptions(mk(+k.toFixed(1))).some((o) => o.ok && o.deck === 2.1 && o.frac === 1)) { need = +k.toFixed(1); break; } }
  const gen = mezAll.filter((x) => x.room.pitch >= lo && x.room.pitch < hi), genOk = gen.filter((x) => x.n > 0).length;
  return { lo, hi, n, pitch, room, opts, need, gen: gen.length, genOk, W, D, kw };
});
const catSlide = `<!-- mezzanine by roof category -->
<section class="slide" id="mc">
  <div class="tag pop" style="--i:0">5 pitch categories · NRW LoD2 · ${fmt(lod.gabled_n)} gabled roofs</div>
  <h2 class="pop" style="--i:1"><span class="kb">Roof categories</span>: mezzanine by <span class="ko">pitch</span></h2>
  <div class="abs" style="left:90px; top:195px; width:1740px; display:grid; gap:14px">
  ${catRows.map((c, r) => `<div class="pop" style="--i:${r + 2}; display:grid; grid-template-columns:390px 1fr 1fr 1fr; gap:16px; align-items:stretch">
    <div style="border:5px solid #14161c; box-shadow:7px 7px 0 var(--${c.opts.some((o) => o.ok) ? 'b' : 'm'}); padding:6px 14px; background:#fff"><div class="t" style="font-size:30px; font-weight:800">${c.lo === 10 ? 'under 25°' : c.hi === 90 ? '55° and over' : c.lo + ' to ' + c.hi + '°'}</div><div class="small" style="font-size:19px">${Math.round((c.n / lod.gabled_n) * 100)} % of gables · typical ${c.pitch}°</div><div class="small" style="font-size:19px">${c.need == null ? 'typical roof: none, even at 1.6 m knee wall' : c.need <= 0.3 ? 'typical roof: any knee wall works' : 'typical roof: knee wall ≥ ' + c.need + ' m'}</div><div class="small" style="font-size:19px">${c.gen ? c.genOk + ' of ' + c.gen + ' model roofs allow one' : 'no model roof this steep'}</div></div>
    ${c.opts.map((v, i) => `<div style="border:4px solid #14161c; background:#0b0d10; position:relative; height:146px; overflow:hidden">${axoSvg(c.room, 430, 140, { sw: 1.3, edge: true, creative: v.ok ? { storage: [], mezzanine: v.m } : null, delay: r * 0.3 + i * 0.2 })}<div style="position:absolute; left:10px; top:6px; font-weight:800; font-size:20px; color:${v.ok ? '#8fb0e6' : '#e08a85'}">${v.ok ? v.area + ' m² · ' + v.deck + ' m' : 'none · ' + v.deck + ' m'}</div></div>`).join('')}
  </div>`).join('')}
  </div>
  <p class="cite abs pop" style="--i:9; left:90px; top:1030px; width:1740px; white-space:nowrap">Typical roof ${catRows[0].W}×${catRows[0].D} m, knee wall 0.9 m (assumed). On the ridge, full run; columns are deck heights 2.1 / 2.3 / 2.6 m; none = does not fit.</p>
</section>`;

const slides = `
<!-- 1 title -->
<section class="slide" id="p1">
  <div class="tag pop" style="--i:0">pitchWise · training data · the optimization space</div>
  <h1 class="pop" style="--i:1; margin-top:24px; max-width:1000px">Many <span class="kb">layouts</span>, one <span class="km">score</span></h1>
  <p class="big pop" style="--i:3; margin-top:40px; max-width:960px">Attic plans under real roofs, proposed and measured by the engine</p>
  <div class="pop" style="--i:4; margin-top:50px"><span class="rq" style="--c:var(--b)">${fmt(summary.tasks)} tasks</span> <span class="rq" style="--c:var(--o)">${fmt(summary.layouts)} layouts</span> <span class="rq" style="--c:var(--m)">${fmt(summary.pairs)} pairs</span></div>
  <div class="abs pop" style="--i:5; left:90px; top:850px"><p class="t">Nada Feniche</p><p class="small" style="margin-top:6px">Detmold School of Design, TH OWL</p></div>
  <div class="abs" style="left:1130px; top:190px; width:720px">${[wallTasks[0], wallTasks[1], wallTasks[2]].map((t, i) => { const c = t.candidates[0]; return `<div class="pop" style="--i:${i + 2}; display:inline-block; width:330px; margin:0 20px 40px 0; ${i === 2 ? 'margin-left:180px' : ''}"><div style="border:5px solid #14161c; box-shadow:10px 10px 0 ${band(c.score)}; background:#fff">${planSvg(c.plan, 320, 250, { labels: false, sw: 2.5 })}</div><div class="sc" style="color:${band(c.score)}; font-size:48px; margin-top:12px">${c.score.toFixed(2)}</div></div>`; }).join('')}</div>
</section>

<!-- 2 method -->
<section class="slide" id="p2">
  <div class="tag pop" style="--i:0">Method · server/training/generate_variants.mjs</div>
  <h2 class="pop" style="--i:1"><span class="kb">Method</span>: roof, brief, engine, <span class="km">score</span></h2>
  <div class="abs row" style="left:90px; top:330px; width:1740px; align-items:flex-start">
    ${step(2, 'globe', 'b', 'Roof', 'pitch, span, length from NRW LoD2')}${arrow}${step(3, 'doc', 'o', 'Brief', '2 to 6 rooms, areas near the app defaults')}${arrow}${step(4, 'cube', 'b', 'Engine', `${summary.layoutsPerTask} layouts per task, shared/plans.js`)}${arrow}${step(5, 'target', 'm', 'Score', 'six parts, 0 to 1, measured')}${arrow}${step(6, 'brain', 'o', 'Learning', 'best plans, best against worse')}
  </div>
  <div class="abs pop" style="--i:8; left:90px; top:760px; width:1740px"><p class="tag">The score is the sum of six measured parts</p><span class="chip f" style="--c:var(--b)">area</span><span class="chip f" style="--c:var(--o)">shape</span><span class="chip f" style="--c:var(--m)">headroom</span><span class="chip f" style="--c:var(--b)">access</span><span class="chip f" style="--c:var(--o)">links</span><span class="chip f" style="--c:var(--m)">light</span></div>
  <p class="small abs pop" style="--i:9; left:90px; top:960px; width:1700px">No number comes from a model: the engine proposes layouts and measures them. Only layouts without a too-small room or a wall on a window are kept.</p>
</section>

<!-- 3 roof prior -->
<section class="slide" id="p3">
  <div class="tag pop" style="--i:0">Roof prior · ${fmt(g.gabled_n)} gable dwellings · Detmold</div>
  <h2 class="pop" style="--i:1"><span class="kb">Roof prior</span>: surveyed <span class="ko">LoD2</span></h2>
  <div class="abs grid g3" style="left:90px; top:300px; width:1740px; gap:40px">
    ${stat('trending', 'b', g.gabled_pitch.median + '°', `pitch, median<br><span class="small">p10 ${g.gabled_pitch.p10}° to p90 ${g.gabled_pitch.p90}°</span>`)}
    ${stat('ruler', 'o', g.gabled_span_m.median + ' m', `span, median<br><span class="small">p10 ${g.gabled_span_m.p10} to p90 ${g.gabled_span_m.p90} m</span>`)}
    ${stat('ruler', 'm', g.gabled_length_m.median + ' m', `length, median<br><span class="small">p10 ${g.gabled_length_m.p10} to p90 ${g.gabled_length_m.p90} m</span>`)}
  </div>
  <div class="abs grid g2" style="left:90px; top:700px; width:1740px; gap:44px">
    <div class="card row pop" style="--i:6; --c:var(--o); justify-content:flex-start; gap:28px"><div class="pc s" style="--c:var(--o)"><i data-ico="check" data-size="64"></i></div><p class="t">Each value is drawn at a <span class="ko">random percentile</span> of the real table</p></div>
    <div class="card row pop" style="--i:7; --c:var(--m); justify-content:flex-start; gap:28px"><div class="pc s" style="--c:var(--m)"><i data-ico="question" data-size="64"></i></div><p class="t"><span class="km">Assumed</span>: attic width = span − 0.8 m; knee wall 0.3 to 1.6 m (not in LoD2)</p></div>
  </div>
  <p class="cite abs pop" style="--i:8; left:90px; top:930px; width:1700px">Source: NRW LoD2 (CityGML), opengeodata.nrw.de, 11 tiles of 1 km around Detmold: one town, repeat on more tiles before generalising.</p>
</section>

<!-- wall -->
<section class="slide" id="pw">
  <div class="tag pop" style="--i:0">Overview · 5 roofs · ${wallTasks.length * 8} layouts · best on the left</div>
  <h2 class="pop" style="--i:1"><span class="kb">Overview</span>: layouts next to each other</h2>
  <div class="abs" style="left:90px; top:205px; width:1740px">${wall}</div>
  <div class="abs pop" style="--i:9; left:90px; top:1040px"><span class="chip" style="--c:var(--b); font-size:20px; padding:0 14px; margin:0 8px 0 0">≥ 0.85</span><span class="chip" style="--c:var(--o); font-size:20px; padding:0 14px; margin:0 8px 0 0">0.70 to 0.85</span><span class="chip" style="--c:var(--m); font-size:20px; padding:0 14px; margin:0 8px 0 0">&lt; 0.70</span><span class="small" style="font-size:20px">dashed red line: the ridge</span></div>
</section>

${axSlides}
${llmSlides}
${mezSlide}
${catSlide}
${exSlide}
<!-- score spread -->
<section class="slide" id="ps">
  <div class="tag pop" style="--i:0">Score spread · all ${fmt(summary.layouts)} layouts</div>
  <h2 class="pop" style="--i:1"><span class="kb">Score spread</span>: ${summary.score.min.toFixed(2)} to <span class="km">${summary.score.max.toFixed(3)}</span></h2>
  <div class="abs" style="left:90px; top:300px; width:1000px">${hist}</div>
  <div class="abs" style="left:1180px; top:310px; width:650px; display:grid; gap:34px">
    ${stat('table', 'b', fmt(summary.layouts), 'layouts, all pass the checker')}
    ${stat('target', 'o', summary.score.median.toFixed(2), `median score<br><span class="small">p25 ${summary.score.p25.toFixed(2)} · p75 ${summary.score.p75.toFixed(2)}</span>`)}
  </div>
  <p class="cite abs pop" style="--i:9; left:90px; top:1010px; width:1700px">All pass because the engine only offers functional layouts; the spread is in how well they use the roof.</p>
</section>

<!-- pair -->
<section class="slide" id="pp">
  <div class="tag pop" style="--i:0">Preference pair · ${pr.task} · test split</div>
  <h2 class="pop" style="--i:1"><span class="kb">Pair</span>: best against <span class="km">worse</span></h2>
  <div class="abs pop cl" style="--i:2; left:90px; top:212px; width:1740px">${chips(prTask.room, prTask.brief)}</div>
  <div class="abs row" style="left:200px; top:300px; width:1520px; align-items:flex-start">
    <div class="pop" style="--i:3; width:560px"><div class="rq" style="--c:var(--b)">chosen</div><div style="border:5px solid #14161c; box-shadow:12px 12px 0 var(--b); background:#fff; margin-top:14px">${planSvg(cj, 550, 560, { fs: 24, sw: 4 })}</div><div class="sc" style="color:var(--b); font-size:64px; margin-top:16px">${pr.chosen_score.toFixed(2)}</div></div>
    <div class="pop" style="--i:4; width:200px; padding-top:230px; text-align:center"><div class="big">vs</div></div>
    <div class="pop" style="--i:5; width:560px"><div class="rq" style="--c:var(--m)">rejected</div><div style="border:5px solid #14161c; box-shadow:12px 12px 0 var(--m); background:#fff; margin-top:14px">${planSvg(rj, 550, 560, { fs: 24, sw: 4 })}</div><div class="sc" style="color:var(--m); font-size:64px; margin-top:16px">${pr.rejected_score.toFixed(2)}</div></div>
  </div>
</section>

<!-- data -->
<section class="slide" id="pd">
  <div class="tag pop" style="--i:0">Training data · server/training/out/</div>
  <h2 class="pop" style="--i:1"><span class="kb">Training data</span>: three <span class="ko">files</span></h2>
  <div class="abs grid g3" style="left:90px; top:300px; width:1740px; gap:40px">
    <div class="card pop" style="--i:2; --c:var(--b)"><span class="rq" style="--c:var(--b)">variants.jsonl</span><div class="row" style="margin:26px 0 20px; justify-content:flex-start; gap:24px"><div class="pc" style="--c:var(--b)"><i data-ico="database" data-size="90"></i></div><h3 class="kb" style="font-size:52px">${fmt(summary.layouts)}</h3></div><p class="t">every layout with its score parts: the <span class="kb">space</span></p></div>
    <div class="card pop" style="--i:3; --c:var(--o)"><span class="rq" style="--c:var(--o)">sft.jsonl</span><div class="row" style="margin:26px 0 20px; justify-content:flex-start; gap:24px"><div class="pc" style="--c:var(--o)"><i data-ico="check" data-size="90"></i></div><h3 class="ko" style="font-size:52px">${fmt(summary.sft)}</h3></div><p class="t">roof and brief in, the <span class="ko">best plan</span> out</p></div>
    <div class="card pop" style="--i:4; --c:var(--m)"><span class="rq" style="--c:var(--m)">pairs.jsonl</span><div class="row" style="margin:26px 0 20px; justify-content:flex-start; gap:24px"><div class="pc" style="--c:var(--m)"><i data-ico="compare" data-size="90"></i></div><h3 class="km" style="font-size:52px">${fmt(summary.pairs)}</h3></div><p class="t"><span class="km">best</span> against a worse layout, gap ≥ 0.08</p></div>
  </div>
  <div class="abs pop" style="--i:7; left:90px; top:800px; width:1740px"><p class="tag">Split by task, so no roof of the test is seen in training</p><span class="chip f" style="--c:var(--b)">train ${fmt(summary.split.train)}</span><span class="chip f" style="--c:var(--o)">val ${fmt(summary.split.val)}</span><span class="chip f" style="--c:var(--m)">test ${fmt(summary.split.test)}</span></div>
</section>

${ranker ? `<!-- first trained model + agent benchmark -->
<section class="slide" id="pr">
  <div class="tag pop" style="--i:0">First learning · server/training/train_ranker.py · ${ranker.features} leak-free roof &amp; plan features · ${ranker.device}</div>
  <h2 class="pop" style="--i:1"><span class="kb">PyTorch ranker</span> &amp; <span class="ko">agent</span> repair</h2>
  <div class="abs grid g3" style="left:90px; top:290px; width:1740px; gap:40px">
    ${stat('brain', 'b', (ranker.pytorch.test.heldOutPairsAcc * 100).toFixed(1) + '%', `PyTorch pairwise accuracy<br><span class="small">${ranker.pytorch.test.heldOutPairsTotal} unseen test pairs (random 50%) · ${ranker.pytorch.testInferMsPerTask} ms/task</span>`)}
    ${stat('target', 'o', ranker.pytorch.test.meanTop1Score.toFixed(3), `Top-1 score on ${ranker.pytorch.test.tasks} test roofs<br><span class="small">random ${ranker.random.test.meanTop1Score.toFixed(3)} · oracle ${ranker.pytorch.test.meanOracleScore.toFixed(3)} · −${Math.round((1 - ranker.pytorch.test.meanRegret / ranker.random.test.meanRegret) * 100)}% regret</span>`)}
    ${bench ? stat('check', 'b', (bench.agent.piecePassRate * 100).toFixed(1) + '%', `Agent furniture fit pass rate<br><span class="small">fixed rules ${(bench.fixed.piecePassRate * 100).toFixed(1)}% · ${bench.improvedFitCount} of ${bench.cases} requests improved, ${bench.worseFitCount} worse</span>`) : stat('check', 'm', (ranker.lightgbm.test.heldOutPairsAcc * 100).toFixed(1) + '%', `LightGBM baseline accuracy<br><span class="small">Top-1 ${ranker.lightgbm.test.meanTop1Score.toFixed(3)} · exact #1 ${(ranker.lightgbm.test.top1ExactAcc * 100).toFixed(1)}%</span>`)}
  </div>
  <div class="abs grid g2" style="left:90px; top:690px; width:1740px; gap:40px">
    <div class="card row pop" style="--i:6; --c:var(--b); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--b)"><i data-ico="compare" data-size="64"></i></div><p class="t">LightGBM baseline matches at <span class="kb">${(ranker.lightgbm.test.heldOutPairsAcc * 100).toFixed(1)}%</span> pairs (exact #1 ${(ranker.lightgbm.test.top1ExactAcc * 100).toFixed(1)}% vs PyTorch ${(ranker.pytorch.test.top1ExactAcc * 100).toFixed(1)}%, random ${(ranker.random.test.top1ExactAcc * 100).toFixed(1)}%)</p></div>
    <div class="card row pop" style="--i:7; --c:var(--o); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--o)"><i data-ico="cube" data-size="64"></i></div><p class="t">Zero target leakage: trained on <span class="ko">${fmt(ranker.trainPairs)}</span> within-task pairs of raw roof + box geometry only (${ranker.pytorch.trainSec} s)</p></div>
  </div>
  <p class="cite abs pop" style="--i:8; left:90px; top:960px; width:1700px">Trained on engine scores (synthetic Detmold proxy), not human ratings. Qwen LoRA fine-tuning (server/training/finetune_qwen_lora.py) and real-attic evaluation come next.</p>
</section>` : ''}

${v2Summary && v2Ranker ? `<!-- watcher v2 + ridge-spine + furniture-aware ranker -->
<section class="slide" id="pw2">
  <div class="tag pop" style="--i:0">v2 upgrade · shared/watcher.js + pipeline/oracle/watch_3d.py · ${v2Summary.tasks} watched LoD2 tasks · ${v2Ranker.features} leak-free features</div>
  <h2 class="pop" style="--i:1"><span class="kb">Watcher v2</span>: <span class="ko">ridge-spine</span> &amp; furniture-in-the-loop</h2>
  <div class="abs grid g3" style="left:90px; top:290px; width:1740px; gap:40px">
    ${stat('check', 'b', (v2Summary.topologyComparison.ridgeSpine.zeroWalkthroughRate * 100).toFixed(1) + '%', `Ridge-spine zero walk-throughs<br><span class="small">vs ${(v2Summary.topologyComparison.slicingTree.zeroWalkthroughRate * 100).toFixed(1)}% legacy slicing-tree · composite ${v2Summary.topologyComparison.ridgeSpine.meanCompositeScore.toFixed(3)} vs ${v2Summary.topologyComparison.slicingTree.meanCompositeScore.toFixed(3)}</span>`)}
    ${stat('brain', 'o', (v2Ranker.pytorch.test.heldOutPairsAcc * 100).toFixed(1) + '%', `PyTorch v2 watcher-pair accuracy<br><span class="small">LightGBM ${(v2Ranker.lightgbm.test.heldOutPairsAcc * 100).toFixed(1)}% · random 50% · −${Math.round((1 - v2Ranker.pytorch.test.meanRegret / v2Ranker.random.test.meanRegret) * 100)}% regret on ${v2Ranker.pytorch.test.tasks} unseen roofs</span>`)}
    ${stat('cube', 'm', fmt(v2Summary.layouts), `5 cm furniture-watched layouts<br><span class="small">${v2Summary.sft} clean SFT plans · ${v2Summary.pairs} contrastive DPO pairs · JS↔Python 3D parity</span>`)}
  </div>
  <div class="abs grid g2" style="left:90px; top:690px; width:1740px; gap:40px">
    <div class="card row pop" style="--i:6; --c:var(--b); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--b)"><i data-ico="target" data-size="64"></i></div><p class="t">Hard architectural gates block <span class="kb">walk-through baths/bedrooms</span>, narrow rooms, missing core fixtures, and low furniture fit before ranking</p></div>
    <div class="card row pop" style="--i:7; --c:var(--o); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--o)"><i data-ico="compare" data-size="64"></i></div><p class="t">Independent stdlib <span class="ko">3D Python verifier</span> (watch_3d.py) cross-checks roof planes, dormers, collisions, access graph, and 50 cm polygon boundaries</p></div>
  </div>
  <p class="cite abs pop" style="--i:8; left:90px; top:960px; width:1700px">All v2 SFT plans have 0 walk-throughs, 0 narrow rooms, 0 window clashes, and verified 5 cm furniture placement; ready for Qwen LoRA + DPO on GX10.</p>
</section>` : ''}

<!-- limits -->
<section class="slide" id="pl">
  <div class="tag pop" style="--i:0">Limits and next steps</div>
  <h2 class="pop" style="--i:1"><span class="km">Limits</span> and <span class="kb">next</span> steps</h2>
  <div class="abs grid g2" style="left:90px; top:300px; width:1740px; gap:36px">
    <div class="card row pop" style="--i:2; --c:var(--m); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--m)"><i data-ico="target" data-size="64"></i></div><p class="t">The score is the engine's <span class="km">proxy</span>, not a verdict on real quality</p></div>
    <div class="card row pop" style="--i:3; --c:var(--m); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--m)"><i data-ico="map" data-size="64"></i></div><p class="t">Roofs from <span class="km">one town</span>; knee wall and width assumed</p></div>
    <div class="card row pop" style="--i:4; --c:var(--m); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--m)"><i data-ico="doc" data-size="64"></i></div><p class="t">Briefs are <span class="km">synthetic</span>, rectangular gable attics only</p></div>
    <div class="card row pop" style="--i:5; --c:var(--m); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--m)"><i data-ico="question" data-size="64"></i></div><p class="t">Ranker trained on proxy; <span class="km">Qwen LoRA</span> not yet run on GX10</p></div>
  </div>
  <div class="abs grid g3" style="left:90px; top:770px; width:1740px; gap:36px">
    <div class="card row pop" style="--i:7; --c:var(--b); justify-content:flex-start; gap:22px"><div class="pc s" style="--c:var(--b)"><i data-ico="brain" data-size="64"></i></div><p class="t">Run <span class="kb">Qwen LoRA</span> SFT on GX10</p></div>
    <div class="card row pop" style="--i:8; --c:var(--o); justify-content:flex-start; gap:22px"><div class="pc s" style="--c:var(--o)"><i data-ico="check" data-size="64"></i></div><p class="t">Collect <span class="ko">real attic</span> plans &amp; human ratings</p></div>
    <div class="card row pop" style="--i:9; --c:var(--b); justify-content:flex-start; gap:22px"><div class="pc s" style="--c:var(--b)"><i data-ico="globe" data-size="64"></i></div><p class="t">More <span class="kb">LoD2</span> tiles &amp; deploy Airflow</p></div>
  </div>
</section>

`;

const css = `
.sheet { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px 34px; }
.cell { padding: 10px 14px 12px; box-shadow: 8px 8px 0 var(--c, var(--ink)); height: 366px; position: relative; }
.cell .rk { font-weight: 800; font-size: 20px; letter-spacing: .1em; text-transform: uppercase; color: var(--mute); height: 26px; }
.sc { font-weight: 900; font-size: 42px; line-height: 1.1; font-variant-numeric: tabular-nums; margin-top: 4px; }
.cell .sc { position: absolute; right: 16px; bottom: 26px; font-size: 46px; }
.bar { position: absolute; left: 14px; right: 14px; bottom: 10px; height: 8px; background: #e3e5ea; }
.cl .chip { font-size: 20px; padding: 2px 14px; margin: 0 8px 0 0; border-width: 3px; white-space: nowrap; }
.sheet3 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 30px; }
.cell2 { padding: 8px 12px 10px; box-shadow: 8px 8px 0 var(--c, var(--ink)); height: 262px; }
.cell2 .rk, .opt .rk { font-weight: 800; font-size: 17px; letter-spacing: .02em; color: var(--mute); height: 24px; white-space: nowrap; overflow: hidden; }
.nums { display: flex; align-items: baseline; gap: 10px; font-weight: 900; font-size: 36px; line-height: 1; font-variant-numeric: tabular-nums; margin-top: 4px; }
.nums i { font-style: normal; color: var(--mute); font-size: 28px; } .nums em { font-style: normal; font-weight: 700; font-size: 18px; color: var(--mute); margin-left: 6px; letter-spacing: .04em; }
.sol { font-weight: 800; font-size: 17px; color: var(--ink); margin-top: 6px; white-space: nowrap; overflow: hidden; }
.sol3 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px 30px; }
.opt { padding: 8px 14px 10px; box-shadow: 8px 8px 0 var(--c, var(--ink)); height: 222px; position: relative; }
.opt .on { font-weight: 800; font-size: 24px; margin-top: 6px; font-variant-numeric: tabular-nums; }
.crown { position: absolute; right: 10px; top: 8px; background: var(--b); color: #fff; font-weight: 900; font-size: 17px; letter-spacing: .1em; text-transform: uppercase; padding: 1px 12px; }
.edge { background: #0b0d10; border: 5px solid var(--ink); }
.an { opacity: 0; } .on .an { animation: an .8s cubic-bezier(.2, .9, .25, 1.05) forwards; animation-delay: var(--d, 0s); }
@keyframes an { from { opacity: 0; transform: translate(var(--tx, 0px), var(--ty, 0px)); } to { opacity: 1; transform: none; } }
.cell3 { padding: 0 0 8px; background: #fff; border: 5px solid var(--ink); box-shadow: 8px 8px 0 var(--c, var(--ink)); height: 262px; overflow: hidden; }
.cell3 .edge { border: 0; border-bottom: 5px solid var(--ink); height: 178px; display: grid; place-items: center; }
.cell3 .nums, .cell3 .sol { padding: 0 12px; }
.bar i { display: block; height: 8px; }
.wr { display: flex; align-items: flex-start; gap: 14px; height: 158px; margin-bottom: 6px; }
.wl { width: 150px; font-weight: 700; font-size: 20px; color: var(--mute); line-height: 1.25; padding-top: 30px; } .wl b { color: var(--ink); font-size: 24px; font-weight: 900; }
.wc { width: 172px; flex: none; } .ws { font-weight: 900; font-size: 26px; line-height: 1.1; margin-top: 8px; font-variant-numeric: tabular-nums; }
`;
let h = TEMPLATE;
h = h.replace(/<title>[^<]*<\/title>/, '<title>pitchWise - layout variants and their scores</title>');
h = h.replace(/<!-- MID 3020[^>]*-->/, '<!-- pitchWise layout variants: generated by presentation/build-variants.mjs from server/training/out. -->');
h = h.replace('</style>', () => css + '</style>');
h = h.replace(/Feniche · MID 3020 · first presentation · 5 Nov 2026/, 'Feniche · pitchWise · layout variants · 14 Dec 2026');
const a = h.indexOf('<!-- 1 title -->'), b = h.indexOf('<div id="tbar">');
h = h.slice(0, a) + slides + '\n' + h.slice(b);
fs.writeFileSync(P('presentation/pitchwise-variants.src.html'), h);
const FONT = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700;800&display=swap">';
fs.writeFileSync(P('presentation/pitchwise-variants.fragment.html'), h.replace('</title>', () => '</title><meta name="claude:search" content="A slide deck of floor-plan layout variants for attic rooms under pitched roofs, each shown as a drawn plan next to its score. Slides cover the method, the roof prior, variant sheets, an overview of many layouts, the score spread, a best-against-worse pair, the training files and the limits. White slides with pictograms, orange blue and red accents, a laser pointer and a timer."><meta name="claude:viewport-fit-sides" content="cover">' + FONT));
fs.writeFileSync(P('presentation/pitchwise-variants.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + FONT + h);
console.log('built', (h.length / 1e3).toFixed(0) + ' KB;', 'sheets:', sheets.map((t) => t.task + ' ' + t.brief.rooms.length + ' rooms').join(', '), '; wall rows', wallTasks.length, '; pair', pr.task, pr.chosen_score, pr.rejected_score);
