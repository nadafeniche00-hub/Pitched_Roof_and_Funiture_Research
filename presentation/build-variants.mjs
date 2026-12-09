// pitchWise: the layout variants of the optimization space, as a deck module (12 slides) in the nada_presentations style.
//   node presentation/build-variants.mjs        (needs server/training/out/ from server/training/generate_variants.mjs)
// Writes presentation/pitchwise-variants.src.html, .html (stand-alone) and .fragment.html (for the Artifact tool).
// Every number comes from server/training/out/summary.json, variants.jsonl, pairs.jsonl and shared/lod2Patterns.json; the floor plans are drawn from the stored layouts.
import fs from 'node:fs';
const HOME = new URL('..', import.meta.url), P = (p) => new URL(p, HOME);
const TEMPLATE = fs.readFileSync('C:/Users/nadaf/.claude/skills/nada_presentations/template.src.html', 'utf8');
const OUT = P('server/training/out/');
const summary = JSON.parse(fs.readFileSync(new URL('summary.json', OUT), 'utf8'));
const lod = JSON.parse(fs.readFileSync(P('shared/lod2Patterns.json'), 'utf8'));
const tasks = fs.readFileSync(new URL('variants.jsonl', OUT), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const pairs = fs.readFileSync(new URL('pairs.jsonl', OUT), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const fmt = (n) => n.toLocaleString('en-US');
const FILL = { bedroom: '#c9d8ee', child: '#dfe8f5', study: '#b7c9e6', living: '#f4d9bf', kitchen: '#f8e6d3', bath: '#efc7c4', wc: '#f5dad8', storage: '#e6e8ec', hall: '#f3f4f6' };
const SHORT = { bedroom: 'bed', child: 'child', study: 'study', living: 'living', kitchen: 'kitchen', bath: 'bath', wc: 'wc', storage: 'store', hall: 'hall' };
const band = (s) => (s >= 0.85 ? 'var(--b)' : s >= 0.7 ? 'var(--o)' : 'var(--m)');

// one floor plan as inline SVG: rooms by type, the ridge dashed in the middle (x runs across the slope)
function planSvg(plan, W, H, { labels = true, sw = 3, fs = 15 } = {}) {
  const w = plan.footprint.w, d = plan.footprint.d, s = Math.min((W - 8) / w, (H - 8) / d), ox = (W - w * s) / 2, oy = (H - d * s) / 2;
  const rooms = plan.rooms.map((r) => {
    const x = ox + r.x * s, y = oy + r.y * s, rw = r.w * s, rh = r.d * s;
    const t = labels && rw > 62 && rh > 26 ? `<text x="${(x + rw / 2).toFixed(1)}" y="${(y + rh / 2 + fs / 3).toFixed(1)}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="#14161c">${SHORT[r.type] || r.type}</text>` : '';
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${FILL[r.type] || '#eee'}" stroke="#14161c" stroke-width="${sw}"/>${t}`;
  }).join('');
  const rx = (ox + (w * s) / 2).toFixed(1);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block">${rooms}<line x1="${rx}" y1="${(oy - 3).toFixed(1)}" x2="${rx}" y2="${(oy + d * s + 3).toFixed(1)}" stroke="#c4504b" stroke-width="2" stroke-dasharray="7 6" opacity=".75"/></svg>`;
}
const chips = (room, brief) => `<span class="chip" style="--c:var(--b)">${room.width} × ${room.depth} m</span><span class="chip" style="--c:var(--o)">${room.pitch}° · knee ${room.kneeWall} m</span><span class="chip" style="--c:var(--m)">${room.dormers.length} dormer${room.dormers.length === 1 ? '' : 's'}</span>${brief.rooms.map((r) => `<span class="chip">${SHORT[r.type]} ${r.area}</span>`).join('')}`;
const spread = (rows, n) => { const idx = [...new Set(Array.from({ length: n }, (_, k) => Math.round((k * (rows.length - 1)) / (n - 1))))]; return idx.map((i) => ({ ...rows[i], rank: i + 1 })); };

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

${sheets.map((t, i) => sheetSlide(t, i + 4, 'v' + (i + 1))).join('\n')}

<!-- wall -->
<section class="slide" id="pw">
  <div class="tag pop" style="--i:0">Overview · 5 roofs · ${wallTasks.length * 8} layouts · best on the left</div>
  <h2 class="pop" style="--i:1"><span class="kb">Overview</span>: layouts next to each other</h2>
  <div class="abs" style="left:90px; top:205px; width:1740px">${wall}</div>
  <div class="abs pop" style="--i:9; left:90px; top:1040px"><span class="chip" style="--c:var(--b); font-size:20px; padding:0 14px; margin:0 8px 0 0">≥ 0.85</span><span class="chip" style="--c:var(--o); font-size:20px; padding:0 14px; margin:0 8px 0 0">0.70 to 0.85</span><span class="chip" style="--c:var(--m); font-size:20px; padding:0 14px; margin:0 8px 0 0">&lt; 0.70</span><span class="small" style="font-size:20px">dashed red line: the ridge</span></div>
</section>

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

<!-- limits -->
<section class="slide" id="pl">
  <div class="tag pop" style="--i:0">Limits and next steps</div>
  <h2 class="pop" style="--i:1"><span class="km">Limits</span> and <span class="kb">next</span> steps</h2>
  <div class="abs grid g2" style="left:90px; top:300px; width:1740px; gap:36px">
    <div class="card row pop" style="--i:2; --c:var(--m); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--m)"><i data-ico="target" data-size="64"></i></div><p class="t">The score is the engine's <span class="km">proxy</span>, not a verdict on real quality</p></div>
    <div class="card row pop" style="--i:3; --c:var(--m); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--m)"><i data-ico="map" data-size="64"></i></div><p class="t">Roofs from <span class="km">one town</span>; knee wall and width assumed</p></div>
    <div class="card row pop" style="--i:4; --c:var(--m); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--m)"><i data-ico="doc" data-size="64"></i></div><p class="t">Briefs are <span class="km">synthetic</span>, rectangular gable attics only</p></div>
    <div class="card row pop" style="--i:5; --c:var(--m); justify-content:flex-start; gap:26px"><div class="pc s" style="--c:var(--m)"><i data-ico="question" data-size="64"></i></div><p class="t">Not yet trained: <span class="km">nothing</span> here has been learned</p></div>
  </div>
  <div class="abs grid g3" style="left:90px; top:770px; width:1740px; gap:36px">
    <div class="card row pop" style="--i:7; --c:var(--b); justify-content:flex-start; gap:22px"><div class="pc s" style="--c:var(--b)"><i data-ico="brain" data-size="64"></i></div><p class="t">Fine-tune on <span class="kb">train</span></p></div>
    <div class="card row pop" style="--i:8; --c:var(--o); justify-content:flex-start; gap:22px"><div class="pc s" style="--c:var(--o)"><i data-ico="check" data-size="64"></i></div><p class="t">Engine scores the <span class="ko">answers</span> on ${fmt(summary.split.test)} test tasks</p></div>
    <div class="card row pop" style="--i:9; --c:var(--b); justify-content:flex-start; gap:22px"><div class="pc s" style="--c:var(--b)"><i data-ico="globe" data-size="64"></i></div><p class="t">More <span class="kb">LoD2</span> tiles of NRW</p></div>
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
.bar i { display: block; height: 8px; }
.wr { display: flex; align-items: flex-start; gap: 14px; height: 158px; margin-bottom: 6px; }
.wl { width: 150px; font-weight: 700; font-size: 20px; color: var(--mute); line-height: 1.25; padding-top: 30px; } .wl b { color: var(--ink); font-size: 24px; font-weight: 900; }
.wc { width: 172px; flex: none; } .ws { font-weight: 900; font-size: 26px; line-height: 1.1; margin-top: 8px; font-variant-numeric: tabular-nums; }
`;
let h = TEMPLATE;
h = h.replace(/<title>[^<]*<\/title>/, '<title>pitchWise - layout variants and their scores</title>');
h = h.replace(/<!-- MID 3020[^>]*-->/, '<!-- pitchWise layout variants: generated by presentation/build-variants.mjs from server/training/out. -->');
h = h.replace('</style>', () => css + '</style>');
h = h.replace(/Feniche · MID 3020 · first presentation · 5 Nov 2026/, 'Feniche · pitchWise · layout variants · 9 Dec 2026');
const a = h.indexOf('<!-- 1 title -->'), b = h.indexOf('<div id="tbar">');
h = h.slice(0, a) + slides + '\n' + h.slice(b);
fs.writeFileSync(P('presentation/pitchwise-variants.src.html'), h);
const FONT = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700;800&display=swap">';
fs.writeFileSync(P('presentation/pitchwise-variants.fragment.html'), h.replace('</title>', () => '</title><meta name="claude:search" content="A slide deck of floor-plan layout variants for attic rooms under pitched roofs, each shown as a drawn plan next to its score. Slides cover the method, the roof prior, variant sheets, an overview of many layouts, the score spread, a best-against-worse pair, the training files and the limits. White slides with pictograms, orange blue and red accents, a laser pointer and a timer."><meta name="claude:viewport-fit-sides" content="cover">' + FONT));
fs.writeFileSync(P('presentation/pitchwise-variants.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + FONT + h);
console.log('built', (h.length / 1e3).toFixed(0) + ' KB;', 'sheets:', sheets.map((t) => t.task + ' ' + t.brief.rooms.length + ' rooms').join(', '), '; wall rows', wallTasks.length, '; pair', pr.task, pr.chosen_score, pr.rejected_score);
