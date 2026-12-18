// pitchWise training report: one A4 HTML document with its figures drawn here as SVG, printed to PDF with headless Edge (or Chrome).
//   node docs/report/build_report.mjs            writes docs/report/pitchwise-training-report.html and pitchWise-training-report-18Dec2026.pdf
//   node docs/report/build_report.mjs --html     only the HTML
// Every number comes from a result file named in the text: presentation/data/qwen_result.json (made by make_qwen_result.py from the GX10 zip), docs/report/data/bubble/ (the bubble-diagram test of
// 18 Dec 2026), docs/report/data/outlines.json (server/eval/curve_bench.mjs), server/eval/outline_results_*.json, and the measured tables in docs/CREATIVE_TRAINING.md.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../..');
const J = (p) => JSON.parse(fs.readFileSync(path.resolve(ROOT, p), 'utf8'));
const { clipPolygonToRect } = await import(pathToFileURL(path.join(ROOT, 'shared/boundary.js')).href);

const QR = J('presentation/data/qwen_result.json'), QW = J('presentation/data/qwen_stage1.json');
const B = (f) => J(`docs/report/data/bubble/${f}`);
const DINO = B('dino_twice.json'), SCENE = B('scene.json'), MEAS = B('measure.json'), ENG = B('engine_result.json'), PROG = B('program_answer.json');
const O16 = { before: J('server/eval/outline_results_before_c08ef40.json'), after: J('server/eval/outline_results_after_4e01b2b.json') };
const OLB = J('docs/report/data/outlines_before.json').cases, OLA = J('docs/report/data/outlines_after.json').cases;
const IMG = 'data:image/webp;base64,' + fs.readFileSync(path.join(HERE, 'data/bubble/bubble.webp')).toString('base64');

const C = { o: '#dd8a4b', b: '#3f6fb5', m: '#c4504b', ink: '#14161c', mute: '#6b7280', line: '#d9dce2', room: '#f1ede5', hall: '#e6e6e1', bath: '#e1ecf3', lo: '#f6e3d2', lb: '#dbe5f3', lm: '#f3dad8' };
const MONO = "'JetBrains Mono',monospace";
const pc = (v, d = 0) => `${(v * 100).toFixed(d)} %`, en = (n) => Math.round(n).toLocaleString('en-US'), f3 = (v) => +(+v).toFixed(3);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const T = (x, y, s, { size = 11, fill = C.ink, anchor = 'start', weight = 400, font = MONO, extra = '' } = {}) => `<text x="${f3(x)}" y="${f3(y)}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" ${extra}>${s}</text>`;
const R = (x, y, w, h, a = '') => `<rect x="${f3(x)}" y="${f3(y)}" width="${f3(w)}" height="${f3(h)}" ${a}/>`;
const L = (x1, y1, x2, y2, a = '') => `<line x1="${f3(x1)}" y1="${f3(y1)}" x2="${f3(x2)}" y2="${f3(y2)}" ${a}/>`;
const svg = (w, h, body, extra = '') => `<svg viewBox="0 0 ${w} ${h}" width="100%" xmlns="http://www.w3.org/2000/svg" ${extra}>${body}</svg>`;

// ---------------------------------------------------------------- figures: training
function timeline() {
  const DAYS = [
    ['9 Dec', [['data', 'plan readers compared']]],
    ['15 Dec', [['lap', 'designer model'], ['data', 'team Qwen 27B tested']]],
    ['16 Dec', [['lap', 'DINO'], ['data', 'self-repair loop'], ['data', 'irregular outlines'], ['gx', 'Qwen stage 1']]],
    ['17 Dec', [['gx', 'Qwen stage 2'], ['gx', 'final test, 200 roofs']]],
    ['18 Dec', [['test', 'bubble diagram'], ['test', 'polygons and curves']]],
  ];
  const col = { data: C.ink, lap: C.o, gx: C.b, test: C.m }, W = 720, cw = W / DAYS.length;
  let s = L(6, 30, W - 6, 30, `stroke="${C.ink}" stroke-width="2"`) + L(cw * 0.5 + 20, 24, cw * 0.5 + 34, 36, `stroke="#fff" stroke-width="6"`) + T(cw * 0.5 + 27, 34, '…', { anchor: 'middle', size: 12 });
  DAYS.forEach(([d, ev], i) => {
    const x = i * cw + 10;
    s += `<circle cx="${x + 4}" cy="30" r="5" fill="${C.ink}"/>` + T(x, 16, d, { weight: 800, size: 12 });
    ev.forEach(([k, t], j) => { s += R(x, 46 + j * 19, 9, 9, `fill="${col[k]}"`) + T(x + 14, 55 + j * 19, t, { size: 10 }); });
  });
  const key = [['data', 'data, engine, app'], ['lap', 'trained on the laptop'], ['gx', 'trained on the GX10'], ['test', 'test case']];
  key.forEach(([k, t], i) => { s += R(10 + i * 178, 136, 9, 9, `fill="${col[k]}"`) + T(24 + i * 178, 145, t, { size: 10, fill: C.mute }); });
  return svg(W, 152, s);
}

function system() {
  const W = 720, H = 250, box = (x, y, w, h, title, lines, c, fill = '#fff') => R(x + 4, y + 4, w, h, `fill="${c}"`) + R(x, y, w, h, `fill="${fill}" stroke="${C.ink}" stroke-width="2"`) + T(x + 10, y + 19, title, { weight: 800, size: 11.5 }) + lines.map((t, i) => T(x + 10, y + 36 + i * 15, t, { size: 9.5, fill: C.mute })).join('');
  const arrow = (x1, y1, x2, y2, label, c = C.ink, ly = -6) => L(x1, y1, x2 - 7 * Math.sign(x2 - x1 || 1), y2, `stroke="${c}" stroke-width="2"`) + `<path d="M${x2} ${y2} l${-8 * Math.sign(x2 - x1 || 1)} -5 v10 Z" fill="${c}"/>` + (label ? T((x1 + x2) / 2, Math.min(y1, y2) + ly, label, { size: 9, anchor: 'middle', fill: c }) : '');
  let s = box(0, 10, 150, 150, 'Data', ['Roofs of Germany, OSM', 'LoD2 Detmold: roof stats', 'Swiss Dwellings: rooms', 'Neufert: 39 dimensions', 'two papers: method', 'household wishes'], C.line);
  s += box(250, 10, 200, 150, 'Engine  shared/', ['solves: plan, storage', 'checks: 14 Neufert checks', 'reward: 0 if impossible,', 'else mean of 5 parts', 'draws: the plan pictures', 'one code: app, data, judge'], C.o, '#fff');
  s += box(540, 0, 180, 48, 'Designer  5.1 M', ['roof + wish > storage'], C.o) + box(540, 60, 180, 48, 'DINO  eyes', ['reads the drawn plan'], C.b) + box(540, 120, 180, 48, 'Qwen 7B  words', ['wish in words > storage'], C.b);
  s += arrow(152, 85, 248, 85, 'roofs, rooms,') + T(200, 102, 'sizes', { size: 9, anchor: 'middle' });
  s += arrow(452, 50, 538, 24, 'solutions', C.o, -4) + arrow(452, 85, 538, 84, 'drawings', C.o, -4) + arrow(452, 120, 538, 144, 'examples', C.o, 22);
  s += `<path d="M630 170 V205 H350 V164" fill="none" stroke="${C.b}" stroke-width="2" stroke-dasharray="6 4"/><path d="M350 162 l-5 9 h10 Z" fill="${C.b}"/>` + T(490, 222, 'proposals and readings go back to the engine: it measures, it never trusts', { size: 9.5, anchor: 'middle', fill: C.b });
  s += T(350, 242, 'self-repair: Qwen suggests moves, the engine applies and keeps only better plans, DINO checks the drawing', { size: 9.5, anchor: 'middle', fill: C.mute });
  return svg(W, H, s);
}

function hbars(rows, { W = 720, label = 250, max = 1, fmt = (v) => pc(v, 1), rh = 24 } = {}) {
  const bw = W - label - 70; let s = '';
  rows.forEach(([t, v, c, bold], i) => { const y = i * rh; s += T(label - 10, y + 15, t, { anchor: 'end', size: 10.5, weight: bold ? 800 : 400 }) + R(label, y + 4, Math.max(2, (v / max) * bw), rh - 9, `fill="${c}"`) + T(label + (v / max) * bw + 6, y + 15, fmt(v), { size: 10.5, weight: 700, fill: c === C.line ? C.mute : C.ink }); });
  return svg(W, rows.length * rh + 4, s);
}

