// pitchWise V3: the V2 deck with the formulas slide as five short films for architects. V2 stays as it is: this script reads its HTML and swaps one slide and its scene.
//   node presentation/build-creative-v3.mjs        writes pitchwise-creative-v3.html and .fragment.html (the recorded app, pitchwise-app-v2.mp4, stays next to it)
import fs from 'node:fs';
const P = (p) => new URL(p, import.meta.url), QW = JSON.parse(fs.readFileSync(P('data/qwen_stage1.json'), 'utf8')), QR = JSON.parse(fs.readFileSync(P('data/qwen_result.json'), 'utf8')); // both from data/make_qwen_result.py

// ---- formulas in MathML; the classes t1, t2 … are the parts that light up and get their meaning in creative-v3-scenes.js
const mi = (s) => `<mi>${s}</mi>`, mo = (s) => `<mo${'()|'.includes(s) ? ' stretchy="false"' : '[]'.includes(s) ? ' stretchy="true" maxsize="2.3em"' : ''}>${s}</mo>`, mn = (s) => `<mn>${s}</mn>`, row = (...a) => `<mrow>${a.join('')}</mrow>`, sub = (a, b) => `<msub>${a}${b}</msub>`, frac = (a, b) => `<mfrac>${a}${b}</mfrac>`, text = (s) => `<mtext>${s}</mtext>`, t = (k, ...s) => `<mrow class="${k}">${s.join('')}</mrow>`, gap = (w) => `<mspace width="${w}em"></mspace>`, math = (...a) => `<math display="block">${a.join('')}</math>`;
const sumOf = (a, b) => `<munderover><mo>∑</mo>${a}${b || '<mrow></mrow>'}</munderover>`, pi = (s = mi('θ')) => sub(mi('π'), s), yi = sub(mi('y'), mi('i')), adv = sub('<mover><mi>A</mi><mo>^</mo></mover>', mi('i'));
const F = [
  math(sub(mi('L'), text('SFT')), mo('='), sub(mi('𝔼'), row(mi('x'), mo(','), mi('y'))), mo('['), gap(0.1), sumOf(row(mi('t'), mo('='), mn(1)), mi('T')), t('t5 km', mo('−'), mi('log')), gap(0.35), t('t4', pi()), gap(0.15), mo('('), gap(0.15), t('t3 kb', sub(mi('y'), mi('t'))), gap(0.2), mo('|'), gap(0.2), t('t2 ko', sub(mi('y'), row(mo('&lt;'), mi('t')))), mo(','), gap(0.3), t('t1', mi('x')), gap(0.15), mo(')'), mo(']')),
  math(t('t4 kb', adv), mo('='), frac(row(t('t1', mi('R'), mo('('), mi('x'), mo(','), yi, mo(')')), gap(0.2), mo('−'), gap(0.2), t('t2 ko', sub(mi('μ'), mi('x')))), row(t('t3', sub(mi('σ'), mi('x'))), mo('+'), mi('ε')))),
  math(sub(mi('L'), text('GRPO')), mo('='), sub(mi('𝔼'), mi('x')), mo('['), gap(0.1), t('t4', frac(mn(1), mi('G')), sumOf(row(mi('i'), mo('='), mn(1)), mi('G'))), gap(0.15), frac(t('t1 kb', pi(), mo('('), yi, mo('|'), mi('x'), mo(')')), t('t2', pi(sub(mi('θ'), text('old'))), mo('('), yi, mo('|'), mi('x'), mo(')'))), gap(0.25), t('t3 ko', adv), mo(']')),
  math(t('t7', mi('R')), mo('='), frac(mn(1), mn(5)), mo('('), gap(0.15), t('t1 kb', mi('s')), gap(0.1), mo('+'), gap(0.1), t('t2 ko', mi('m')), gap(0.1), mo('+'), gap(0.1), t('t3 kb', mi('w')), gap(0.1), mo('+'), gap(0.1), t('t4 km', mi('n')), gap(0.1), mo('+'), gap(0.1), t('t5 kb', mi('l')), gap(0.15), mo(')'), mo(','), gap(0.6), t('t6 km', '<mtext style="font-size:.62em">0 if it cannot be built</mtext>')),
  math(mo('|'), gap(0.1), t('t1 kb', sumOf(mi('r')), sub(mi('A'), mi('r'))), gap(0.1), mo('−'), gap(0.1), t('t2 ko', sub(mi('A'), text('floor'))), gap(0.1), mo('|'), gap(0.2), mo('≤'), gap(0.2), t('t3 kb', mn('0.25'), mo('·'), sub(mi('A'), text('floor')))),
];
const NAMES = ['copy', 'compare', 'push', 'the judge', 'the floor'], SIZE = [54, 55, 43, 58, 50];
const css = `
.ft { position: absolute; top: 184px; width: 333px; height: 60px; border: 5px solid var(--ink); background: #fff; font: 800 27px/46px 'JetBrains Mono', Consolas, monospace; color: var(--mute); text-align: left; padding: 0 18px; cursor: pointer; overflow: hidden; } .ft b { color: inherit; margin-right: 12px; }
.ft i { position: absolute; left: 0; bottom: 0; height: 8px; width: 0; background: var(--c); } .ft.on { background: var(--c); color: #fff; } .ft.on i { background: var(--ink); }
.fm { position: absolute; left: 112px; top: 263px; width: 1136px; height: 246px; display: flex; align-items: center; justify-content: center; opacity: 0; pointer-events: none; } .fm math { font-family: 'Cambria Math', 'STIX Two Math', 'Latin Modern Math', math; margin: 0; }
`;
const COLOR = ['b', 'o', 'm', 'm', 'b'];
const slide = `<section class="slide" id="a6">
  <div class="tag pop" style="--i:0">The papers</div>
  <h2 class="pop" style="--i:1">Five <span class="kb">formulas</span>, one <span class="ko">design studio</span></h2>
  <canvas class="cv" data-w="1740" data-h="850" style="left:90px; top:184px"></canvas>
  ${NAMES.map((n, i) => `<button class="ft" data-k="${i}" style="left:${90 + i * 349}px; --c:var(--${COLOR[i]})"><b>${i + 1}</b>${n}<i></i></button>`).join('')}
  ${F.map((f, i) => `<div class="fm" data-k="${i}"><div style="font-size:${SIZE[i]}px">${f}</div></div>`).join('\n  ')}
  <p class="src pop" style="--i:6; top:1044px">Lara et al. 2026, arXiv 2605.14117 · ResPlan: Abouagour &amp; Garyfallidis 2025, arXiv 2508.14006 · 3 push: the wheel is an illustration</p>
</section>`;

