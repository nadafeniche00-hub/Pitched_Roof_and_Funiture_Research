// Builds presentation/proposal-docview.html: split screen, the paper draft on the left, the deck canvas on the right.
// Hovering (or clicking, or arrow-keying) a section of the paper shows its slide as the takeaway.
// Slides, styles and icons come from proposal-deck.src.html, so the deck stays the single source.
import fs from 'node:fs';
const src = fs.readFileSync(new URL('./proposal-deck.src.html', import.meta.url), 'utf8');
const css = src.match(/<style>([\s\S]*?)<\/style>/)[1];
const slides = [...src.matchAll(/<section class="slide[^"]*" id="(\w+)">[\s\S]*?<\/section>/g)].map((m) => ({ id: m[1], html: m[0] }));
const script = src.match(/<script>([\s\S]*)<\/script>/)[1];
const iconPart = script.slice(script.indexOf('const ICON'), script.indexOf('const $ = (s, r = document)'));
const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const titleOf = Object.fromEntries(slides.map((s, i) => [s.id, { n: i + 1, t: strip((s.html.match(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/) || [, s.id])[1]) }]));

// key terms carry the deck colours (blue capture side, orange BIM side, red 4D and prediction side)
const KEY = /(\bRQ1\b|point clouds?|Gaussian splat(?:ting|s)?|photogrammetry|foundation models?|camera poses?)|(\bRQ2\b|scan-to-BIM|scan-vs-BIM|write-back|change detection|\bIFC\b|\bRevit\b)|(\bRQ3\b|\b4D\b|dynamic BIM|dynamic behavior|temporal state|digital twins?|predictions?|progress monitoring)/gi;
const hl = (t) => t.replace(KEY, (m, a, b) => `<b class="${a ? 'kb' : b ? 'ko' : 'km'}">${m}</b>`);
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const p = (t, cls = '') => `<p class="${cls}">${hl(esc(t))}</p>`;
const note = (t) => `<p class="goal">Goal: ${esc(t)}</p>`;
// a hoverable section: data-slide is the slide id shown as takeaway
const sec = (id, inner) => ({ id, inner });
const h2 = (t) => `<h2>${esc(t)}</h2>`, h3 = (t) => `<h3>${esc(t)}</h3>`;

const items = [
  sec('p1', `<p class="draft">DRAFT · 5 NOVEMBER 2026</p><h1>From Point Clouds and Images to Dynamic BIM: A Systematic Literature Review of Update Workflows and 4D Applications</h1><p class="by">Nada Feniche · Detmold School of Design, TH OWL<br>MID 3020 Conference and Communication · Alvaro Balderrama</p>`),
  sec('p1', `${h2('Abstract')}${p('Building information models (BIM) lose value when they no longer match the buildings they describe. Laser scans and photographs show the current state, but turning a point cloud or an image set into a repeatable update of a BIM requires a chain of steps: reconstruction, semantic interpretation, registration, change detection, write-back, and use of the updated model over time. This paper reviews that chain in three parts: before the model (capture and reconstruction), during the update (extraction, comparison and write-back), and after it (time-based use for monitoring, simulation and prediction).')}${p('Keywords: scan-to-BIM, dynamic BIM, 4D, Gaussian splatting, change detection, systematic review', 'kw')}`),
  sec('p4', `${h2('1. Introduction')}${h3('1.1 Problem')}${p('A building information model is only useful while it matches the building it describes. A capture is a snapshot. How a point cloud or an image set becomes a repeatable update of a BIM, and how the updated model then supports time-based uses, remains unclear.')}`),
  sec('p4', `${h3('1.2 Terms')}${p('Scan-to-BIM creates a BIM of an existing state from scans or photographs, whereas scan-vs-BIM compares captured data with an existing as-planned model (Reja et al., 2024). 4D has two senses: temporal state, the model at each capture date linked to a schedule (Turkan et al., 2012), and dynamic behavior, such as movable components, dynamic facades and people flows.')}`),
  sec('plit', `${h3('1.3 Background')}${p('Foundation models segment images with little task-specific training (Kirillov et al., 2023), and Gaussian splatting reconstructs scenes from photos (Kerbl et al., 2023). McNally et al. (2026) found that splat accuracy depends strongly on camera poses, input cleaning, the number of images and training iterations. For write-back, IFC validation with a human in the loop (Valinejadshoubi et al., 2026) and Revit API generation (Zhang et al., 2026) are reported. For 4D use, Turkan et al. (2012) track progress against a schedule, and Siddiqui et al. (2024) report that IFC does not fully support people-flow data.')}`),
  sec('p4', `${h3('1.4 Research gap')}${p('The relevant work sits in five research communities that rarely cite each other: construction informatics, computer vision, geomatics, BIM informatics and building simulation. Each covers one part of the path from capture to a living, usable model. I have not found a review that follows the whole path. It is also open whether a model updated from captures keeps the semantics that dynamic uses require, such as movable parts, doors and spaces with sources and destinations.')}`),
  sec('p5', `${h3('1.5 Research questions')}${p('RQ1 (before: captures). How do image-based and point-cloud captures compare as the starting point of a BIM update, in accuracy, effort and automation, and how is this validated?', 'rqp')}${p('RQ2 (during: BIM modeling). Which workflows turn captures into BIM or compare them with an existing BIM, and how do they handle repeated captures: registration, change detection, versioning and write-back?', 'rqp')}${p('RQ3 (after: predictions). How is the time dimension implemented on the updated model, and what must the model contain to support these uses?', 'rqp')}${note('Settle with the lecturer whether RQ3 keeps the word “predictions”: the literature so far covers monitoring, schedule linking and simulation, and only a little forecasting.')}`),
  sec('pmo', `${h2('2. Methodology')}${p('The study is a systematic literature review reported according to PRISMA 2020 (Page et al., 2021), with the keywords, questions and resources shown on the right.')}`),
  sec('p6', `${h3('2.1 Review design: nine stages')}${p('The review is organized along nine stages. Stages 1 to 4 (capture, reconstruction, accuracy, labelling) belong to RQ1, stages 5 to 7 (extraction, comparison, write-back) to RQ2, and stages 8 and 9 (schedule, dynamics) to RQ3.')}`),
  sec('p10', `${p('It follows the six steps taught in the course: define, search, select, extract, analyze, write (Balderrama, 2026). The protocol is written before searching, and every search is logged so that it can be repeated.')}`),
  sec('p11', `${h3('2.2 Sources and search strategy')}${p('Only sources a student can reach are searched: ScienceDirect, arXiv, Google Scholar and the open proceedings of ISARC and CIB W78. The search follows the habits of the Real2Twin documentation: numbered steps, a findings note per step, a label on every source (checked or to verify), open sources only and no scraping. Two search strings are used: String A covers stages 1 to 8 (capture AND BIM AND time or update terms), String B covers stage 9 (dynamic use AND BIM). Papers used so far come from ScienceDirect (Elsevier). Along the way I found two resources that orient the work without being evidence: the Modified Swiss Dwellings floor-plan dataset (van Engelenburg et al., 2024; available on Kaggle), with access graphs of rooms and doors, and the Real2Twin lab documentation, whose labelling protocol and step-by-step notebooks I like for how clearly they record each step.')}`),
  sec('p13', `${h3('2.3 Eligibility and 2.4 Screening')}${p('Included are journal articles, conference papers and preprints from 2015 to 2026, in English, that describe or evaluate at least one stage with a link to BIM or IFC and report some validation. Records are screened by title and abstract, then by full text, with counts in a PRISMA flow diagram, and appraised for real data, ground truth, reproducibility and available code or data.')}${note('Run and log the searches in ScienceDirect, arXiv, Google Scholar and the open proceedings and report the PRISMA counts.')}`),
  sec('pmo', `${h3('2.5 Data extraction and synthesis')}${p('One spreadsheet row per study. Thematic coding yields a taxonomy along the nine stages, a comparison of image-based and point-cloud routes, and a gap map. Target: 30 to 60 included studies.')}`),
  sec('p17', `${h3('2.6 Scope and limitations')}${p('Stage 9 is treated as a mapping with a smaller, purposively sampled set of studies. If feedback shows the scope is too wide, the review narrows to stages 1 to 8. Databases that need a licence beyond what students can reach are left out, which narrows coverage. With a single reviewer, screening bias is possible, so the criteria are tested on a sample first and every decision is documented.')}`),
  sec('plit', `${h2('3. Results (temporary, hypothetical)')}${p('These results are temporary and hypothetical. They state what the review is expected to find, from the seed papers and eight ScienceDirect abstracts, and they will be confirmed, changed or rejected after the full searches and the full-text extraction.')}${p('H1 (RQ1). Image-based and point-cloud routes will be reported with different accuracy measures, and few studies will compare them on the same building and BIM update. First indication: McNally et al. (2026) report splat accuracy against laser scans, Chen et al. (2026) report 96.6% mean intersection over union for bridge point clouds, and no abstract read so far compares both routes.')}${p('H2 (RQ2). Workflows from real captures to updated BIM elements will be rare next to work on segmentation, and repeated captures (registration, versioning, write-back) will rarely be described. First indication: Meng et al. (2026) extract steel-joint components for scan-to-BIM assistance on a parametric dataset, while Gragnaniello et al. (2024) and Allam and Nik-Bakht (2026) check and enrich a BIM that does not come from a capture.')}${p('H3 (RQ3). Prediction will mostly rest on sensor or monitoring data, not on capture-updated BIM, and updated models will rarely keep the semantics that dynamic uses need. First indication: Pan et al. (2026) update a digital twin from monitoring data and report RMSE reductions of 39%, 31% and 65% against a static model, and no abstract reports a prediction on a capture-updated BIM.')}${note('Confirm, change or reject H1 to H3 after the searches in all sources, the full-text extraction and the PRISMA counts.')}`),
  sec('p4', `${h2('4. Discussion')}${note('Discuss the image-based and point-cloud evidence; the missing step from updated geometry to semantics for dynamic use; what “prediction” means in the reviewed studies; limitations and future work.')}`),
  sec('p5', `${h2('5. Conclusions')}${note('Give one answer per research question (before, during, after), the contribution (taxonomy, route comparison, gap map), and the relevance for digital twins and the thesis.')}`),
  sec('p15', `${h2('6. References')}${p('Kerbl et al. (2023), ACM Trans. Graph. 42(4) · Kirillov et al. (2023), ICCV · McNally et al. (2026), ISPRS Annals XI-M-1-2026 · Reja et al. (2024), Autom. Constr. 158 · Turkan et al. (2012), Autom. Constr. 22 · Valinejadshoubi et al. (2026), Autom. Constr. 192 · Page et al. (2021), BMJ 372, n71 · Balderrama (2026), MID 3020 lecture slides. Full list in the paper; some entries still need DOIs.', 'refs')}`),
  sec('p17', `${h2('Next steps')}${p('19 Nov first draft · 3 Dec peer reviews · 14 Jan final paper · 4 Feb final talk. Feedback wanted today: is dynamic behavior in scope, is "predictions" the right frame for RQ3, are the databases and strings enough?')}`),
];
// one hover block per slide: neighbouring sections that would show the same slide are merged, and the slides are
// assigned so that no slide shows twice (11 blocks, 11 slides, in the order of the paper)
const SLIDE_OF = ['p1', 'p1', 'p4', 'p4', 'p4', 'p4', 'p5', 'pmo', 'p6', 'p10', 'p11', 'p13', 'p13', 'p13', 'plit', 'p15', 'p15', 'p17', 'p17'];
if (SLIDE_OF.length !== items.length) throw new Error('mapping length ' + SLIDE_OF.length + ' vs ' + items.length);
const blocks = [];
items.forEach((it, i) => { const id = SLIDE_OF[i]; if (blocks.length && blocks[blocks.length - 1].id === id) blocks[blocks.length - 1].inner += it.inner; else blocks.push({ id, inner: it.inner }); });
if (new Set(blocks.map((b) => b.id)).size !== blocks.length) throw new Error('a slide is used twice');
const doc = blocks.map((b) => `<section class="ds" data-slide="${b.id}" tabindex="0">${b.inner}</section>`).join('\n');


const style = `
${css}
html, body { height: 100%; overflow: hidden; background: #e7e9ee; }
#top { position: fixed; left: 0; right: 0; top: 0; height: 52px; background: #14161c; color: #fff; display: flex; align-items: center; gap: 24px; padding: 0 22px; z-index: 20; font-size: 15px; font-weight: 800; letter-spacing: .08em; }
#top .hint { color: #aab1bb; font-weight: 700; letter-spacing: .02em; flex: 1; }
#tmr { font-size: 22px; font-variant-numeric: tabular-nums; cursor: pointer; } #tmr.warn { color: #f0a468; } #tmr.late, #tmr.over { color: #e0706a; }
#tl { position: fixed; left: 0; right: 0; top: 52px; height: 66px; background: #fff; border-bottom: 1px solid #d0d3da; z-index: 19; display: flex; align-items: flex-start; padding: 10px 24px 4px; }
#tl::before { content: ''; position: absolute; left: 4.5%; right: 4.5%; top: 21px; height: 3px; background: #d0d3da; }
.tpt { position: relative; flex: 1 1 0; min-width: 0; text-align: center; cursor: pointer; z-index: 1; }
.tpt s { display: block; width: 16px; height: 16px; border-radius: 50%; background: #fff; border: 3px solid var(--c); margin: 0 auto; transition: transform .2s, background .2s; text-decoration: none; }
.tpt.on s { background: var(--c); transform: scale(1.4); }
.tpt b { display: block; font: 800 11px 'JetBrains Mono', monospace; color: #5d626b; margin-top: 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .tpt.on b { color: #14161c; }
#wrap { position: fixed; top: 118px; bottom: 0; left: 0; right: 0; display: grid; grid-template-columns: 47% 53%; }
#left { overflow-y: auto; padding: 28px 32px 120px; scroll-behavior: smooth; }
#paper { max-width: 760px; margin: 0 auto; background: #fff; padding: 56px 62px 80px; box-shadow: 0 2px 14px rgba(0,0,0,.14); font-family: 'Times New Roman', Times, serif; font-size: 18px; line-height: 1.62; color: #14161c; }
#paper h1 { font: 700 27px/1.25 'Times New Roman', serif; text-transform: none; letter-spacing: 0; text-align: center; margin: 8px 0 14px; }
#paper h2 { font: 700 21px/1.3 'Times New Roman', serif; text-transform: none; letter-spacing: 0; text-align: center; margin: 4px 0 8px; max-width: none; }
#paper h3 { font: 700 18px/1.3 'Times New Roman', serif; text-transform: none; letter-spacing: 0; margin: 2px 0 4px; }
#paper p { margin: 0 0 6px; text-indent: 1.4em; } #paper p.by, #paper p.draft, #paper p.kw, #paper p.rqp, #paper p.refs { text-indent: 0; }
#paper p.by { text-align: center; color: #5d626b; } #paper p.draft { text-align: center; color: #14161c; font: 800 13px 'JetBrains Mono', monospace; letter-spacing: .12em; }
#paper p.kw { font-style: italic; } #paper p.rqp { padding-left: 1.2em; } #paper p.refs { font-size: 15px; }
#paper b.kb { color: #3f6fb5; } #paper b.ko { color: #c9702a; } #paper b.km { color: #c4504b; }
.ds { padding: 10px 14px; margin: 0 -14px 6px; border-left: 5px solid transparent; border-radius: 3px; cursor: pointer; transition: background .15s, border-color .15s; outline: none; }
.ds:hover, .ds.act { background: #eef2f9; border-left-color: #3f6fb5; }
.ds.pin { background: #fff3e8; border-left-color: #c9702a; }
#right { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 14px 18px; background: #14161c; gap: 10px; }
#cap { color: #fff; font-size: 14px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; align-self: stretch; display: flex; justify-content: space-between; gap: 12px; }
#cap span { color: #aab1bb; font-weight: 700; letter-spacing: .02em; text-transform: none; }
#view { position: relative; background: #fff; overflow: hidden; box-shadow: 0 6px 30px rgba(0,0,0,.5); }
#stage { position: absolute !important; left: 0 !important; top: 0 !important; transform-origin: 0 0; }
html.laser, html.laser * { cursor: none !important; }
#laser { position: fixed; left: 0; top: 0; width: 38px; height: 38px; margin: -19px 0 0 -19px; border-radius: 50%; pointer-events: none; z-index: 99999; opacity: 0; transform: translate(var(--x, 0px), var(--y, 0px)) scale(var(--s, 1)); transition: opacity .2s, transform .06s linear; background: radial-gradient(circle, #fff 0 12%, #ff2a1a 24%, rgba(255,42,26,.6) 52%, rgba(255,42,26,0) 72%); box-shadow: 0 0 22px 8px rgba(255,42,26,.45); }
#laser.show { opacity: 1; } html:not(.laser) #laser { display: none; }
#dots { display: block; }
@media (max-width: 900px) {
  #top { height: 44px; padding: 0 12px; font-size: 13px; } #top .hint { display: none; } #tmr { font-size: 18px; margin-left: auto; }
  #wrap { top: 100px; grid-template-columns: 1fr; grid-template-rows: 38% 62%; }
  #tl { top: 44px; height: 56px; padding: 8px 6px 2px; } .tpt b { font-size: 8px; } .tpt s { width: 12px; height: 12px; } #tl::before { top: 16px; }
  #right { order: -1; padding: 6px 8px; gap: 4px; } #cap { font-size: 11px; }
  #left { padding: 10px 8px 90px; } #paper { padding: 22px 20px 40px; font-size: 16px; line-height: 1.55; }
  #paper h1 { font-size: 21px; } #paper h2 { font-size: 18px; } #paper h3 { font-size: 16px; }
  .ds { margin: 0 -8px 6px; padding: 8px 10px; }
}
`;

const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Capture to Dynamic BIM - paper and deck</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700;800&display=swap">
<style>${style}</style>
<div id="top"><span>PAPER + DECK</span><span class="hint">Hover a section of the paper: its slide appears as the takeaway · click to pin · ↑ ↓ move between sections · F full screen · L laser · T timer · R reset</span><span id="tmr" title="T pause or resume, R reset">10:00</span></div>
<div id="tl"></div>
<div id="wrap">
  <div id="left"><article id="paper">
${doc}
  </article></div>
  <div id="right">
    <div id="cap"><b id="capt">Takeaway</b><span id="capn"></span></div>
    <div id="view"><div id="stage"><div id="count"></div><div id="foot">Feniche · MID 3020 · first presentation · 5 Nov 2026</div>
${slides.map((s) => s.html).join('\n')}
<div id="dots"></div></div></div>
  </div>
</div>
<script>
${iconPart}
const $ = (s, r = document) => r.querySelector(s);
const TITLES = ${JSON.stringify(titleOf)}, N = ${slides.length};
const stage = $('#stage'), view = $('#view'), pane = $('#right');
function fit() { const mob = innerWidth <= 900, w = pane.clientWidth - (mob ? 16 : 36), h = pane.clientHeight - (mob ? 34 : 70), k = Math.min(w / 1920, h / 1200); stage.style.transform = 'scale(' + k + ')'; view.style.width = 1920 * k + 'px'; view.style.height = 1200 * k + 'px'; }
addEventListener('resize', fit); fit();
const slides = [...stage.querySelectorAll('.slide')]; let cur = null, pinned = null;
function show(id) {
  if (id === cur) return; cur = id;
  slides.forEach((s) => s.classList.remove('on')); void stage.offsetWidth; // restart the slide's animations
  const s = document.getElementById(id); s.classList.add('on'); const t = TITLES[id];
  $('#capt').textContent = 'Takeaway · slide ' + t.n + ' of ' + N; $('#capn').textContent = t.t; $('#count').textContent = t.n + ' / ' + N;
  if (window.onShow) onShow(id);
}
const secs = [...document.querySelectorAll('.ds')]; let at = -1;
function mark(el) { secs.forEach((x) => x.classList.remove('act')); el.classList.add('act'); at = secs.indexOf(el); }
secs.forEach((el) => {
  el.addEventListener('mouseenter', () => { mark(el); if (!pinned) show(el.dataset.slide); });
  el.addEventListener('focus', () => { mark(el); if (!pinned) show(el.dataset.slide); });
  el.addEventListener('click', () => { if (matchMedia('(hover: none)').matches) { mark(el); show(el.dataset.slide); return; } const was = el.classList.contains('pin'); secs.forEach((x) => x.classList.remove('pin')); if (was) { pinned = null; } else { el.classList.add('pin'); pinned = el.dataset.slide; show(pinned); } });
});
function go(d) { const n = Math.max(0, Math.min(secs.length - 1, (at < 0 ? -1 : at) + d)); secs[n].focus({ preventScroll: true }); secs[n].scrollIntoView({ block: 'center' }); }
const TOTAL = 600; let left = TOTAL, run = false, last = 0; const tmr = $('#tmr');
function tshow() { const a = Math.abs(left), m = Math.floor(a / 60), s = Math.floor(a % 60); tmr.textContent = (left < 0 ? '+' : '') + m + ':' + String(s).padStart(2, '0'); tmr.className = left < 0 ? 'over' : left <= 30 ? 'late' : left <= 120 ? 'warn' : '';
  if (window.onTick) onTick(); }
setInterval(() => { if (run) { const n = Date.now(); left -= (n - last) / 1000; last = n; tshow(); } }, 250);
const tog = (on) => { run = on === undefined ? !run : on; last = Date.now(); tmr.style.opacity = run ? 1 : .7; };
tmr.addEventListener('click', () => tog());
document.addEventListener('mouseover', () => { if (!run && left === TOTAL) tog(true); }, { once: true });
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); go(1); } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  else if (e.key === 'f' || e.key === 'F') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); }
  else if (e.key === 't' || e.key === 'T') tog(); else if (e.key === 'r' || e.key === 'R') { left = TOTAL; tshow(); tog(false); }
  else if (e.key === 'Escape') { pinned = null; secs.forEach((x) => x.classList.remove('pin')); }
});
{ const root = document.documentElement, dot = document.createElement('div'); dot.id = 'laser'; document.body.appendChild(dot);
  if (matchMedia('(pointer: fine)').matches) root.classList.add('laser');
  document.addEventListener('mousemove', (e) => { dot.style.setProperty('--x', e.clientX + 'px'); dot.style.setProperty('--y', e.clientY + 'px'); dot.classList.add('show'); });
  root.addEventListener('mouseleave', () => dot.classList.remove('show'));
  document.addEventListener('mousedown', () => dot.style.setProperty('--s', '1.7')); document.addEventListener('mouseup', () => dot.style.setProperty('--s', '1'));
  document.addEventListener('keydown', (e) => { if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) root.classList.toggle('laser'); }); }