function lossChart() {
  const W = 720, H = 230, x0 = 52, y0 = 12, w = W - x0 - 16, h = H - y0 - 40, ymax = 1.2, n = QW.loss.length;
  const X = (i) => x0 + (i / (QW.of - 1)) * w, Y = (v) => y0 + h - (Math.min(v, ymax) / ymax) * h;
  let s = '';
  for (const v of [0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2]) s += L(x0, Y(v), x0 + w, Y(v), `stroke="${C.line}"`) + T(x0 - 8, Y(v) + 4, v.toFixed(1), { anchor: 'end', size: 9.5, fill: C.mute });
  for (const i of [0, 200, 400, 600, 798]) s += T(X(i), y0 + h + 16, String(i), { anchor: 'middle', size: 9.5, fill: C.mute });
  s += `<polyline fill="none" stroke="${C.m}" stroke-width="1.3" points="${QW.loss.map((v, i) => `${f3(X(i))},${f3(Y(v))}`).join(' ')}"/>`;
  s += QW.val.map(([st, v]) => `<circle cx="${f3(X(st))}" cy="${f3(Y(v))}" r="3.5" fill="${C.b}"/>`).join('');
  s += T(x0 + w, y0 + h + 32, 'training step', { anchor: 'end', size: 9.5, fill: C.mute }) + T(x0 + 8, y0 + 12, `loss: ${QW.loss[0].toFixed(2)} at the start, ${QW.loss[n - 1].toFixed(2)} at step ${n}`, { size: 10, fill: C.m, weight: 700 }) + T(x0 + 8, y0 + 27, `blue: loss on the ${QR.stage1.valExamples} held-back examples, last ${QR.stage1.valLast.toFixed(3)}`, { size: 10, fill: C.b, weight: 700 });
  return svg(W, H, s);
}

function checksChart() {
  const W = 720, H = 220, x0 = 52, y0 = 14, w = W - x0 - 130, h = H - y0 - 40, lo = 0.6, hi = 1.0, ck = QR.stage2.checks;
  const X = (st) => x0 + (st / QR.stage2.steps) * w, Y = (v) => y0 + h - ((v - lo) / (hi - lo)) * h;
  let s = '';
  for (const v of [0.6, 0.7, 0.8, 0.9, 1.0]) s += L(x0, Y(v), x0 + w, Y(v), `stroke="${C.line}"`) + T(x0 - 8, Y(v) + 4, v.toFixed(1), { anchor: 'end', size: 9.5, fill: C.mute });
  for (const st of [0, 50, 100, 150, 200]) s += T(X(st), y0 + h + 16, String(st), { anchor: 'middle', size: 9.5, fill: C.mute });
  const line = (k, c, dash = '') => `<polyline fill="none" stroke="${c}" stroke-width="2" ${dash} points="${ck.map((r) => `${f3(X(r[0]))},${f3(Y(r[k]))}`).join(' ')}"/>` + ck.map((r) => `<circle cx="${f3(X(r[0]))}" cy="${f3(Y(r[k]))}" r="3" fill="${c}"/>`).join('');
  s += line(2, C.b, 'stroke-dasharray="5 3"') + line(3, C.mute, 'stroke-dasharray="2 3"') + line(1, C.o);
  const kept = ck.find((r) => r[0] === QR.stage2.kept);
  s += `<circle cx="${X(kept[0])}" cy="${Y(kept[1])}" r="8" fill="none" stroke="${C.ink}" stroke-width="2"/>` + `<circle cx="${x0 + w + 28}" cy="${y0 + 80}" r="7" fill="none" stroke="${C.ink}" stroke-width="2"/>` + T(x0 + w + 44, y0 + 84, `kept: step ${kept[0]}`, { size: 10, weight: 800 });
  const key = [[C.o, 'score (reward)'], [C.b, 'can be built'], [C.mute, 'every rule']];
  key.forEach(([c, t], i) => { s += L(x0 + w + 18, y0 + 20 + i * 20, x0 + w + 38, y0 + 20 + i * 20, `stroke="${c}" stroke-width="3"`) + T(x0 + w + 44, y0 + 24 + i * 20, t, { size: 10 }); });
  s += T(x0 + w, y0 + h + 32, 'stage 2 step (axis starts at 0.6)', { anchor: 'end', size: 9.5, fill: C.mute });
  return svg(W, H, s);
}

function same60() {
  const S = QR.same60, rows = [['team Qwen 27B, not trained', 'team', C.m], ['our Qwen 7B as downloaded', 'before', C.mute], ['after stage 1, imitation', 'stage1', '#8aa6d3'], ['after stage 2, red pen', 'stage2', C.b], ['designer model, 5.1 M', 'small', C.o]];
  const cols = [['can be built', 'buildable'], ['keeps every rule', 'allRules'], ['usable mezzanine', 'usable']], W = 720, lab = 200, cw = (W - lab) / 3, bw = cw - 62, rh = 26;
  let s = cols.map(([t], j) => T(lab + j * cw, 12, t, { size: 10, fill: C.mute, weight: 700 })).join('');
  rows.forEach(([t, k, c], i) => { const y = 22 + i * rh; s += T(lab - 10, y + 15, t, { anchor: 'end', size: 10 }); cols.forEach(([, m], j) => { const v = S[k][m]; s += R(lab + j * cw, y + 4, Math.max(2, v * bw), rh - 9, `fill="${c}"`) + T(lab + j * cw + v * bw + 5, y + 15, pc(v), { size: 10, weight: 700 }); }); });
  return svg(W, 22 + rows.length * rh + 4, s);
}

function pairedDots() {
  const p = QR.paired, order = [...p.diff].sort((a, b) => b - a), W = 720, sp = 15, gx = 10, gy = 10;
  let s = order.map((d, j) => `<circle cx="${gx + (j % 40) * sp + 6}" cy="${gy + Math.floor(j / 40) * sp + 6}" r="5.5" fill="${d > 1e-9 ? C.b : d < -1e-9 ? C.m : '#c3c8d0'}"/>`).join('');
  const x = gx + 40 * sp + 20;
  s += T(x, 22, `${p.better} better`, { size: 11, weight: 800, fill: C.b }) + T(x, 40, `${p.same} the same`, { size: 11, weight: 800, fill: C.mute }) + T(x, 58, `${p.worse} worse`, { size: 11, weight: 800, fill: C.m });
  return svg(W, gy + 5 * sp + 6, s);
}

// ---------------------------------------------------------------- figures: plans (metres)
let uid = 0;
const typeName = { bedroom: 'bedroom', child: 'child', living: 'living', kitchen: 'kitchen', bath: 'bath', wc: 'wc', study: 'study', storage: 'storage', hall: 'hall' };
const fillOf = (t) => (t === 'hall' ? C.hall : t === 'bath' || t === 'wc' ? C.bath : C.room);
function door(o) {
  const [x, y] = o.mid, b = o.swing, h = o.width / 2, Rr = o.width, end = o.hinge;
  const into = o.vertical ? (b[0] + b[2]) / 2 > x : (b[1] + b[3]) / 2 > y;
  const [hx, hy] = o.vertical ? [x, end ? b[3] : b[1]] : [end ? b[2] : b[0], y];
  const leaf = o.vertical ? [hx + (into ? Rr : -Rr), hy] : [hx, hy + (into ? Rr : -Rr)], shut = o.vertical ? [hx, end ? hy - Rr : hy + Rr] : [end ? hx - Rr : hx + Rr, hy];
  const sweep = (leaf[0] - hx) * (shut[1] - hy) - (leaf[1] - hy) * (shut[0] - hx) > 0 ? 1 : 0;
  const gap = o.vertical ? R(x - 0.08, y - h, 0.16, 2 * h, 'fill="#fff"') : R(x - h, y - 0.08, 2 * h, 0.16, 'fill="#fff"');
  return { hinge: [hx, hy], leaf, shut, sweep, svg: `${gap}<path d="M${f3(leaf[0])} ${f3(leaf[1])} A${Rr} ${Rr} 0 0 ${sweep} ${f3(shut[0])} ${f3(shut[1])}" fill="none" stroke="${C.ink}" stroke-width=".035"/>${L(hx, hy, leaf[0], leaf[1], `stroke="${C.ink}" stroke-width=".06"`)}` };
}
const treads = (x0, y0, x1, y1, n, c, w) => Array.from({ length: n - 1 }, (_, k) => { const y = y0 + ((y1 - y0) * (k + 1)) / n; return L(x0, y, x1, y, `stroke="${c}" stroke-width="${w}"`); }).join('');
const centroid = (p) => { let a = 0, cx = 0, cy = 0; p.forEach(([x0, y0], i) => { const [x1, y1] = p[(i + 1) % p.length], k = x0 * y1 - x1 * y0; a += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k; }); return Math.abs(a) < 1e-9 ? null : [cx / (3 * a), cy / (3 * a), Math.abs(a / 2)]; };

