// pitchWise: creative space and AI training, five slides for five minutes, in the nada_presentations style. One moving picture per slide (creative-scenes.js), drawn from the app's own data.
//   node presentation/data/make_creative_sample.mjs ; .venv\Scripts\python presentation\data\make_training_sample.py ; node presentation/data/make_proposals_sample.mjs
//   node presentation/build-creative.mjs        writes presentation/pitchwise-creative.html (stand-alone) and .fragment.html (for the Artifact tool)
import fs from 'node:fs';
const P = (p) => new URL(p, import.meta.url), json = (f) => JSON.parse(fs.readFileSync(P(`data/${f}`), 'utf8'));
const TEMPLATE = fs.readFileSync('C:/Users/nadaf/.claude/skills/nada_presentations/template.src.html', 'utf8');
const D = json('creative_sample.json'), T = json('training_sample.json'), Q = json('proposals_sample.json');
const en = (n) => n.toLocaleString('en-US'), pct = (v) => (100 * v).toFixed(1);
const css = `
.cv { position: absolute; display: block; }
[data-at] { opacity: 0; } [data-at].in { animation: pop .6s cubic-bezier(.2, .9, .25, 1.2) forwards; }
.num { font-weight: 900; font-size: 104px; line-height: .95; letter-spacing: -.03em; font-variant-numeric: tabular-nums; } .num small { font-size: 44px; letter-spacing: 0; }
.ok { display: flex; align-items: center; gap: 18px; font-size: 28px; font-weight: 800; margin-top: 16px; } .ok b { color: var(--mute); font-weight: 700; font-size: 22px; margin-left: auto; }
.ok i { flex: none; width: 40px; height: 40px; border-radius: 50%; background: var(--b); border: 4px solid var(--ink); position: relative; } .ok i::after { content: ''; position: absolute; left: 10px; top: 4px; width: 8px; height: 15px; border: solid #fff; border-width: 0 4px 4px 0; transform: rotate(45deg); }
.src { position: absolute; left: 90px; top: 1022px; width: 1740px; font-size: 21px; font-weight: 700; color: var(--mute); line-height: 1.3; }
`;
const canvas = (w, h, x, y) => `<canvas class="cv" data-w="${w}" data-h="${h}" style="left:${x}px; top:${y}px"></canvas>`;
const slides = `
<section class="slide" id="s1">
  <div class="tag pop" style="--i:0">pitchWise · Detmold School of Design</div>
  <h1 class="pop" style="--i:1; margin-top:24px; width:800px">Space <span class="km">under</span> the <span class="kb">slope</span></h1>
  <p class="big pop" style="--i:3; margin-top:44px; width:640px">Storage in the eaves, a mezzanine under the ridge, and an AI that learns to plan them</p>
  <div class="abs pop" style="--i:5; left:90px; top:850px"><p class="t">Nada Feniche</p><p class="small" style="margin-top:6px">Detmold School of Design, TH OWL</p></div>
  ${canvas(1120, 800, 760, 190)}
</section>

<section class="slide" id="s2">
  <div class="tag pop" style="--i:0">Creative solutions</div>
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

<section class="slide" id="s3">
  <div class="tag pop" style="--i:0">AI training 1 · the eyes</div>
  <h2 class="pop" style="--i:1">DINO learns to <span class="kb">read a plan</span></h2>
  ${canvas(1740, 840, 90, 176)}
  <div class="abs row" style="left:890px; top:856px; width:940px; gap:30px; justify-content:flex-start">
    <div class="card" data-at="1.6" style="--c:var(--b); padding:16px 26px; flex:1"><div class="num kb" style="font-size:72px"><span id="found">0</span><small>%</small></div><p class="small">found in ${T.test.plans} new plans</p></div>
    <div class="card" data-at="9.5" style="--c:var(--o); padding:16px 26px; flex:1"><div class="num ko" style="font-size:72px" id="seen"></div><p class="small">found in this plan</p></div>
  </div>
  <p class="src pop" style="--i:6; top:1034px">Trained and tested on drawings made by our own engine, not yet on scans or sketches. Grounding DINO: Liu et al. 2023, arXiv 2303.05499.</p>
</section>

<section class="slide" id="s4">
  <div class="tag pop" style="--i:0">AI training 2 · the designer</div>
  <h2 class="pop" style="--i:1">The engine is the <span class="ko">teacher</span></h2>
  ${canvas(1740, 800, 90, 190)}
  <p class="src pop" style="--i:6; top:1002px">Small model: 5 million parameters, tested on 9,495 roofs it had never seen. Qwen: 60 of these roofs, not trained by us yet.<br>Rewarding by measuring: after Lara et al. 2026, arXiv 2605.14117.</p>
</section>

<section class="slide" id="s5">
  <div class="tag pop" style="--i:0">All together</div>
  <h2 class="pop" style="--i:1">The plan <span class="km">repairs</span> <span class="kb">itself</span></h2>
  ${canvas(1740, 760, 90, 200)}
  <div class="abs" data-at="1.4" style="left:90px; top:800px; width:400px"><div class="num kb"><span id="score">0</span> <small>/ 100</small></div><p class="small" id="who" style="margin-top:8px">first plan</p></div>
  __RESULT__
</section>
`;
// the measured loop: make_loop_result.py writes it from the DAG's own table
const L = (() => { try { return json('loop_result.json'); } catch { return null; } })();
const result = L ? `<div class="abs row" style="left:1110px; top:745px; width:720px; gap:30px; align-items:stretch">
    <div class="card" data-at="5" style="--c:var(--b); padding:20px 24px; flex:1"><div class="num kb" style="font-size:84px">${L.better}<small> of ${L.plans}</small></div><p class="small" style="margin-top:10px; font-size:24px">plans got better,<br>${L.worse_grade === 0 ? 'no grade got worse' : L.worse_grade + ' got worse'}</p></div>
    <div class="card" data-at="6" style="--c:var(--o); padding:20px 24px; flex:1"><div class="num ko" style="font-size:84px"><small>${L.before} to </small>${L.after}</div><p class="small" style="margin-top:10px; font-size:24px">problems, ${L.unavoidable} of them<br>no layout can solve</p></div>
  </div>
  <p class="src pop" style="--i:6; top:1030px">${L.plans} requests on 4 roofs, run once on a laptop. Without Qwen: ${L.without_qwen.after} problems left. Next: Airflow on the lab server, training Qwen.</p>` : '';
