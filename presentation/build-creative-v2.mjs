// pitchWise V2: how it learns, from which databases and papers, what went wrong, and the recorded app. Thirteen slides, nada_presentations style. The first version (pitchwise-creative.html) stays as it is.
//   node presentation/data/make_v2_sample.mjs                                      real failed plans and their repairs
//   .venv\Scripts\python server\eval\record_deck_video.py app                      the recorded app, pitchwise-app-v2.mp4
//   node presentation/data/make_error_sample.mjs                                    where the trained model fails
//   node presentation/build-creative-v2.mjs                                        writes pitchwise-creative-v2.html (needs the mp4 next to it) and .fragment.html
import fs from 'node:fs';
import { NEUFERT_TABLE, WORK, BODY, BED } from '../shared/neufert.js';
const P = (p) => new URL(p, import.meta.url), json = (f) => JSON.parse(fs.readFileSync(P(f), 'utf8')), lines = (f) => fs.readFileSync(P(f), 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const TEMPLATE = fs.readFileSync('C:/Users/nadaf/.claude/skills/nada_presentations/template.src.html', 'utf8');
const D = json('data/creative_sample.json'), T = json('data/training_sample.json'), Q = json('data/proposals_sample.json'), V = json('data/v2_sample.json'), L = json('data/loop_result.json'), VIDEO = json('pitchwise-app-v2.json'), E = json('data/error_sample.json');
const en = (n) => Math.round(n).toLocaleString('en-US'), pct = (v) => +(100 * v).toFixed(1);

// ---- the roofs of Germany, Detmold, Neufert
const map = json('data/states_svg.json'), osm = json('../shared/statePatterns.json'), lod = json('../shared/lod2Patterns.json'), town = json('data/detmold.json'), res = json('../server/training/out/creative/results.json'), sum = json('../server/training/out/creative/summary.json');
const states = Object.fromEntries(Object.entries(osm.states).map(([id, q]) => [id, { d: map.states[id].d, cx: Math.round(map.states[id].cx), cy: Math.round(map.states[id].cy), n: q.n, gabled: q.share.gabled }]));
const add = (f) => Object.values(osm.states).reduce((a, q) => a + f(q), 0), mid = [17000, 2500], rad = 200; // 200 m around the densest group of gable houses in the file, which counts in 0.1 m
const near = town.buildings.flatMap((b) => { const n = [...b.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [(+m[1] - mid[0]) / 10, (+m[2] - mid[1]) / 10]); return n.length > 2 && n.some(([a, c]) => Math.hypot(a, c) < rad) ? [[`M${n.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}Z`, b.r === 2 ? 1 : b.r > 2 || b.r === 1 ? 2 : 0]] : []; });
const G = {
  states, order: Object.keys(states).sort((a, b) => states[a].cy - states[b].cy), total: add((q) => q.n), gabled: add((q) => q.counts.gabled), lod2: lod.n, gabledLod2: lod.gabled_n, p10: lod.gabled_pitch.p10, p90: lod.gabled_pitch.p90,
  pitch: Object.entries(lod.gabled_pitch_hist).filter(([k]) => +k.split('-')[0] < 60).map(([k, n]) => [+k.split('-')[0], n]), flats: 16744, neufert: NEUFERT_TABLE.length, town: { r: rad, b: near },
  work: [WORK.floor, WORK.kneel, WORK.stand].map((q) => ({ top: q.top, head: q.head })), loft: [{ h: BODY.kneeling.v }, { h: +(BED.mattress.v + BODY.sittingMattress.v - 0.005).toFixed(2) }, { h: BODY.sittingChair.v }],
};
// ---- the training as it was logged
const sft = lines('../server/training/out/creative_sft.log').filter((q) => q.epoch), rl = lines('../server/training/out/creative_grpo_neufert.log').filter((q) => q.step != null), one = (k) => res.results[k]['one answer'], small = res.results.grpo_neufert['on the roofs Qwen was asked'];
const K = { tasks: sum.tasks, drawings: T.report.drawings, sftQwen: Object.values(sum.sftSplit).reduce((a, b) => a + b, 0), sft: sft.map((q) => [q.epoch, pct(q.valAllRules)]), rl: rl.map((q) => [q.step, pct(q.valAllRules)]), test: [pct(one('sft').allRules), pct(one('grpo_neufert').allRules)], testRoofs: one('sft').tasks, qwen: [V.llm.plain.first.buildable, V.llm.plain.first.allRules], small: [small.buildable, small.allRules] };
if (K.small[0] !== 1) throw new Error('the trained model no longer builds all 60 roofs: correct the text of slide 9');

// ---- formulas in MathML
const mi = (s) => `<mi>${s}</mi>`, mo = (s) => `<mo${'()|'.includes(s) ? ' stretchy="false"' : ''}>${s}</mo>`, mn = (s) => `<mn>${s}</mn>`, row = (...a) => `<mrow>${a.join('')}</mrow>`, sub = (a, b) => `<msub>${a}${b}</msub>`, sup = (a, b) => `<msup>${a}${b}</msup>`, frac = (a, b) => `<mfrac>${a}${b}</mfrac>`, text = (s) => `<mtext>${s}</mtext>`, c = (k, s) => `<mrow class="${k}">${s}</mrow>`, math = (...a) => `<math display="block">${a.join('')}</math>`;
const sumOf = (a, b) => `<munderover><mo>∑</mo>${a}${b || '<mrow></mrow>'}</munderover>`, pi = (s = mi('θ')) => sub(mi('π'), s), yi = sub(mi('y'), mi('i'));
const F = {
  copy: math(sub(mi('L'), text('SFT')), mo('='), sub(mi('𝔼'), row(mi('x'), mo(','), mi('y'))), mo('['), mo('−'), sumOf(row(mi('t'), mo('='), mn(1)), mi('T')), mi('log'), '<mspace width=".2em"></mspace>', c('kb', pi()), mo('('), c('kb', sub(mi('y'), mi('t'))), mo('|'), sub(mi('y'), row(mo('&lt;'), mi('t'))), mo(','), mi('x'), mo(')'), mo(']')),
  compare: math(c('kb', sub('<mover><mi>A</mi><mo>^</mo></mover>', mi('i'))), mo('='), frac(row(c('km', row(mi('R'), mo('('), mi('x'), mo(','), yi, mo(')'))), mo('−'), c('ko', sub(mi('μ'), mi('x')))), row(sub(mi('σ'), mi('x')), mo('+'), mi('ε')))),
  push: math(sub(mi('L'), text('GRPO')), mo('='), sub(mi('𝔼'), mi('x')), mo('['), frac(mn(1), mi('G')), sumOf(row(mi('i'), mo('='), mn(1)), mi('G')), frac(row(pi(), mo('('), yi, mo('|'), mi('x'), mo(')')), row(pi(sub(mi('θ'), text('old'))), mo('('), yi, mo('|'), mi('x'), mo(')'))), c('kb', sub('<mover><mi>A</mi><mo>^</mo></mover>', mi('i'))), mo(']')),
  judge: math(mi('R'), mo('='), frac(mn(1), mn(5)), mo('('), c('kb', mi('s')), mo('+'), c('ko', mi('m')), mo('+'), c('kb', mi('w')), mo('+'), c('km', mi('n')), mo('+'), c('kb', mi('l')), mo(')'), mo(','), '<mspace width=".7em"></mspace><mtext style="font-size:.72em">0 if it cannot be built</mtext>'),
  sum: math(mo('|'), sumOf(mi('r')), sub(mi('A'), mi('r')), mo('−'), sub(mi('A'), text('floor')), mo('|'), mo('≤'), c('kb', row(mn('0.25'), mo('·'), sub(mi('A'), text('floor'))))),
};

const css = `
.cv { position: absolute; display: block; }
[data-at] { opacity: 0; } [data-at].in { animation: pop .6s cubic-bezier(.2, .9, .25, 1.2) forwards; }
.num { font-weight: 900; font-size: 104px; line-height: .95; letter-spacing: -.03em; font-variant-numeric: tabular-nums; } .num small { font-size: 44px; letter-spacing: 0; }
.ok { display: flex; align-items: center; gap: 18px; font-size: 28px; font-weight: 800; margin-top: 16px; } .ok b { color: var(--mute); font-weight: 700; font-size: 22px; margin-left: auto; }
.ok i { flex: none; width: 40px; height: 40px; border-radius: 50%; background: var(--b); border: 4px solid var(--ink); position: relative; } .ok i::after { content: ''; position: absolute; left: 10px; top: 4px; width: 8px; height: 15px; border: solid #fff; border-width: 0 4px 4px 0; transform: rotate(45deg); }
.src { position: absolute; left: 90px; top: 1034px; width: 1740px; font-size: 21px; font-weight: 700; color: var(--mute); line-height: 1.3; }
.pose { position: absolute; border: 4px solid var(--line); padding: 10px 16px; width: 262px; background: #fff; transition: border-color .25s, box-shadow .25s, transform .25s; } .pose b { display: block; font-size: 27px; font-weight: 800; } .pose span { font-size: 20px; font-weight: 700; color: var(--mute); } .pose.hot { border-color: var(--ink); box-shadow: 8px 8px 0 var(--c); transform: translateY(-4px); }
.fx { position: absolute; border: 5px solid var(--ink); box-shadow: 10px 10px 0 var(--c); background: #fff; padding: 14px 22px; } .fx h3 { font-size: 29px; font-weight: 800; display: flex; align-items: baseline; gap: 14px; } .fx h3 span { font-size: 19px; font-weight: 700; color: var(--mute); margin-left: auto; }
.fx math { font-family: 'Cambria Math', 'STIX Two Math', 'Latin Modern Math', math; font-size: 29px; margin: 22px 0 0; text-align: left; } .fx.w math { font-size: 37px; }
video { display: block; background: #fff; border: 5px solid var(--ink); box-shadow: 12px 12px 0 var(--b); }
`;
const canvas = (w, h, x, y) => `<canvas class="cv" data-w="${w}" data-h="${h}" style="left:${x}px; top:${y}px"></canvas>`;
const pose = (k, x, color, name, note) => `<div class="pose" data-k="${k}" style="left:${x}px; top:884px; --c:var(--${color})"><b>${name}</b><span>${note}</span></div>`;
const fx = (at, x, y, w, h, color, title, from, f, cls = '') => `<div class="fx ${cls}" data-at="${at}" style="left:${x}px; top:${y}px; width:${w}px; height:${h}px; --c:var(--${color})"><h3>${title}<span>${from}</span></h3>${f}</div>`;
const slides = `
<section class="slide" id="s1">
  <div class="tag pop" style="--i:0">pitchWise · Detmold School of Design</div>
  <h1 class="pop" style="--i:1; margin-top:24px; width:800px">Space <span class="km">under</span> the <span class="kb">slope</span></h1>
  <p class="big pop" style="--i:3; margin-top:44px; width:640px">How an AI learns to plan under a pitched roof, from which data, and what went wrong</p>
  <div class="abs pop" style="--i:5; left:90px; top:850px"><p class="t">Nada Feniche</p><p class="small" style="margin-top:6px">Detmold School of Design, TH OWL</p></div>
  ${canvas(1120, 800, 760, 190)}
</section>

<section class="slide" id="a1">
  <div class="tag pop" style="--i:0">What went wrong 1 · the rooms</div>
  <h2 class="pop" style="--i:1">Plans that made <span class="km">no sense</span></h2>
  ${canvas(1740, 840, 90, 184)}
  <p class="src pop" style="--i:6">${V.stats.plans} first tries of our own plan generator for ${V.stats.requests} requests on ${V.stats.roofs} roofs. Shown: the real plans, with the furniture the app places.</p>
</section>

<section class="slide" id="a3">
  <div class="tag pop" style="--i:0">What it learns from</div>
  <h2 class="pop" style="--i:1">The databases behind <span class="kb">pitchWise</span></h2>
  ${canvas(1740, 840, 90, 176)}
  <p class="src pop" style="--i:6; top:1006px">OpenStreetMap contributors (ODbL), Geofabrik, 1 Nov 2026 · NRW LoD2, opengeodata.nrw.de · van Engelenburg et al. 2024, arXiv 2407.10121 · Neufert 2012. From the book only dimensions with their page, no text and no drawings.</p>
</section>

<section class="slide" id="a4">
  <div class="tag pop" style="--i:0">The databases · the roofs of Germany</div>
  <h2 class="pop" style="--i:1">16 state files, one <span class="ko">roof shape</span></h2>
  ${canvas(1740, 850, 90, 176)}
  <p class="src pop" style="--i:6">Map: share of gable roofs, OpenStreetMap, shown in the app only. The training uses the measured roofs of Detmold (LoD2 NRW).</p>
</section>

<section class="slide" id="a5">
  <div class="tag pop" style="--i:0">The databases · Neufert</div>
  <h2 class="pop" style="--i:1">The <span class="km">body</span> decides the height</h2>
  ${canvas(1740, 700, 90, 176)}
  ${pose(0, 90, 'b', 'sitting', 'p. 28, fig. 19')}${pose(1, 372, 'b', 'kneeling', 'p. 28, fig. 17')}${pose(2, 654, 'b', 'standing', 'p. 28, fig. 16')}
  ${pose(0, 1000, 'o', 'store', 'p. 28, fig. 5')}${pose(1, 1282, 'o', 'sleep', 'p. 28, 158')}${pose(2, 1564, 'o', 'work', 'p. 28, fig. 18')}
  <p class="src pop" style="--i:6">Neufert, Architects' Data, 4th English ed. 2012. Our own pictograms. ${G.neufert} dimensions with their page are rules in the engine.</p>
</section>

<section class="slide" id="a6">
  <div class="tag pop" style="--i:0">The papers</div>
  <h2 class="pop" style="--i:1">Two papers and their <span class="kb">formulas</span></h2>
  ${fx(0.4, 90, 184, 540, 416, 'b', '1 copy', 'Lara et al.', F.copy)}${fx(1.8, 690, 184, 540, 416, 'o', '2 compare', 'Lara et al.', F.compare)}${fx(4, 1290, 184, 540, 416, 'm', '3 push', 'Lara et al.', F.push)}
  ${fx(6, 90, 636, 850, 380, 'm', '4 the judge', 'ours, after Lara et al.', F.judge, 'w')}${fx(7.8, 1000, 636, 830, 380, 'b', '5 does the floor add up?', 'ResPlan', F.sum, 'w')}
  ${canvas(1740, 850, 90, 180)}
  <p class="src pop" style="--i:6">Lara et al. 2026, arXiv 2605.14117 (their judge compares floor areas) · ResPlan: Abouagour &amp; Garyfallidis 2025, arXiv 2508.14006</p>
</section>

<section class="slide" id="a7">
  <div class="tag pop" style="--i:0">The training</div>
  <h2 class="pop" style="--i:1">One <span class="kb">encodes</span> the roof, one <span class="ko">decodes</span></h2>
  ${canvas(1740, 846, 90, 180)}
  <p class="src pop" style="--i:6">An analogy: technically one Transformer, ${(res.parameters / 1e6).toFixed(1)} million weights, trained on a laptop. Qwen is not trained by us yet.</p>
</section>

<section class="slide" id="s3">
  <div class="tag pop" style="--i:0">The training · the eyes</div>
  <h2 class="pop" style="--i:1">DINO learns to <span class="kb">read a plan</span></h2>
  ${canvas(1740, 840, 90, 176)}
  <div class="abs row" style="left:890px; top:856px; width:940px; gap:30px; justify-content:flex-start">
    <div class="card" data-at="1.6" style="--c:var(--b); padding:16px 26px; flex:1"><div class="num kb" style="font-size:72px"><span id="found">0</span><small>%</small></div><p class="small">found in ${T.test.plans} new plans</p></div>
    <div class="card" data-at="9.5" style="--c:var(--o); padding:16px 26px; flex:1"><div class="num ko" style="font-size:72px" id="seen"></div><p class="small">found in this plan</p></div>
  </div>
  <p class="src pop" style="--i:6">Trained and tested on drawings made by our own engine, not yet on scans or sketches. Grounding DINO: Liu et al. 2023, arXiv 2303.05499.</p>
</section>

<section class="slide" id="a2">
  <div class="tag pop" style="--i:0">What went wrong 2 · under the roof</div>
  <h2 class="pop" style="--i:1">Same roof, <span class="km">untrained</span> vs <span class="kb">trained</span></h2>
  ${canvas(1740, 840, 90, 184)}
  <p class="src pop" style="--i:6">Two different models, the same ${V.llm.tasks} roofs: Qwen as it comes, our small model after training. Structure and fire safety are not checked.</p>
</section>

<section class="slide" id="a9">
  <div class="tag pop" style="--i:0">Spotting errors</div>
  <h2 class="pop" style="--i:1">Three plots show <span class="km">where it fails</span></h2>
  ${canvas(1780, 840, 90, 180)}
  <p class="src pop" style="--i:6">Our small model, ${en(E.tests)} test roofs, ${E.wrong} wrong. Outlier: over 1 m³ off; on the line: at most 0.5 m³ off. Real roofs: LoD2 Detmold.</p>
</section>

<section class="slide" id="s2">
  <div class="tag pop" style="--i:0">What it proposes today</div>
  <h2 class="pop" style="--i:1">The low zone <span class="kb">stores</span>, the ridge <span class="ko">sleeps</span></h2>
  ${canvas(1120, 850, 60, 170)}
  <div class="abs" style="left:1210px; top:210px; width:620px">
    <div class="card" data-at="4" style="--c:var(--b)"><div class="num kb"><span id="m3">0</span> <small>m³</small></div><p class="t">storage in the low zone</p></div>
    <div class="card" data-at="8.8" style="--c:var(--o); margin-top:34px"><div class="num ko">+<span id="mz">0</span> <small>m²</small></div><p class="t">to sleep, under the ridge</p></div>
    <div style="margin-top:34px">
      <div class="ok" data-at="13"><i></i>Can I reach it?<b>p. 28</b></div>
      <div class="ok" data-at="13.4"><i></i>Can I sit up in bed?<b>p. 28</b></div>
      <div class="ok" data-at="13.8"><i></i>Can I climb up?<b>p. 121</b></div>
      <div class="ok" data-at="14.2"><i></i>Is there a guard rail?<b>p. 122</b></div>
    </div>
  </div>
  <p class="src pop" style="--i:6">Checked with Neufert, Architects' Data, 4th ed. (2012). Structure, fire safety and the building permit are not checked.</p>
</section>

<section class="slide" id="s5">
  <div class="tag pop" style="--i:0">All together</div>
  <h2 class="pop" style="--i:1">The plan <span class="km">repairs</span> <span class="kb">itself</span></h2>
  ${canvas(1740, 760, 90, 200)}
  <div class="abs" data-at="1.4" style="left:90px; top:800px; width:400px"><div class="num kb"><span id="score">0</span> <small>/ 100</small></div><p class="small" id="who" style="margin-top:8px">first plan</p></div>
  <div class="abs row" style="left:1110px; top:745px; width:720px; gap:30px; align-items:stretch">
    <div class="card" data-at="5" style="--c:var(--b); padding:20px 24px; flex:1"><div class="num kb" style="font-size:84px">${L.better}<small> of ${L.plans}</small></div><p class="small" style="margin-top:10px; font-size:24px">plans got better,<br>${L.worse_grade === 0 ? 'no grade got worse' : L.worse_grade + ' got worse'}</p></div>
    <div class="card" data-at="6" style="--c:var(--o); padding:20px 24px; flex:1"><div class="num ko" style="font-size:84px"><small>${L.before} to </small>${L.after}</div><p class="small" style="margin-top:10px; font-size:24px">problems, ${L.unavoidable} of them<br>no layout can solve</p></div>
  </div>
  <p class="src pop" style="--i:6">${L.plans} requests on 4 roofs, run once on a laptop. Without Qwen: ${L.without_qwen.after} problems left. Next: Airflow on the lab server, training Qwen.</p>
</section>

<section class="slide" id="a8">
  <div class="tag pop" style="--i:0">The app, recorded</div>
  <h2 class="pop" style="--i:1">One request, from <span class="ko">words</span> to a <span class="kb">plan</span></h2>
  <video class="abs" src="pitchwise-app-v2.mp4" muted playsinline preload="auto" style="left:90px; top:190px; width:1312px; height:820px"></video>
  <div class="abs" style="left:1462px; top:200px; width:368px">
    <div class="card" data-at="1" style="--c:var(--b); padding:22px 24px"><div class="num kb" style="font-size:80px">${VIDEO.said.asked.seconds}<small> s</small></div><p class="small">until the answer, played faster here</p></div>
    <div class="card" data-at="1.6" style="--c:var(--o); padding:22px 24px; margin-top:38px"><div class="num ko" style="font-size:80px">${VIDEO.said.asked.options.length}</div><p class="small">plans, the best one checked in full</p></div>
    <div class="card" data-at="2.2" style="--c:var(--m); padding:22px 24px; margin-top:38px"><div class="num km" style="font-size:80px">28°</div><p class="small">too low for a bed: it says so</p></div>
  </div>
  ${canvas(10, 10, 0, 0)}
  <p class="src pop" style="--i:6">A real run on 16 Dec 2026: Qwen 3.8 27B on the lab server, the engine and DINO on a laptop. A concept layout, not a permit drawing.</p>
</section>
`;
let h = TEMPLATE;
const swap = (a, b) => { if (!(a instanceof RegExp ? a.test(h) : h.includes(a))) throw new Error('the template changed: ' + a); h = h.replace(a, () => b); };
swap(/<title>[^<]*<\/title>/, '<title>pitchWise V2 - how it learns</title>');
swap(/<!-- MID 3020[^>]*-->/, '<!-- pitchWise V2: built by presentation/build-creative-v2.mjs, scenes in creative-scenes.js and creative-v2-scenes.js. -->');
swap('</style>', css + '</style>');
swap(/Feniche · MID 3020 · first presentation · 5 Nov 2026/, 'Feniche · pitchWise V2 · 16 Dec 2026');
const a = h.indexOf('<!-- 1 title -->'), b = h.indexOf('<div id="tbar">'); h = h.slice(0, a) + slides + '\n' + h.slice(b);
// the old scenes, with the new ones in front of the runner
let scenes = fs.readFileSync(P('creative-scenes.js'), 'utf8'); const RUN = '// ---------------------------------------------------------------- running them', DRAW = 'draw = { s1, s2, s3, s4, s5 }';
if (!scenes.includes(RUN) || !scenes.includes(DRAW)) throw new Error('creative-scenes.js changed');
scenes = scenes.replace(RUN, () => fs.readFileSync(P('creative-v2-scenes.js'), 'utf8') + RUN).replace(DRAW, 'draw = { s1, s2, s3, s5, a1, a2, a3, a4, a5, a6, a7, a8, a9 }');
const end = h.lastIndexOf('</script>'); h = h.slice(0, end) + `const D = ${JSON.stringify(D)}, T = ${JSON.stringify(T)}, Q = ${JSON.stringify(Q)}, V = ${JSON.stringify(V)}, G = ${JSON.stringify(G)}, K = ${JSON.stringify(K)}, E = ${JSON.stringify(E)};\n` + scenes + h.slice(end);
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700;800&display=swap">';
fs.writeFileSync(P('pitchwise-creative-v2.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + FONTS + h);
fs.writeFileSync(P('pitchwise-creative-v2.fragment.html'), '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + h.replace('</title>', () => '</title><meta name="claude:search" content="A thirteen-slide animated deck about pitchWise V2: floor plans that made no sense and their repair, the databases (roofs of Germany from OpenStreetMap, LoD2 Detmold, Modified Swiss Dwellings, Neufert), the formulas of two papers, the training shown as an encoder and a decoder, and a recorded run of the app."><meta name="claude:viewport-fit-sides" content="cover">' + FONTS));
console.log('built', (h.length / 1e3).toFixed(0), 'KB;', near.length, 'buildings of Detmold;', en(G.total), 'dwellings,', G.neufert, 'Neufert dimensions; tested', K.test.join(' to '), '% on', en(K.testRoofs), 'roofs; small model on Qwen\'s roofs', K.small.join(' / '), '; video', VIDEO.seconds, 's');
