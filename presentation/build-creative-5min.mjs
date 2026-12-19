// The 5-minute version of pitchWise V3: eight of its fourteen slides in a new order, the timer at 5:00, and small marks on the time bar that show when each slide should be over. V3 stays as it is.
//   node presentation/build-creative-5min.mjs        writes pitchwise-5min.html and .fragment.html (pitchwise-app-v2.mp4 stays next to it)
import fs from 'node:fs';
const P = (p) => new URL(p, import.meta.url);
// [slide of V3, small line above the title, seconds]. The timer starts when the title slide is left, so the title has no time of its own.
const PLAN = [['s1', null, 0], ['a1', 'The problem', 35], ['s2', 'The idea', 35], ['a3', 'What it learns from', 35], ['a6', 'How it learns', 60], ['a10', 'What it learned', 35], ['s5', 'It corrects itself', 40], ['a8', 'The app, recorded', 60]];
const TOTAL = 300, all = PLAN.reduce((a, q) => a + q[2], 0); if (all > TOTAL) throw new Error(`the plan needs ${all} s`);
let sum = 0; const marks = PLAN.slice(1, -1).map(([, , s]) => `<i class="pace" style="left:${((100 * (sum += s)) / TOTAL).toFixed(2)}%"></i>`).join('');
function build(file, out) {
  let h = fs.readFileSync(P(file), 'utf8'); const swap = (a, b) => { if (h.split(a).length !== 2) throw new Error(`${file} changed: ${a}`); h = h.replace(a, () => b); };
  const found = [...h.matchAll(/<section class="slide" id="(\w+)">[\s\S]*?<\/section>/g)], first = found[0].index, last = found.at(-1), part = Object.fromEntries(found.map((m) => [m[1], m[0]]));
  const slides = PLAN.map(([id, tag]) => { if (!part[id]) throw new Error('no slide ' + id); return tag ? part[id].replace(/(<div class="tag pop"[^>]*>)[^<]*/, (_, a) => a + tag) : part[id]; });
  h = h.slice(0, first) + slides.join('\n\n') + h.slice(last.index + last[0].length);
  swap('<title>pitchWise V3 - the formulas, drawn</title>', '<title>pitchWise in 5 minutes</title>'); swap('Feniche · pitchWise V3 · 18 Dec 2026', 'Feniche · pitchWise · 18 Dec 2026');
  swap('TOTAL = 600', `TOTAL = ${TOTAL}`); swap('<small>10 MIN</small><span id="tt">10:00</span>', '<small>5 MIN</small><span id="tt">5:00</span>'); swap("left <= 120 ? 'warn'", "left <= 60 ? 'warn'"); swap("left <= 120 ? '#dd8a4b'", "left <= 60 ? '#dd8a4b'");
  swap('<div id="tbar">', `${marks}<div id="tbar">`); swap('</style>', '.pace { position: absolute; left: 0; bottom: 78px; width: 4px; height: 14px; margin-left: -2px; background: var(--mute); z-index: 6; }\n</style>');
  h = h.replace(/(<meta name="claude:search" content=")[^"]*/, '$1An eight-slide, five-minute animated deck about pitchWise: attic plans that made no sense, storage and mezzanines under the roof, the databases, five training formulas as short films for architects, what training Qwen 7B changed, the plan that repairs itself, and a recorded run of the app.');
  fs.writeFileSync(P(out), h); return h.length;
}
const n = build('pitchwise-creative-v3.html', 'pitchwise-5min.html'); build('pitchwise-creative-v3.fragment.html', 'pitchwise-5min.fragment.html');
console.log('built', (n / 1e3).toFixed(0), 'KB;', PLAN.length, 'slides,', all, 's planned of', TOTAL);