let h = TEMPLATE;
const swap = (a, b) => { if (!(a instanceof RegExp ? a.test(h) : h.includes(a))) throw new Error('the template changed: ' + a); h = h.replace(a, () => b); };
swap(/<title>[^<]*<\/title>/, '<title>pitchWise - space under the slope</title>');
swap(/<!-- MID 3020[^>]*-->/, '<!-- pitchWise, creative space and AI training: built by presentation/build-creative.mjs, scenes in creative-scenes.js. -->');
swap('</style>', css + '</style>');
swap(/Feniche · MID 3020 · first presentation · 5 Nov 2026/, 'Feniche · pitchWise · 16 Dec 2026');
swap('TOTAL = 600', 'TOTAL = 300'); swap('<small>10 MIN</small><span id="tt">10:00</span>', '<small>5 MIN</small><span id="tt">5:00</span>');
h = h.replaceAll('left <= 120', 'left <= 60').replace('left <= 30', 'left <= 15');
const a = h.indexOf('<!-- 1 title -->'), b = h.indexOf('<div id="tbar">'); h = h.slice(0, a) + slides.replace('__RESULT__', result) + '\n' + h.slice(b);
const end = h.lastIndexOf('</script>'); h = h.slice(0, end) + `const D = ${JSON.stringify(D)}, T = ${JSON.stringify(T)}, Q = ${JSON.stringify(Q)};\n` + fs.readFileSync(P('creative-scenes.js'), 'utf8') + h.slice(end);
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700;800&display=swap">';
fs.writeFileSync(P('pitchwise-creative.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + FONTS + h);
fs.writeFileSync(P('pitchwise-creative.fragment.html'), '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + h.replace('</title>', () => '</title><meta name="claude:search" content="A five-slide, five-minute animated deck about pitchWise: eaves storage and a mezzanine under a pitched roof, how Grounding DINO and a small model were trained with an engine as teacher, and a loop in which a floor plan repairs itself."><meta name="claude:viewport-fit-sides" content="cover">' + FONTS));
console.log('built', (h.length / 1e3).toFixed(0), 'KB;', en(T.report.drawings), 'drawings,', pct(T.test.recall), '% found', L ? `; loop: ${L.better} of ${L.plans} better, problems ${L.before} to ${L.after}` : '; loop not measured yet');