/** A furnished plan scene (shared/planScene.js) as SVG in metres; outline walls drawn as a band inside the outline, rooms cut by it. */
function planSVG(sc, { labels = 'type', extra = '', areas = null, size = 0.34, pad = 0.35, under = '', avoid = null } = {}) {
  const W = sc.w, D = sc.d, id = `cl${uid++}`, poly = sc.outline || [[0, 0], [W, 0], [W, D], [0, D]], pts = poly.map((p) => p.map(f3).join(',')).join(' '), OUT = 0.365;
  let s = `<defs><clipPath id="${id}"><polygon points="${pts}"/></clipPath></defs><g clip-path="url(#${id})">`;
  s += sc.rooms.map((r) => R(r.rect[0], r.rect[1], r.rect[2] - r.rect[0], r.rect[3] - r.rect[1], `fill="${fillOf(r.type)}"`)).join('') + under;
  s += (sc.storage || []).map((u) => R(u[0], u[1], u[2] - u[0], u[3] - u[1], `fill="url(#hatch)" stroke="${C.ink}" stroke-width=".025"`)).join('');
  if (sc.stair) { const [a0, b0, a1, b1] = sc.stair; s += R(a0, b0, a1 - a0, b1 - b0, `fill="#fff" stroke="${C.ink}" stroke-width=".04"`) + treads(a0, b0, a1, b1, 9, C.ink, 0.03); }
  s += (sc.items || []).map((it) => { const [x0, y0, x1, y1] = it.rect; return R(x0, y0, x1 - x0, y1 - y0, `fill="#e3d6bd" stroke="${C.ink}" stroke-width=".025"`) + L(x0, y0, x1, y1, `stroke="${C.ink}" stroke-width=".015"`); }).join('');
  s += extra;
  s += sc.rooms.map((r) => R(r.rect[0], r.rect[1], r.rect[2] - r.rect[0], r.rect[3] - r.rect[1], `fill="none" stroke="${C.ink}" stroke-width=".115"`)).join('');
  s += `<polygon points="${pts}" fill="none" stroke="${C.ink}" stroke-width="${2 * OUT}" stroke-linejoin="miter"/></g>`;
  s += (sc.doors || []).map((o) => door(o).svg).join('');
  s += (sc.windows || []).map((w) => {
    if (w.quad) { const c = w.quad, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m1 = mid(c[0], c[3]), m2 = mid(c[1], c[2]); return `<polygon points="${c.map((p) => p.map(f3).join(',')).join(' ')}" fill="#fff" stroke="${C.ink}" stroke-width=".03"/>` + L(m1[0], m1[1], m2[0], m2[1], 'stroke="#6ea9dc" stroke-width=".06"'); }
    const a = w.pos - w.width / 2, b = w.pos + w.width / 2, r = { N: [a, 0, b, OUT], S: [a, D - OUT, b, D], W: [0, a, OUT, b], E: [W - OUT, a, W, b] }[w.wall];
    if (!r) return '';
    const ns = 'NS'.includes(w.wall);
    return R(r[0], r[1], r[2] - r[0], r[3] - r[1], `fill="#fff" stroke="${C.ink}" stroke-width=".03"`) + (ns ? L(r[0], (r[1] + r[3]) / 2, r[2], (r[1] + r[3]) / 2, 'stroke="#6ea9dc" stroke-width=".06"') : L((r[0] + r[2]) / 2, r[1], (r[0] + r[2]) / 2, r[3], 'stroke="#6ea9dc" stroke-width=".06"'));
  }).join('');
  if (labels) for (const r of sc.rooms) {
    const cut = clipPolygonToRect(poly.map(([x, y]) => ({ x, y })), r.rect).map((q) => (Array.isArray(q) ? q : [q.x, q.y])), c = cut.length >= 3 ? centroid(cut) : null;
    if (!c || (r.type === 'hall' && labels !== 'all')) continue;
    if (avoid && c[0] > avoid[0] && c[0] < avoid[2] && c[1] > avoid[1] && c[1] < avoid[3]) c[0] = (Math.max(r.rect[0], 0.365) + avoid[0]) / 2; // keep the label off a drawing on top
    const t = areas?.[r.id] ? [typeName[r.type] || r.type, `${areas[r.id]} m²`] : [typeName[r.type] || r.type];
    s += t.map((q, i) => T(c[0], c[1] + (i - (t.length - 1) / 2) * size * 1.25 + size * 0.35, q, { size, anchor: 'middle', weight: i ? 400 : 700, fill: i ? C.mute : C.ink })).join('');
  }
  return `<svg viewBox="${-pad} ${-pad} ${W + 2 * pad} ${D + 2 * pad}" width="100%" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;
}

// the bubble plan with Qwen's storage and the clash with the door
function bubblePlan() {
  const q = MEAS.qwen.proposal, m = q.mezzanine, a = m.access, st = q.storage[0], W = SCENE.w, d2 = door(SCENE.doors.find((o) => !o.vertical));
  const sx = st.side === 'left' ? [0.365, 0.365 + st.depth] : [W - 0.365 - st.depth, W - 0.365];
  let ex = `<path d="M${d2.hinge[0]} ${d2.hinge[1]} L${f3(d2.leaf[0])} ${f3(d2.leaf[1])} A.9 .9 0 0 ${d2.sweep} ${f3(d2.shut[0])} ${f3(d2.shut[1])} Z" fill="${C.m}" opacity=".2"/>`;
  ex += R(sx[0], st.y0, st.depth, st.y1 - st.y0, `fill="${C.o}" fill-opacity=".6" stroke="${C.o}" stroke-width=".05"`);
  ex += R(m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0, `fill="${C.b}" fill-opacity=".2" stroke="${C.b}" stroke-width=".07"`) + R(a.x0, a.y0, a.x1 - a.x0, a.y1 - a.y0, `fill="${C.b}" fill-opacity=".45" stroke="${C.b}" stroke-width=".035"`) + treads(a.x0, a.y0, a.x1, a.y1, 8, C.b, 0.02);
  ex += `<circle cx="${a.x0}" cy="${a.y0}" r=".36" fill="none" stroke="${C.m}" stroke-width=".07"/>` + T(a.x0 - 0.5, a.y0 + 0.12, '8.9 cm', { size: 0.3, anchor: 'end', fill: C.m, weight: 800 });
  ex += T((m.x0 + m.x1) / 2, m.y0 + 0.55, 'mezzanine', { size: 0.27, anchor: 'middle', fill: C.b, weight: 800 }) + T((m.x0 + m.x1) / 2, m.y0 + 0.9, `${MEAS.qwen.mezzM2} m²`, { size: 0.24, anchor: 'middle', fill: C.b }) + T(sx[1], st.y1 + 0.45, `shelves ${MEAS.qwen.storageM3} m³`, { size: 0.26, anchor: 'end', fill: C.o, weight: 800 });
  const areas = Object.fromEntries(ENG.layouts.layouts[0].rooms.map((r) => [r.id, r.countedM2]));
  return planSVG({ ...SCENE, storage: [] }, { extra: ex, areas, size: 0.3, avoid: [m.x0 - 0.2, m.y0 - 0.6, m.x1 + 0.2, m.y1] });
}

function bubbleImage() {
  const boxes = DINO.map((o, i) => { const [x0, y0, x1, y1] = o.box, t = `${o.label} ${o.score.toFixed(2)}`; return R(x0, y0, x1 - x0, y1 - y0, `fill="none" stroke="${C.m}" stroke-width="3"`) + R(x0, y0 - 19, t.length * 8.6 + 8, 19, `fill="${C.m}"`) + T(x0 + 4, y0 - 5, t, { size: 14, fill: '#fff', weight: 700 }) + T(x1 + 3, y1 - 2, String(i + 1), { size: 14, fill: C.m, weight: 800 }); }).join('');
  return `<div style="position:relative;line-height:0"><img src="${IMG}" style="width:100%;display:block" alt="the bubble diagram"><svg viewBox="0 0 816 489" style="position:absolute;inset:0;width:100%;height:100%">${boxes}</svg></div>`;
}

function roofBars() {
  const base = ENG.roofOptions.base, ops = ENG.roofOptions.options, W = 720, lab = 270, cw = 190, k = 1500, rh = 22;
  let s = T(lab + 20, 12, 'usable floor share', { size: 10, fill: C.mute, weight: 700 }) + T(lab + 20 + cw + 20, 12, 'plan score', { size: 10, fill: C.mute, weight: 700 }) + T(W - 6, 12, 'sum', { size: 10, fill: C.mute, weight: 700, anchor: 'end' });
  ops.forEach((o, i) => {
    const y = 20 + i * rh, pick = o.id === ENG.roofOptions.bestOption, bar = (x, d, c) => { const w = Math.abs(d) * k; return L(x, y + 2, x, y + rh - 4, `stroke="${C.ink}" stroke-width="1.5"`) + R(d >= 0 ? x : x - w, y + 5, Math.max(1, w), rh - 11, `fill="${c}"`) + T(d >= 0 ? x + w + 5 : x - w - 5, y + 14, `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(1)}`, { size: 9.5, anchor: d >= 0 ? 'start' : 'end', weight: 700 }); };
    s += T(lab - 10, y + 14, `${pick ? '> ' : ''}${o.label}`, { size: 10, anchor: 'end', weight: pick ? 800 : 400 }) + bar(lab + 40, o.dShare, C.b) + bar(lab + 40 + cw + 20, o.dScore, C.o) + T(W - 6, y + 14, (o.share + o.score).toFixed(3), { size: 10, anchor: 'end', weight: pick ? 800 : 400 });
  });
  s += T(0, 20 + ops.length * rh + 12, `default attic: share ${base.share.toFixed(2)}, score ${base.score.toFixed(3)}; the bars are points against it`, { size: 9.5, fill: C.mute });
  return svg(W, 20 + ops.length * rh + 18, s);
}

// ---------------------------------------------------------------- figures: outlines
const BRIEF = { 'Two bedrooms, a study and a bathroom': '2 bedrooms, study, bath', 'One bedroom 14 m2, living room 18 m2, kitchen 8 m2, bathroom 5 m2': '1 bedroom, living, kitchen, bath' };
function gallery(cases, per = 4) {
  return `<div class="gal" style="grid-template-columns:repeat(${per},1fr)">${cases.map((c) => `<div><div class="pl">${planSVG(c.scene, { size: 0.42, pad: 0.3 })}</div><p><b>${esc(c.shape)}</b><br>${esc(c.roof)}, ${BRIEF[c.brief] || ''}<br>geometry ${c.bad.length ? `<span class="km">${esc(c.bad.join(', '))}</span>` : '<span class="kb">clean</span>'} · grade ${c.grade === 'FAIL' ? '<span class="km">blocked</span>' : esc(c.grade)} · furniture ${c.fit[0]}/${c.fit[1]}</p></div>`).join('')}</div>`;
}

// ---------------------------------------------------------------- the document
const S60 = QR.same60, A200 = QR.all200, P = QR.paired;
const oCount = (list, f = () => true) => { const l = list.filter(f); return { n: l.length, clean: l.filter((c) => !c.bad.length).length, plan: l.filter((c) => !c.bad.includes('no plan')).length }; };
const poly = oCount(OLA, (c) => c.group === 'polygon'), curve = oCount(OLA, (c) => c.group === 'curve'), curveBefore = oCount(OLB, (c) => c.group === 'curve'), polyBefore = oCount(OLB, (c) => c.group === 'polygon');
const SH = [...new Set(OLA.map((c) => c.shape))].map((shape) => {
  const a = OLA.filter((c) => c.shape === shape), b = OLB.filter((c) => c.shape === shape), l = a.filter((c) => c.lost != null);
  return { shape, group: a[0].group, n: a.length, given: a[0].given, used: Math.max(...a.map((c) => c.used || 0)), clean: a.filter((c) => !c.bad.length).length, cleanBefore: b.filter((c) => !c.bad.length).length, badBefore: [...new Set(b.flatMap((c) => c.bad))].join(', '), noPlanBefore: b.filter((c) => c.bad.includes('no plan')).length, left: [...new Set(a.flatMap((c) => c.bad))].join(', '), lost: l.length ? l.reduce((t, c) => t + c.lost, 0) / l.length : null };
});
const survey = SH.find((q) => q.shape === 'round, survey points'), noPlan = SH.filter((q) => q.noPlanBefore);
const noPlanText = noPlan.length ? `${noPlan.reduce((t, q) => t + q.noPlanBefore, 0)} of the ${curveBefore.n} curved cases got no plan at all (${noPlan.map((q) => `${q.shape}: ${q.noPlanBefore} of ${q.n}`).join('; ')})` : 'Every curved case got a plan';
const o16 = { before: O16.before.filter((o) => !o.bad.length).length, after: O16.after.filter((o) => !o.bad.length).length, n: O16.after.length };
const ROWS = (rows) => rows.map((r) => `<tr>${r.map((c, i) => `<td${i && rows.every((q) => isNum(q[i]) || q[i] === '—') ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('');
const isNum = (c) => /^[\d.,−+ %/–-]+$/.test(String(c).replace(/<[^>]+>/g, '').replace(/m[²³]/g, ''));
const TABLE = (head, rows, cls = '') => `<table class="${cls}"><thead><tr>${head.map((h, i) => `<th${i && rows.every((r) => isNum(r[i]) || r[i] === '—') ? ' class="n"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${ROWS(rows)}</tbody></table>`;

const gal = (group) => {
  const seen = new Set(), pick = [];
  for (const c of [...OLA.filter((q) => q.group === group && q.scene && !q.bad.length), ...OLA.filter((q) => q.group === group && q.scene)]) if (!seen.has(c.shape)) { seen.add(c.shape); pick.push(c); }
  return pick;
};

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>pitchWise: the training, 18 Dec 2026</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:ital,wght@0,400;0,600;0,700;1,400&family=JetBrains+Mono:wght@400;700;800&display=swap" rel="stylesheet">
<style>
@page { size: A4; margin: 17mm 16mm 18mm;
  @bottom-left { content: "pitchWise · the training · 18 Dec 2026"; font: 7.5pt ${MONO}; color: #8a919d; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 7.5pt ${MONO}; color: #8a919d; } }
@page :first { @bottom-left { content: none } @bottom-right { content: none } }
* { box-sizing: border-box }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact }
body { margin: 0; font: 9.3pt/1.5 'IBM Plex Sans', 'Segoe UI', sans-serif; color: ${C.ink} }
h1 { font: 800 30pt/1.04 ${MONO}; text-transform: uppercase; margin: 0 0 10pt; letter-spacing: -.01em }
h2 { font: 800 14pt/1.15 ${MONO}; text-transform: uppercase; margin: 16pt 0 6pt; break-after: avoid }
h2 .n, h3 .n { color: #9aa1ad; margin-right: .45em }
h3 { font: 700 10.3pt/1.3 ${MONO}; margin: 12pt 0 4pt; break-after: avoid }
p { margin: 0 0 6pt } ul { margin: 0 0 7pt; padding-left: 14pt } li { margin-bottom: 2pt }
.kb { color: ${C.b} } .ko { color: #b5652a } .km { color: ${C.m} }
.mono { font-family: ${MONO} }
.pw { text-transform: none }
.page { break-before: page }
table { border-collapse: collapse; width: 100%; font-size: 8.4pt; margin: 4pt 0 10pt; break-inside: avoid }
th { font: 700 7.8pt ${MONO}; text-align: left; border-bottom: 1.4pt solid ${C.ink}; padding: 3pt 5pt; color: #4b5260 }
td { border-bottom: .5pt solid ${C.line}; padding: 2.6pt 5pt; vertical-align: top }
.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap }
tr.hl td { font-weight: 700; background: #f7f3ee }
table.first td:first-child, table.first th:first-child { width: 22% } table.first td:nth-child(5), table.first th:nth-child(5) { width: 32% } table.first th { white-space: normal }
figure { margin: 6pt 0 10pt; break-inside: avoid }
figcaption { font: 7.6pt/1.45 ${MONO}; color: #5d6470; margin-top: 4pt } figcaption b { color: ${C.ink} }
.cover { height: 258mm; display: flex; flex-direction: column; break-after: page }
.eyebrow { font: 700 8.5pt ${MONO}; color: #6b7280; text-transform: uppercase; letter-spacing: .08em; margin-bottom: 26mm }
.sub { font-size: 11.5pt; max-width: 150mm; margin-bottom: 9mm }
.find { border: 2pt solid ${C.ink}; box-shadow: 4pt 4pt 0 ${C.o}; padding: 9pt 12pt 6pt; margin-bottom: 9mm }
.find h3 { margin-top: 0 }
.kf { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10pt; margin: auto 0 6mm }
.kf div { border-top: 3pt solid var(--c); padding-top: 4pt } .kf b { display: block; font: 800 19pt ${MONO}; color: var(--c) } .kf span { font-size: 8pt; color: #5d6470 }
.by { font: 8.5pt ${MONO}; color: #5d6470 }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 12pt; align-items: start }
.gal { display: grid; gap: 8pt 10pt; margin: 4pt 0 8pt }
.gal > div { break-inside: avoid } .gal .pl { border: .8pt solid ${C.line}; padding: 3pt } .gal p { font: 7.3pt/1.35 ${MONO}; margin: 3pt 0 0; color: #4b5260 } .gal p b { color: ${C.ink} }
.note { border-left: 3pt solid ${C.b}; padding: 2pt 0 2pt 9pt; margin: 6pt 0 9pt; font-size: 8.8pt }
.warn { border-left-color: ${C.m} }
.refs p { font-size: 8.4pt; padding-left: 14pt; text-indent: -14pt; margin-bottom: 3pt }
code { font: 7.9pt ${MONO}; background: #f2f3f5; padding: 0 2pt }
</style></head><body>
<svg width="0" height="0" style="position:absolute"><defs><pattern id="hatch" width=".22" height=".22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width=".22" height=".22" fill="#e1cdaf"/><line x1="0" y1="0" x2="0" y2=".22" stroke="${C.ink}" stroke-width=".02"/></pattern></defs></svg>

<section class="cover">
  <div class="eyebrow"><span class="pw">pitchWise</span> · technical report · 18 December 2026</div>
  <h1>The training of <span class="kb pw">pitchWise</span>: from roof data to a <span class="ko">trained Qwen</span></h1>
  <p class="sub">How the models behind pitchWise were trained between 9 and 18 December 2026, what was measured at each stage, and three test cases: a bubble diagram, irregular polygons and curved plans.</p>
  <div class="find">
    <h3>Findings</h3>
    <ul>
      <li><b>The engine teaches and judges.</b> Every model learns from what the engine solves and is scored by what it measures: 14 checks built on Neufert dimensions with their page, a reward that is 0 for an impossible proposal.</li>
      <li><b>Qwen 7B, trained on the GX10, beats the team's untrained 27B Qwen</b> on the same 60 roofs: ${pc(S60.stage2.buildable)} can be built against ${pc(S60.team.buildable)}, ${pc(S60.stage2.allRules)} keep every rule against ${pc(S60.team.allRules)}. As downloaded it built nothing.</li>
      <li><b>The second stage (GRPO) helps a little, not provably:</b> +${P.mean.toFixed(3)} on average over 200 roofs, 95 % range ${P.range95[0].toFixed(3).replace('-', '−')} to +${P.range95[1].toFixed(3)}.</li>
      <li><b>A 5.1 M-weight designer model still scores higher on this one task</b> (100 % on those 60 roofs); Qwen is the one that reads wishes in plain words.</li>
      <li><b>Bubble diagram: the reading fails</b> (0 of 9 rooms). The roof choice and Qwen's storage work; Qwen's stair lands 8.9 cm inside a door swing it cannot see.</li>
      <li><b>Outlines:</b> ${poly.clean} of ${poly.n} plans on polygons with free angles are clean; curved plans went from ${curveBefore.clean} of ${curveBefore.n} to ${curve.clean} of ${curve.n} clean once curves are planned as facets (18 Dec).</li>
    </ul>
  </div>
  <div class="kf">
    <div style="--c:${C.b}"><b>${pc(S60.stage2.buildable)}</b><span>of Qwen 7B's proposals can be built (team 27B: ${pc(S60.team.buildable)})</span></div>
    <div style="--c:${C.o}"><b>${pc(0.975, 1)}</b><span>designer model: every rule kept, 9,495 unseen roofs</span></div>
    <div style="--c:${C.b}"><b>${pc(0.985, 1)}</b><span>of the objects DINO finds on 120 unseen plan drawings</span></div>
    <div style="--c:${C.m}"><b>0 of 9</b><span>rooms read from the bubble diagram</span></div>
  </div>
  <div class="by">Nada Feniche · 18 December 2026 · numbers from the result files named in each section</div>
</section>

<h2><span class="n">1</span>The system</h2>
<p>pitchWise plans the storey under a pitched roof: rooms, furniture, storage in the eaves and a mezzanine under the ridge. Models propose and read; a deterministic engine in <code>shared/</code> solves, checks and scores. The same code runs in the app, writes the training data and computes the reward, so a model is never judged by a rule it was not trained against.</p>
<figure>${system()}<figcaption><b>Figure 1.</b> The engine sits in the middle. Data and household wishes go in; its solutions become training data; whatever a model proposes or reads goes back to it to be measured.</figcaption></figure>
${TABLE(['model', 'what it does', 'weights trained', 'trained on', 'when'], [
  ['Designer model', 'roof and wish in, storage and mezzanine out', '5.07 M of 5.07 M', 'laptop, RTX 5070', '15 Dec'],
  ['Grounding DINO tiny', 'reads the drawn plan: 12 kinds of objects', '35.8 M of 172.3 M', 'laptop, 12 min', '16 Dec'],
  ['Qwen2.5-7B-Instruct + LoRA', 'wishes in words in, storage and mezzanine out', `${QR.stage1.trainedM} M of ${en(QR.stage1.allM)} M`, 'GX10 (lab server)', '16–17 Dec'],
  ['Team Qwen 3.8, 27B', 'reads requests, suggests repairs; not trained', '—', 'team server', 'baseline'],
])}
<div class="note"><b>Where training runs.</b> The designer model and DINO were trained on the laptop; it was too slow for anything larger. From now on every training runs on the GX10, and the laptop only runs checks of seconds or minutes. The GX10 is shared with the team: a training takes at most 26 GiB of GPU memory, starts only with 28 GiB free and stops below 4 GiB.</div>

<h2><span class="n">2</span>Data</h2>
${TABLE(['source', 'what it gives', 'size', 'used for'], [
  ['Roofs of Germany, OpenStreetMap (ODbL), Geofabrik, 1 Nov 2026', 'roof shape of each dwelling, 16 states', '1,851,517 dwellings', 'the roof library and map of the app'],
  ['LoD2 building models, Land NRW (opengeodata.nrw.de), Detmold, 11 tiles of 1 km', 'measured pitch, eaves and ridge heights', '10,949 buildings and parts', 'the roofs every training draws from'],
  ['Modified Swiss Dwellings (van Engelenburg et al. 2024)', 'which rooms share a wall, which a door', '16,744 flats', 'the room links of the plan search'],
  ['Neufert, Architects’ Data, 4th ed. 2012', 'dimensions only, each with page and figure', '39 dimensions', 'the 14 checks and the reward'],
  ['Lara et al. 2026; Abouagour & Garyfallidis 2025', 'the training method; plan data and metrics', '2 papers', 'stage 1 + stage 2, the reward'],
])}
<p>All training sets are made by the engine from these sources: <b>76,977 + 40,000 roofs</b> with household wishes and the engine's solution (designer model), <b>1,600 plan drawings</b> with every object labelled (DINO), <b>${en(QR.stage1.examples)} + ${QR.stage1.valExamples} examples</b> written as text (Qwen, stage 1) and <b>${QR.stage2.roofs} fresh roofs</b> for stage 2. No text, table or drawing of the book enters the data; roofs are drawn from the measured LoD2 statistics, not copied from real buildings one by one.</p>

<h2><span class="n">3</span>The judge</h2>
<p>A proposal is a list of storage units along the eaves and, if wished, a mezzanine with its way up. The engine first asks whether it can exist: through the roof, on the stair opening or overlapping scores <b>0</b>. Otherwise the reward is the mean of five parts, following the reward of Lara et al. 2026 with the parts under the slope added by this project: usable storage volume, mezzanine area, the household's wishes, the share of the <b>14 Neufert checks</b> passed, and the share of storage placed in the low zone a person cannot stand in.</p>
${TABLE(['question under the slope', 'dimension (our words)', 'Neufert page'], [
  ['Can I reach the cabinet?', 'up to 0.90 m: sitting, 1.02 m at the head; up to 1.22 m: kneeling; higher: standing, 1.93 m', '28'],
  ['Do clothes hang?', '1.60 m high over 0.60 m depth', '159'],
  ['Does a bed fit?', '0.90 × 2.00 m; 0.875 m above the mattress to sit up', '28, 158'],
  ['Does it block the dormer?', 'nothing above 0.90 m in front of it', '102'],
  ['What is the mezzanine good for?', 'under the ridge 1.00 m for storage, 1.07 m for sleeping, 1.45 m for work', '28'],
  ['How do I get up?', 'stair, alternating tread stair, steep stair, ladder: width, length, height on arrival', '121, 122'],
  ['Is it safe?', 'guard rail 0.90 m from a drop of 1.0 m', '122'],
])}
<p>Limits that are ours and not the book's are kept apart in the code (deck 0.20 m thick, 0.65 m of floor before the first step, the mezzanine centred on the ridge). The state building code can ask for more than Neufert.</p>

<h2><span class="n">4</span>The training, stage by stage</h2>
<figure>${timeline()}<figcaption><b>Figure 2.</b> Ten days of training and testing. Orange: trained on the laptop; blue: trained on the GX10; red: the test cases of this report.</figcaption></figure>
<p>Every model goes through the same two stages, as in Lara et al. 2026. <b>Stage 1</b> imitates the engine: the model sees the roof and the wish and learns to write the engine's solution, word by word (supervised fine-tuning; the loss is the surprise at each next word, −log p of the right word). <b>Stage 2</b> lets it try: for each roof it writes several proposals, the engine scores each, and the model is pushed towards the ones that scored above the group's average (GRPO, Shao et al. 2024). Stage 2 needs roofs that stage 1 has not seen.</p>

<h3><span class="n">4.1</span>The designer model, 15 Dec 2026</h3>
<p>A small Transformer of 5.07 million weights, trained from zero on the laptop: stage 1 on 76,977 roofs, stage 2 on 40,000 other roofs for 600 steps. Tested on 9,495 roofs it never saw, one answer per roof (<code>docs/CREATIVE_TRAINING.md</code>):</p>
<figure>${hbars([['the app’s earlier rule', 0.072, C.line], ['stage 1, imitation', 0.942, '#8aa6d3'], ['stage 2, only sizes rewarded', 0.930, '#b9c2cf'], ['stage 2, Neufert reward', 0.975, C.o, true], ['the same, best of 10 answers', 0.989, '#f0c39d']])}<figcaption><b>Figure 3.</b> Share of the 9,495 unseen roofs where the proposal passes every rule.</figcaption></figure>
<ul>
  <li>Roof by roof, the Neufert reward fixed 373 roofs and broke 59: from 552 failing roofs to 238 (McNemar z = 15, not chance).</li>
  <li>Rewarding sizes alone made it worse (664 failing roofs): more mezzanines reach into roof too low to crawl, more storage has no free floor in front. <b>The Neufert part of the reward is what helps.</b></li>
  <li>Plots of the errors found a gap in the data: pitches were clamped at 24°, so no training roof was flatter, and 8.7 % of answers under a ridge below 2.6 m were wrong against 0.8 % above 5 m. The rule check finds the single wrong plan; the plots show where the data is thin.</li>
</ul>

<h3><span class="n">4.2</span>The team's Qwen as it comes, 15 Dec 2026</h3>
<p>Before training our own, the team's Qwen 3.8 (27B, not fine-tuned, temperature 0.2) was asked on 60 of these roofs, with one correction round:</p>
${TABLE(['', 'can be built', 'every rule', 'score', 'usable mezzanine of 45'], [
  ['plain prompt', '58 %', '15 %', '0.37', '0'],
  ['with the Neufert dimensions in the prompt', '80 %', '22 %', '0.56', '5'],
  ['designer model on the same roofs', '100 %', '100 %', '0.999', '45'],
])}
<p>Putting the dimensions into the prompt helps (+0.18, better on 35 roofs, worse on 16, p = 0.003), but most mezzanines still fail on the size of the way up or on headroom: the mistakes training has to remove.</p>

<h3><span class="n">4.3</span>DINO learns to read our plan drawings, 16 Dec 2026</h3>
<p>Grounding DINO (Liu et al. 2023) knows photographs. On our plan drawings it found 0 of 2,778 objects and took beds for doors. It was trained on 1,600 drawings the engine makes, where every object is known: 2,000 steps, 12 minutes, 35.8 of 172.3 million weights (the picture and text backbones stay as they are).</p>
${TABLE(['120 unseen plans, roofs not in the training', 'result'], [
  ['objects found', '98.5 % (other line styles: 98.3 %)'],
  ['boxes in the right place', '99.4 % (99.5 %)'],
  ['a window removed from the drawing: noticed', '112 of 119'],
  ['a bed removed: noticed', '113 of 113'],
  ['storage drawn over a bed: noticed', '<span class="km">5 of 113</span>'],
  ['false alarms', '3'],
])}
<p>All drawings are our own: scans, hand sketches and other drawing styles are not tested. Pieces on top of each other are DINO's weak point; the engine checks those itself.</p>

<h3><span class="n">4.4</span>Qwen 7B, stage 1 on the GX10, 16 Dec 2026</h3>
<p>Qwen2.5-7B-Instruct (Qwen team 2024) with a LoRA adapter of rank 64 (Hu et al. 2021): ${QR.stage1.trainedM} M of ${en(QR.stage1.allM)} M weights are trained, the rest stays as downloaded. ${en(QR.stage1.examples)} examples, ${QR.stage1.steps} steps, ${QR.stage1.hours} h, at most 18.2 GiB of GPU memory; the machine never had less than 11 GiB free for the others.</p>
<figure>${lossChart()}<figcaption><b>Figure 4.</b> Stage 1 loss at every one of the ${QR.stage1.steps} steps (<code>stage1/sft_log.jsonl</code>). It falls from ${QR.stage1.first.toFixed(2)} to ${QR.stage1.last.toFixed(2)}: Qwen learns the form of the answer and the engine's choices; the held-back loss follows, so it is not memorising.</figcaption></figure>
<p>Gate before stage 2: at least 60 % of the proposals must be buildable. The paper dropped its own 8B model at this point because it repeated itself and drew broken shapes. Ours passed: <b>89 %</b> buildable on 64 check roofs after stage 1, against 2 % before.</p>

<h3><span class="n">4.5</span>Qwen 7B, stage 2: the red pen, 16–17 Dec 2026</h3>
<p>${QR.stage2.steps} steps, each with 4 roofs and ${QR.stage2.answersPerRoof} answers per roof, so ${QR.stage2.roofs} roofs stage 1 never saw, ${QR.stage2.hours} h overnight, at most 21.5 GiB. Learning rate 5·10<sup>−6</sup> (our choice for 7B; the paper used 1·10<sup>−6</sup> for 70B). Every 25 steps the adapter was scored on the 64 check roofs; the best one was kept.</p>
<figure>${checksChart()}<figcaption><b>Figure 5.</b> Scores on the 64 check roofs during stage 2. The best adapter is the one of step ${QR.stage2.kept} (${QR.stage2.keptVal.toFixed(2)}); later steps did not improve on it.</figcaption></figure>

<h3><span class="n">4.6</span>The final test, 17 Dec 2026</h3>
<p>Once, at the end: the roofs no model saw during training, one correction round, the same judge. The 60 roofs the team's Qwen was asked about:</p>
<figure>${same60()}<figcaption><b>Figure 6.</b> The same 60 roofs for every model (<code>eval_test_*.json</code> in the result zip, team numbers from <code>llm_summary.json</code>).</figcaption></figure>
${TABLE(['all 200 test roofs', 'can be built', 'every rule', 'score', 'usable mezzanine', 'eaves storage', 's per roof'], [
  ['Qwen 7B as downloaded', pc(A200.before.buildable), pc(A200.before.allRules), A200.before.reward.toFixed(2), pc(A200.before.usable), `${A200.before.storage_m3} m³`, A200.before.secondsPerRoof],
  ['after stage 1', pc(A200.stage1.buildable, 1), pc(A200.stage1.allRules, 1), A200.stage1.reward.toFixed(2), pc(A200.stage1.usable), `${A200.stage1.storage_m3} m³`, A200.stage1.secondsPerRoof],
  ['after stage 2', pc(A200.stage2.buildable), pc(A200.stage2.allRules), A200.stage2.reward.toFixed(2), pc(A200.stage2.usable), `${A200.stage2.storage_m3} m³`, A200.stage2.secondsPerRoof],
])}
<figure>${pairedDots()}<figcaption><b>Figure 7.</b> Stage 2 against stage 1, roof by roof on the 200 test roofs. Mean gain +${P.mean.toFixed(4)}; 95 % bootstrap range ${P.range95[0].toFixed(4).replace('-', '−')} to +${P.range95[1].toFixed(4)} (5,000 draws). Can be built: ${P.buildable.better} roofs better, ${P.buildable.worse} worse; every rule: ${P.allRules.better} better, ${P.allRules.worse} worse.</figcaption></figure>
<div class="note warn"><b>How to read it.</b> Stage 1 does most of the work. Stage 2 adds a little, and the range includes zero, so it is not proven; usable mezzanines even dropped slightly (83 → 80 %). The designer model still scores higher on this one task. Qwen's value is that it takes the wish in words. Qwen and the designer model were trained on rectangular roofs only.</div>

<h3><span class="n">4.7</span>The loop that repairs plans, 16 Dec 2026</h3>
<p>After the training, the models work together without an assistant: the watcher lists what is wrong with a plan, Qwen suggests moves, the engine carries them out and keeps a plan only if it got better, and DINO checks the drawing. The same loop runs in the app and as an Airflow DAG. On 16 requests (4 roofs, 4 households), run once on the laptop with the DAG's code:</p>
${TABLE(['', 'plans made better', 'problems before > after', 'a grade got worse'], [
  ['Qwen, engine, DINO', '7 of 16', '33 > 26', '0'],
  ['without Qwen (built-in search)', '6 of 16', '33 > 29', '0'],
])}
<p>9 of the 26 problems left cannot be solved by any layout. Qwen answers differently each time; an earlier run brought 9 of 16.</p>

<h2 class="page"><span class="n">5</span>Test case 1: a bubble diagram</h2>
<p>On 18 Dec 2026 a bubble diagram of a flat (three bedrooms, three baths, living and dining, kitchen, leisure room, two hallways, an entrance) was given to pitchWise with only our own models: DINO reads the picture, the trained Qwen writes the room program and places the storage, the engine picks the roof. A person's reading of the picture was used only to check the result.</p>
<figure>${bubbleImage()}<figcaption><b>Figure 8.</b> What our DINO found: ${DINO.length} objects, each found on the picture and again on its mirror image. None is a room: room names became cabinets (5, 6, 7, 10), link lines doors and eaves storage (2, 3, 4, 9), the hallway bubble a door (8), the entrance arrow eaves storage (1), the search page's camera button a sink (11).</figcaption></figure>
<div class="two">
  <div>
    ${TABLE(['', 'the diagram', 'what we read'], [['rooms', '9', '<span class="km">0 right</span>'], ['hallways, entrance', '2 + 1', '<span class="km">none</span> (the engine adds its own hall)'], ['links between rooms', '13', '<span class="km">0 right</span>']])}
    <p><b>Qwen's room program</b> from DINO's list: 3 storage rooms in a chain. Before training, the same Qwen wrote 1 room linked to 3 rooms that do not exist. Our Qwen reads text only and was trained on storage and mezzanines, never on whole flats.</p>
  </div>
  <div>
    <p><b>The roof.</b> The diagram says nothing about it, so the engine started from the app's default attic (8 × 10 m, 45°, knee wall 1.0 m) and scored six changes for the program Qwen wrote. It chose a knee wall 0.3 m higher and two dormers: usable floor share ${ENG.roofOptions.base.share.toFixed(2)} → 0.93. A knee wall 0.6 m higher is practically tied (1.694 against 1.695).</p>
  </div>
</div>
<figure>${roofBars()}<figcaption><b>Figure 9.</b> The six roof changes against the default attic, in points of usable floor share and of plan score; ranked by their sum.</figcaption></figure>
<div class="two">
  <figure style="margin-top:0">${bubblePlan()}<figcaption><b>Figure 10.</b> The engine's plan on the chosen roof with the storage our trained Qwen placed (default wish: 4 m³ of storage, a 6 m² storage mezzanine). Room areas: counted floor.</figcaption></figure>
  <div>
    ${TABLE(['', 'Qwen 7B', 'engine solver'], [
      ['shelves', `${MEAS.qwen.storageM3} m³`, `${MEAS.solver.storageM3} m³`],
      ['storage mezzanine', `${MEAS.qwen.mezzM2} m²`, `${MEAS.solver.mezzM2} m²`],
      ['Neufert checks passed', '14 of 14', '14 of 14'],
      ['score', MEAS.qwen.reward.toFixed(2), MEAS.solver.reward.toFixed(2)],
      ['stair against the door swing', '<span class="km">8.9 cm inside</span>', '16 cm clear'],
    ])}
    <p><b>The clash.</b> The creative task gives Qwen the roof and the wish, not the plan's doors. Its stair starts 8.9 cm inside the swing of the door into the big room; the solver's stair starts 25 cm further back.</p>
    <p><b>Even a perfect reading would not fit.</b> At the engine's usual room sizes the program needs about 98 m² before hallways; the default attic has 71 m² usable, and the plan search takes at most 8 rooms. This flat needs a larger footprint or two storeys.</p>
  </div>
</div>
<div class="note warn"><b>What it shows.</b> The reading is the gap, not the steps after it. A reader was built the same day: the engine draws random bubble diagrams with their truth (room names in English, German and French, in 63 fonts), and DINO is to learn 12 classes (10 room types, link, dotted link) on them. <b>It is not trained yet</b>: the GX10 had 16–17 GiB free against the 28 GiB the training rule asks for. It will run on the server when memory allows, after Real2Twin's jobs. The creative step must also be given the plan's doors and walls.</div>

<h2 class="page"><span class="n">6</span>Test cases 2 and 3: irregular polygons and curved plans</h2>
<p>Real footprints are rarely rectangles. Since 16 Dec 2026 the outline is part of the roof storey: rooms stay rectangles cut by the outline, the outer walls stand inside it along every edge, and windows, doors, dormers and the stair move to where a wall or floor is. Each plan is judged by a separate geometry check that samples it every 5–10 cm (<code>server/eval/outline_bench.mjs</code>): floor left unused, rooms split, furniture or doors in a wall, windows without a wall, stair outside, walk-through rooms, rooms that cannot be reached.</p>
${TABLE(['outlines', 'cases', 'clean before', 'clean after'], [
  ['L, T, U, Z, recess, notch, cut corner, slanted gable (16 Dec)', String(o16.n), String(o16.before), String(o16.after)],
  ['100 random outlines, not used for tuning (16 Dec)', '100', '—', '97'],
  [`polygons with free angles (18 Dec)`, String(poly.n), String(polyBefore.clean), String(poly.clean)],
  [`curved plans (18 Dec)`, String(curve.n), String(curveBefore.clean), String(curve.clean)],
])}
<h3><span class="n">6.1</span>Polygons with free angles</h3>
<p>A hexagon with no right angle, a trapezoid with a 72° gable and a pentagon with a 30° wall, on two roofs (8 × 10 m at 45°, 11 × 12 m at 40°) and for two households each. The outline points are kept to the centimetre: the 50 cm grid of the sketcher stays for sketching only.</p>
<figure>${gallery(gal('polygon'), 3)}<figcaption><b>Figure 11.</b> One plan per polygon, as the engine made and furnished it. Hatched: eaves storage.</figcaption></figure>
<h3><span class="n">6.2</span>Curved plans</h3>
<p><b>What failed.</b> Given to the centimetre, a curved wall is many short edges: here every chord is at most 3 cm off the curve. A window needs its width plus a wall corner on each side within one straight edge, so every window on a curve was dropped; rooms that need daylight found no place. ${noPlanText}. On the concave bite the straight edges between the given points lie up to 3 cm beyond the real wall face, and the plan followed them. A round plan given as ${survey.given} survey points was over the engine's limit of 40 points and was planned as its bounding rectangle, without a word.</p>
<p><b>What changed.</b> A curve is now planned as straight facets: the fewest whose middle stays within 15 cm of the curve, on the floor's side of it (inside a convex wall, touching a concave one from the room). So the plan never reaches beyond the real wall face, and a facet is long enough for a window. Curves given as points, however many, are reduced to such facets by the engine itself; curves given as centre, radius and angles are cut into them directly (<code>shared/curves.js</code>). Outlines with right or 45° corners are not touched.</p>
<figure>${gallery(gal('curve'), 3)}<figcaption><b>Figure 12.</b> One plan per curved outline after the change. The outer wall band follows the facets; windows sit on facets. Hatched: eaves storage.</figcaption></figure>
${TABLE(['curved outline (4 cases each)', 'points given', 'facets', 'clean before', 'what went wrong before', 'clean after', 'floor given up'], SH.filter((q) => q.group === 'curve').map((q) => [q.shape, String(q.given), q.used ? String(q.used) : '—', String(q.cleanBefore), q.badBefore ? `<span class="km">${esc(q.badBefore)}</span>` : '—', String(q.clean), q.lost == null ? '—' : `${q.lost.toFixed(1)} %`]), 'first')}
<p>Nothing is left after the change: every case is clean${SH.filter((q) => q.group === 'curve').some((q) => q.left) ? ' except: ' + SH.filter((q) => q.left).map((q) => `${q.shape} (${q.left})`).join('; ') : ''}. Floor given up: the area between the facets and the real curve, as a share of the floor inside the curve; the plan does not use it, the real wall stands where it is. The watcher's grades after the change: ${['A', 'B', 'C'].map((g) => `${OLA.filter((c) => c.group === 'curve' && c.grade === g).length} × ${g}`).join(', ')}, none blocked.</p>
<p><b>Limits.</b> One gable roof still covers the whole outline: no second ridge, no hipped or conical roof over a round plan. The 3D view, IFC and Revit exports draw rectangles only; plans on outlines stay on the pitchWise page. Qwen and the designer model were trained on rectangles only; DINO still read 98–99 % of the objects on drawn outlines.</p>

<h2><span class="n">7</span>Limits and next steps</h2>
<ul>
  <li><b>Reading sketches:</b> DINO knows furniture, not rooms. Train the bubble reader on the GX10 when memory allows; then test it on hand-drawn diagrams, which it has not seen.</li>
  <li><b>Doors for the creative step:</b> give Qwen and the designer model the plan's doors and walls, so a stair never lands in a door swing.</li>
  <li><b>Stage 2:</b> more roofs or a longer run before claiming a gain; draw pitches from the whole LoD2 range and more low ridges.</li>
  <li><b>Outlines:</b> train Qwen and the designer model on outlines, not only rectangles; roofs with more than one ridge.</li>
  <li><b>All training on the server</b>, with the caps above, after Real2Twin's jobs.</li>
</ul>
<h3><span class="n">7.1</span>Towards Real2Twin</h3>
<p>Real2Twin keeps priority, and pitchWise will be merged into it. What carries over: the engine as one module of plain functions, outlines taken from real footprints (polygons and curves, as tested here), and the trained models as services on the GX10. What has to be solved first: roofs with several ridges, and exports (IFC, Revit) that keep the outline instead of drawing its bounding rectangle.</p>

<h2><span class="n">8</span>References</h2>
<div class="refs">
<p>Abouagour &amp; Garyfallidis (2025). ResPlan: a large-scale vector-graph dataset of 17,000 residential floor plans. arXiv 2508.14006.</p>
<p>Hu, E. J. et al. (2021). LoRA: low-rank adaptation of large language models. arXiv 2106.09685.</p>
<p>Lara, Milios, Luo, Sharma, Luo, Beckham, Golemo &amp; Pal (2026). Generative floor plan design with LLMs via reinforcement learning with verifiable rewards. Findings of ACL 2026. arXiv 2605.14117.</p>
<p>Liu, S. et al. (2023). Grounding DINO: marrying DINO with grounded pre-training for open-set object detection. arXiv 2303.05499.</p>
<p>Neufert, E. &amp; Neufert, P. (2012). Architects’ Data, 4th edition. Wiley-Blackwell. Only dimensions with page and figure are used.</p>
<p>OpenStreetMap contributors. Buildings of Germany, ODbL; extracts by Geofabrik, 1 Nov 2026.</p>
<p>Land NRW. LoD2 building models (CityGML), opengeodata.nrw.de, open data; 11 tiles of Detmold.</p>
<p>Qwen Team (2024). Qwen2.5 technical report. arXiv 2412.15115.</p>
<p>Shao, Z. et al. (2024). DeepSeekMath: pushing the limits of mathematical reasoning in open language models (GRPO). arXiv 2402.03300.</p>
<p>van Engelenburg et al. (2024). MSD: a benchmark dataset for floor plan generation of building complexes. ECCV 2024. arXiv 2407.10121.</p>
</div>
<h3>Files to reproduce</h3>
${TABLE(['step', 'file'], [
  ['Neufert dimensions, checks, reward', '<code>shared/neufert.js</code>, <code>shared/creativeNeufert.js</code>'],
  ['training data', '<code>server/training/generate_creative.mjs</code>'],
  ['designer model', '<code>server/training/train_creative.py</code>'],
  ['Qwen on the GX10', '<code>pipeline/notebooks/30_train_qwen_creative.ipynb</code>, <code>server/training/make_qwen_bundle.py</code>'],
  ['DINO', '<code>server/training/plan_scenes.mjs</code>, <code>train_dino_plans.py</code>, <code>test_dino_eyes.py</code>'],
  ['bubble reader (not trained yet)', '<code>server/training/train_dino_bubbles.py</code>, <code>pipeline/services/bubble_*.py</code>'],
  ['outlines and curves', '<code>shared/outline.js</code>, <code>shared/curves.js</code>, <code>server/eval/outline_bench.mjs</code>, <code>server/eval/curve_bench.mjs</code>'],
  ['this report', '<code>docs/report/build_report.mjs</code>'],
])}
</body></html>`;

const out = path.join(HERE, 'pitchwise-training-report.html');
fs.writeFileSync(out, html);
console.log('html', (html.length / 1e3).toFixed(0), 'KB');
if (!process.argv.includes('--html')) {
  const browsers = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'];
  const exe = browsers.find((b) => fs.existsSync(b));
  if (!exe) throw new Error('no Edge or Chrome found to print the PDF');
  const pdf = path.join(HERE, 'pitchWise-training-report-18Dec2026.pdf'), prof = path.join(process.env.TEMP || HERE, 'pw-report-print');
  execFileSync(exe, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--user-data-dir=${prof}`, '--virtual-time-budget=15000', `--print-to-pdf=${pdf}`, pathToFileURL(out).href], { stdio: 'ignore', timeout: 120000 });
  console.log('pdf', (fs.statSync(pdf).size / 1e3).toFixed(0), 'KB', pdf);
}