// ---- added 18 Dec 2026: what training Qwen changed, measured on the GX10 (scene a10 in creative-v3-scenes.js)
const S60 = QR.same60, results = `<section class="slide" id="a10">
  <div class="tag pop" style="--i:0">The training · Qwen</div>
  <h2 class="pop" style="--i:1">Our <span class="kb">Qwen</span>, <span class="ko">trained</span> in two stages</h2>
  <canvas class="cv" data-w="1740" data-h="846" style="left:90px; top:180px"></canvas>
  <p class="src pop" style="--i:6">Judged by our engine. Ours: Qwen2.5-7B-Instruct + LoRA, ${QR.stage1.trainedM} M of ${(QR.stage1.allM / 1e3).toFixed(1)} B weights, GX10, 16–17 Dec 2026. Rectangular attics only.</p>
</section>`;
function en(n) { return Math.round(n).toLocaleString('en-US'); }

const part = fs.readFileSync(P('creative-v3-scenes.js'), 'utf8'), RUN = '// ---------------------------------------------------------------- running them';
function build(file, out, search) {
  let h = fs.readFileSync(P(file), 'utf8'); const swap = (a, b) => { const n = a instanceof RegExp ? (h.match(new RegExp(a.source, a.flags.replace('g', '') + 'g')) || []).length : h.split(a).length - 1; if (n !== 1) throw new Error(`${file} changed (${n} times): ${a}`); h = h.replace(a, typeof b === 'function' ? b : () => b); };
  swap(/<title>[^<]*<\/title>/, '<title>pitchWise V3 - the formulas, drawn</title>'); swap('Feniche · pitchWise V2 · 16 Dec 2026', 'Feniche · pitchWise V3 · 18 Dec 2026'); swap(/<!-- pitchWise V2: built by[^>]*-->/, '<!-- pitchWise V3: built by presentation/build-creative-v3.mjs from the V2 deck, the formulas slide and the Qwen results from creative-v3-scenes.js. -->');
  swap(/<section class="slide" id="a6">[\s\S]*?<\/section>/, slide); swap('</style>', css + '</style>');
  swap(/<section class="slide" id="s3">[\s\S]*?<\/section>/, (s3) => `${s3}\n\n${results}`);
  // Qwen is trained now (16-17 Dec 2026): the databases slide, the encoder slide and the repair slide say so
  swap("['Qwen', `${en(K.sftQwen)} examples are ready`, 'next', C.mute]", "['Qwen 7B', `${en(QR.stage1.examples)} examples, then ${en(QR.stage2.roofs)} judged roofs`, 'trained', C.b]");
  swap('Qwen is not trained by us yet.', 'Qwen 7B: trained on the lab server, 16–17 Dec 2026.'); swap('Next: Airflow on the lab server, training Qwen.', 'Next: Airflow on the lab server, with our trained Qwen.');
  swap('const draw = { s1, s2, s3, s5, a1, a2, a3, a4, a5, a6, a7, a8, a9 }', 'const draw = { s1, s2, s3, s5, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10 }');
  swap('function a6(x, t, w, h) {', 'function a6v2(x, t, w, h) {'); swap(RUN, `const QW = ${JSON.stringify(QW)};\nconst QR = ${JSON.stringify(QR)};\n${part}${RUN}`);
  if (search) swap('A thirteen-slide animated deck about pitchWise V2:', 'A fourteen-slide animated deck about pitchWise V3, with five training formulas explained as short films for architects and what training Qwen 7B changed:');
  fs.writeFileSync(P(out), h); return h.length;
}
const n = build('pitchwise-creative-v2.html', 'pitchwise-creative-v3.html'); build('pitchwise-creative-v2.fragment.html', 'pitchwise-creative-v3.fragment.html', true);
console.log('built', (n / 1e3).toFixed(0), 'KB; Qwen', QW.loss.length, 'steps of', QW.of);