/* talk outline: one point per section; click a point to jump to the section */
{
  const LAB = { p1: 'Title', p4: 'Gap', p5: 'Questions', pmo: 'Method', p6: 'Framework', p10: 'Steps', p11: 'Search', p13: 'Screening', plit: 'Literature', p15: 'Structure', p17: 'Plan' };
  const TLC = { p1: '#14161c', p4: '#3f6fb5', p5: '#3f6fb5', pmo: '#dd8a4b', p6: '#dd8a4b', p10: '#dd8a4b', p11: '#dd8a4b', p13: '#dd8a4b', plit: '#c4504b', p15: '#c4504b', p17: '#c4504b' };
  const tl = $('#tl');
  secs.forEach((el, i) => {
    const id = el.dataset.slide, d = document.createElement('div'); d.className = 'tpt'; d.dataset.id = id; d.style.setProperty('--c', TLC[id]);
    d.innerHTML = '<s></s><b>' + LAB[id] + '</b>'; d.title = LAB[id];
    d.addEventListener('click', () => { secs[i].focus({ preventScroll: true }); secs[i].scrollIntoView({ block: 'start' }); });
    tl.appendChild(d);
  });
  window.onShow = (id) => tl.querySelectorAll('.tpt').forEach((x) => x.classList.toggle('on', x.dataset.id === id));
}
tshow(); tog(false); show('p1');
</script>`;
fs.writeFileSync(new URL('./proposal-docview.html', import.meta.url), html);
const frag = html.replace('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">', '').replace('</title>', '</title><meta name="claude:viewport-fit-sides" content="cover">');
fs.writeFileSync(new URL('./proposal-docview.fragment.html', import.meta.url), frag);
console.log('built', (html.length / 1e3).toFixed(0) + ' KB', slides.length + ' slides', secs_count());
function secs_count() { return (doc.match(/class="ds"/g) || []).length + ' sections'; }
