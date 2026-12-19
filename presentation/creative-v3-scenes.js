/* pitchWise V3: the formulas slide as five short films, one per formula, all in the language of a design studio. Loaded after creative-v2-scenes.js, uses its helpers.
   The film runs by itself. Arrow keys, 1 to 5 or a tab take over: then the chosen formula repeats until the next key. After the fifth formula the arrow goes on to the next slide. */
const GREY = '#e6e8ec', INK2 = '#8a919d';
const FILM = [
  { color: C.b, pale: C.lb, len: 14, title: 'Trace the master', say: ['An apprentice copies a good section,', 'one word after the other.'], from: 'Lara et al. 2026, eq. 1' },
  { color: C.o, pale: C.lo, len: 13, title: 'The pin-up', say: ['Four sketches for the same roof,', 'hung above or below their average.'], from: 'Lara et al. 2026, eq. 2' },
  { color: C.m, pale: C.lm, len: 14, title: 'The next round', say: ['Good moves come back more often,', 'bad habits fade.'], from: 'Lara et al. 2026, eq. 3' },
  { color: C.m, pale: C.lm, len: 16, title: 'The red pen', say: ['Our checker gives the points,', 'like the fitness in Galapagos.'], from: 'ours, after Lara et al. 2026' },
  { color: C.b, pale: C.lb, len: 14, title: 'The area schedule', say: ['Do the rooms add up to the floor?', 'If not, something is missing.'], from: 'ResPlan 2025' },
];
/** What each part of a formula means: [class of the part, words, side (-1 above, 1 below), shift, colour, appears at, [lit from, to] ...] */
const WORDS = [
  [['t1', 'roof + wish', 1, 44, INK2, 0.9, [0.9, 1.6], [5, 5.6], [9.1, 9.7]], ['t2', 'words so far', -1, 50, C.o, 1.5, [1.5, 4], [5.5, 8.1], [9.6, 12.2]], ['t3', 'next word', 1, 42, C.b, 1.9, [1.5, 4], [5.5, 8.1], [9.6, 12.2]], ['t4', 'the AI’s guess', -1, -70, C.ink, 2.4, [1.5, 4], [5.5, 8.1], [9.6, 12.2]], ['t5', 'the surprise', 1, 24, C.m, 3.2, [3.9, 5], [8, 9.1], [12.1, 14]]],
  [['t1', 'its points', -1, -40, INK2, 1.6, [1.6, 3.2]], ['t2', 'the average', -1, 70, C.o, 3.3, [3.3, 5]], ['t3', 'how far apart', 1, 60, INK2, 7, [7, 8.6]], ['t4', 'better or worse?', 1, -60, C.b, 8.8, [8.8, 13]]],
  [['t4', 'all four', 1, 0, INK2, 0.9, [0.9, 2.6]], ['t2', 'chance before', 1, 10, INK2, 1.6, [1.6, 3.2]], ['t3', 'above the line?', -1, 60, C.o, 3.2, [3.2, 5.6], [6.8, 9.2]], ['t1', 'chance now', -1, -20, C.b, 4, [4, 5.6], [7.4, 9.2]]],
  [['t6', 'the gate', 1, 0, C.m, 0.9, [0.9, 4.4]], ['t1', 'storage', -1, 0, C.b, 5, [5, 5.9]], ['t2', 'mezzanine', 1, 0, C.o, 5.9, [5.9, 6.8], [11, 12.4]], ['t3', 'wishes', -1, 0, C.b, 6.8, [6.8, 7.7]], ['t4', 'Neufert', 1, 0, C.m, 7.7, [7.7, 8.6], [11, 12.4]], ['t5', 'low zone', -1, 0, C.b, 8.6, [8.6, 9.5]], ['t7', 'points', -1, 0, C.ink, 9.6, [9.6, 10.6], [12.4, 16]]],
  [['t2', 'floor, with walls', 1, 10, C.o, 0.8, [0.8, 2]], ['t1', 'all rooms', -1, 0, C.b, 1.8, [1.8, 5.2], [7.4, 9]], ['t3', 'a quarter either way', 1, 0, C.b, 5, [5, 6.6], [8.6, 9.8]]],
];
const FX = { k: 0, at: 0, last: 0, held: false, u: 0, jump(k) { FX.k = k; FX.at = FX.last; FX.held = true; } };

// ---------------------------------------------------------------- shared pieces
const head = (x, s, px, py, color = C.ink, align = 'center') => txt(x, s, px, py, 25, color, align);
const chip = (x, s, px, py, w, h, fill, color = C.ink, size = 25, stroke = C.ink) => { poly(x, [[px, py], [px + w, py], [px + w, py + h], [px, py + h]], fill, stroke, 3.5); txt(x, s, px + w / 2, py + h / 2 + 1, size, color, 'center'); };
const arrow = (x, a, b, color, w = 6) => { const n = Math.hypot(b[0] - a[0], b[1] - a[1]); if (n < 4) return; const ux = (b[0] - a[0]) / n, uy = (b[1] - a[1]) / n, k = Math.min(17, n); trace(x, [a, [b[0] - ux * k * 0.8, b[1] - uy * k * 0.8]], 1, color, w); poly(x, [b, [b[0] - ux * k - uy * k * 0.65, b[1] - uy * k + ux * k * 0.65], [b[0] - ux * k + uy * k * 0.65, b[1] - uy * k - ux * k * 0.65]], color, null); };
const stairs = (x, ox, oy, s, M, u, w, color = C.ink) => trace(x, Array.from({ length: 15 }, (_, j) => [ox + (M.x1 + 1.22 - Math.ceil(j / 2) * 0.175) * s, oy - Math.floor(j / 2) * (M.deckHeight / 7) * s]), u, color, w);
const deckAt = (x, ox, oy, s, x0, x1, z, fill, w, stroke = C.ink) => poly(x, [[x0, z], [x1, z], [x1, z - 0.2], [x0, z - 0.2]].map(([a, b]) => [ox + a * s, oy - b * s]), fill, stroke, w);
const SORT = { 'no way up': { c: '#7f9fce', say: 'no stairs' }, 'too tall for the slope': { c: C.m, say: 'through the roof' }, null: { c: C.b, say: 'fits' }, 'deck too low to walk under': { c: C.o, say: 'deck too low' } }, KIND = Q.proposals.map((p) => SORT[p.mistake]);
/** One of the four real proposals in section; its mistake is red. */
function scheme(x, ox, oy, s, i, w = 4, o = {}) {
  const p = Q.proposals[i], M = p.proposal.mezzanine, bad = p.mistake, big = o.real ? 2 : 2.5; section(x, ox, oy, s, o.u ?? 1, w);
  p.proposal.storage.forEach((q) => { const tall = bad === 'too tall for the slope' && q.height >= 2; builtIn(x, ox, oy, s, q.side, 1, q.depth, tall ? big : q.height, tall ? C.m : C.b, Math.max(1.5, w * 0.6)); });
  deckAt(x, ox, oy, s, M.x0, M.x1, M.deckHeight, /low/.test(bad || '') ? C.m : C.o, Math.max(1.5, w * 0.6));
  if (M.access || o.stair) stairs(x, ox, oy, s, M, M.access ? 1 : o.stair, Math.max(2, w * 0.75)); else if (!o.quiet) txt(x, '?', ox + (M.x1 + 0.75) * s, oy - 0.95 * s, s * 1.5, C.m, 'center');
}
const pencil = (x, px, py, color) => { x.save(); x.translate(px, py); x.rotate(0.62); poly(x, [[0, 0], [-7, -19], [7, -19]], '#f4d9bf', C.ink, 2.5); poly(x, [[-7, -19], [7, -19], [7, -78], [-7, -78]], color, C.ink, 2.5); poly(x, [[-7, -78], [7, -78], [7, -90], [-7, -90]], C.lm, C.ink, 2.5); x.restore(); };

// ---------------------------------------------------------------- 1 copy: trace the master's section, word by word
const TAKES = [{ step: 1, d: 1.05, h: 2.8, z: 1.5, off: 1.1, stair: 0 }, { step: 20, d: 0.8, h: 2.12, z: 2.36, off: 0.25, stair: 1 }, { step: QW.loss.length, d: 0.6, h: 1.95, z: 2.2, off: 0, stair: 1 }];
const SPOKEN = [['shelf', 'door', 'bed'], ['0.60', '1.05', '0.80'], ['1.95', '2.80', '2.12'], ['deck', 'wall', 'desk'], ['2.20', '1.50', '2.36'], ['stair', 'sofa', 'end']];
function f1(x, u) {
  const T0 = 1, LEN = 4.1, WD = 0.48, r = cl(Math.floor((u - T0) / LEN), 0, 2), v = u - T0 - r * LEN, g = TAKES[r], n = cl(Math.floor(v / WD), 0, 6), M = Q.proposals[2].proposal.mezzanine, s = 72, ox = 57, oy = 792, sure = (k) => Math.exp(-QW.loss[k - 1]), at = (a, b) => [ox + a * s, oy - b * s];
  // the precedent
  fade(x, P(u, 0, 0.5), () => { boxed(x, 0, 356, 690, 484, '#fff', 5); txt(x, 'the master’s section', 24, 388, 25, C.ink); });
  x.save(); x.globalAlpha = 0.42 * P(u, 0.2, 0.8); section(x, ox, oy, s, 1, 6); for (const q of ['left', 'right']) builtIn(x, ox, oy, s, q, 1, 0.6, 1.95, C.b, 3); deckAt(x, ox, oy, s, M.x0, M.x1, M.deckHeight, C.o, 3); stairs(x, ox, oy, s, M, 1, 4); x.restore();
  // a fresh sheet of tracing paper for every round
  if (v > -0.4) { const e = P(v, -0.4, 0.1), gone = r < 2 ? P(v, 3.75, 4.05) : 0; x.save(); x.beginPath(); x.rect(3, 412, 684, 425); x.clip(); x.translate((1 - e) * 700 - gone * 700, 0); x.fillStyle = '#f4d9bf55'; x.strokeStyle = C.o; x.lineWidth = 3; x.beginPath(); x.rect(16, 418, 656, 406); x.fill(); x.stroke();
    const right = (a, b) => Math.abs(a - b) < 0.02, W = (k) => cl((v - k * WD) / (WD * 0.8)), pen = r === 2 ? C.ink : C.m, back = g.h > R.knee + TAN * (OUT + g.d) ? OUT : Math.max(OUT, (g.h - R.knee) / TAN); let tip = null;
    const go = (pts, e, ok) => { if (e <= 0) return; trace(x, pts.map((q) => at(...q)), e, ok ? C.ink : pen, 7); const c = along(pts, e); if (e < 1) tip = at(...c); };
    go([[OUT, 0.02], [OUT + 0.3, 0.02]], W(0), true); go([[OUT + 0.3, 0.02], [OUT + g.d, 0.02]], W(1), right(g.d, 0.6)); go([[OUT + g.d, 0.02], [OUT + g.d, g.h], [back, g.h]], W(2), right(g.h, 1.95));
    go([[M.x0 + g.off, g.z], [M.x0 + g.off + 0.5, g.z]], W(3), right(g.z, 2.2)); go([[M.x0 + g.off + 0.5, g.z], [M.x1 + g.off, g.z], [M.x1 + g.off, g.z - 0.2], [M.x0 + g.off, g.z - 0.2], [M.x0 + g.off, g.z]], W(4), right(g.z, 2.2));
    if (W(5) > 0) { if (g.stair) { stairs(x, ox, oy, s, { x1: M.x1 + g.off, deckHeight: g.z }, W(5), 6, right(g.z, 2.2) ? C.ink : pen); if (W(5) < 1) tip = at(M.x1 + g.off + 1.22 * (1 - W(5)), g.z * W(5)); } else fade(x, W(5), () => txt(x, '?', ox + 6.7 * s, oy - 1 * s, 92, C.m, 'center')); }
    if (tip) pencil(x, tip[0], tip[1], C.b); x.restore(); }
  // the words so far, and the next one
  const X = 752, cw = 150; fade(x, P(u, 0.6, 1.1), () => { txt(x, 'the next word?', X, 388, 25, C.ink); SPOKEN.forEach(([w], i) => { const px = X + (i % 3) * (cw + 12), py = 412 + Math.floor(i / 3) * 62, now = i === n && v >= 0, done = i < n; chip(x, done || now ? w : '…', px, py, cw, 50, now ? C.b : done ? C.lo : '#fff', now ? '#fff' : done ? C.ink : INK2, 25, done || now ? C.ink : C.line); }); });
  // how likely the AI finds each answer
  const w0 = SPOKEN[Math.min(5, n)], p = sure(g.step), share = [p, (1 - p) * 0.6, (1 - p) * 0.4], base = 794, grow = v < 0 ? 0 : P(v - Math.min(5, n) * WD, 0, 0.2); fade(x, P(u, 1, 1.5), () => {
    w0.forEach((w, i) => { const H = share[i] * 190 * grow, px = X + i * (cw + 12) + 25; boxed(x, px, base - H, 100, Math.max(2, H), i ? '#c3c8d0' : C.b, 4); txt(x, w, px + 50, base + 24, 24, i ? INK2 : C.ink, 'center'); }); trace(x, [[X, base], [X + 474, base]], 1, C.ink, 5);
    txt(x, `${Math.round(p * 100)} %`, X + 75, base - p * 190 - 26, 42, C.b, 'center'); txt(x, 'sure of the right word', X + 474, 568, 22, C.mute, 'right', 700); });
  // the surprise goes down: the real run
  const cx = 1310, cw2 = 400, cy = 794, N = QW.loss.length, fx2 = (k) => cx + ((k - 1) / (N - 1)) * cw2, fy = (l) => cy - (l / 1.25) * 360, prev = r ? TAKES[r - 1].step : 1, now = v < 0 ? 1 : mix(prev, g.step, P(v, 0.2, 2.6)); fade(x, P(u, 1, 1.5), () => {
    txt(x, 'the surprise', cx - 10, 388, 25, C.m); txt(x, 'Qwen, our own run', cx + cw2 + 10, 388, 19, C.mute, 'right', 700); trace(x, [[cx - 10, 420], [cx - 10, cy], [cx + cw2 + 10, cy]], 1, C.ink, 5); const pts = QW.loss.map((l, i) => [fx2(i + 1), fy(l)]), f = Math.floor(now), q = [fx2(now), mix(pts[f - 1][1], (pts[f] || pts[f - 1])[1], now - f)];
    poly(x, [[cx - 8, cy - 3], ...pts.slice(0, f), q, [q[0], cy - 3]], C.lm, null); trace(x, [...pts.slice(0, f), q], 1, C.m, 6); dot(x, q[0], q[1], 13, C.m, 4); txt(x, QW.loss[f - 1].toFixed(2), cl(q[0] + 66, cx + 74, cx + cw2 - 40), q[1] - (f > 110 ? 38 : 26), 30, C.m, 'center'); txt(x, `step ${f}`, cl(q[0], cx + 40, cx + cw2 - 50), cy + 24, 22, C.mute, 'center', 700); });
}

// ---------------------------------------------------------------- 2 compare: four sketches on the wall and their average
const PT = Q.proposals.map((p) => p.reward), MU = PT.reduce((a, b) => a + b, 0) / 4, SD = Math.sqrt(PT.reduce((a, b) => a + (b - MU) ** 2, 0) / 3), ADV = PT.map((r) => (r - MU) / SD), signed = (v, d) => `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`;
function f2(x, u) {
  const y0 = 552, step = 118, raw = 150, hang = P(u, 5, 6.4), st = P(u, 7.2, 8.4), bw = 300, bh = 196, cx = (i) => 400 + i * 378;
  trace(x, [[150, y0], [1720, y0]], P(u, 3.3, 4.6), C.o, 8); // the average, a string across the wall
  fade(x, P(u, 3.8, 4.4), () => { tag(x, (MU * P(u, 3.6, 4.6)).toFixed(2), 74, y0, C.o, 34); txt(x, 'average', 74, y0 + 52, 23, C.o, 'center'); });
  // one step of the ladder = the spread of the four
  fade(x, st, () => { for (const k of [-1, 1]) { const y = y0 - k * step * mix(raw * SD / step, 1, st); trace(x, [[158, y], [206, y]], 1, INK2, 5); } trace(x, [[182, y0 - step], [182, y0 + step]], 1, INK2, 5); txt(x, '1 step', 74, y0 - step, 23, INK2, 'center'); txt(x, `= ${SD.toFixed(2)}`, 74, y0 - step + 28, 21, INK2, 'center', 700); });
  PT.forEach((r, i) => {
    const e = P(u, 0.3 + i * 0.22, 0.9 + i * 0.22); if (e <= 0) return; const dy = mix((r - MU) * raw, ADV[i] * step, st) * hang, good = ADV[i] > 0, py = y0 - dy - (1 - bounce(e)) * 330 * (e < 1 ? 1 : 0), sway = 0.035 * Math.sin(u * 2.1 + i * 1.7) * (0.35 + Math.exp(-Math.max(0, u - 1.2) * 0.6)) + (hang > 0 && hang < 1 ? 0.03 * Math.sin(u * 14 + i) : 0), c = u > 8.8 ? (good ? C.b : C.m) : C.ink;
    x.save(); x.globalAlpha *= cl(e * 2); x.translate(cx(i), py - bh / 2); x.rotate(sway); x.fillStyle = '#00000018'; x.fillRect(-bw / 2 + 9, 11, bw, bh); poly(x, [[-bw / 2, 0], [bw / 2, 0], [bw / 2, bh], [-bw / 2, bh]], '#fff', c, u > 8.8 ? 8 : 5);
    const s = 27; scheme(x, -4 * s, bh - 42, s, i, 3.5); txt(x, KIND[i].say, 0, bh - 19, 22, i === 2 ? C.b : C.m, 'center'); dot(x, 0, 3, 10, C.o, 3.5); x.restore();
    tag(x, (r * P(u, 1.7 + i * 0.2, 2.5 + i * 0.2)).toFixed(2), cx(i) + bw / 2 - 18, py - bh / 2 + 22, C.ink, 29, P(u, 1.6 + i * 0.2, 2 + i * 0.2));
    // the distance to the line, first in points, then in steps
    if (hang > 0.5) fade(x, P(hang, 0.5, 1), () => { const ax = cx(i) - bw / 2 - 22, ey = y0 - dy; if (Math.abs(dy) > 8) arrow(x, [ax, y0], [ax, ey], good ? C.b : C.m, 8); const val = st > 0.5 ? signed(ADV[i], 1) : signed(r - MU, 2); txt(x, val, cx(i) + (good ? 0 : 0), good ? py + bh / 2 + 34 : py - bh / 2 - 34, u > 8.8 ? 46 : 32, good ? C.b : C.m, 'center'); });
  });
}

// ---------------------------------------------------------------- 3 push: the good ones get likelier, in small steps
const ODDS = [[0.25, 0.25, 0.25, 0.25]]; for (let n = 1; n <= 24; n++) { const q = ODDS[n - 1].map((p, i) => p * (1 + 0.2 * cl(ADV[i], -1, 1))), a = q.reduce((b, c) => b + c, 0); ODDS.push(q.map((v) => v / a)); } // our illustration: every round at most 20 % up or down, as in the paper's clipping
const odds = (n) => { const a = Math.floor(n), b = Math.min(24, a + 1); return ODDS[a].map((p, i) => mix(p, ODDS[b][i], n - a)); };
const DEAL = [0, 8, 24].map((n) => { const p = ODDS[n].map((v) => v * 16), c = p.map(Math.floor); while (c.reduce((a, b) => a + b, 0) < 16) { const k = p.map((v, i) => v - c[i]); c[k.indexOf(Math.max(...k))]++; } const all = c.flatMap((m, i) => Array(m).fill(i)); return all.map((_, i) => all[(i * 7 + 3) % 16]); });
function f3(x, u) {
  const n = u < 6.2 ? 8 * P(u, 3.2, 5.6) : mix(8, 24, P(u, 6.8, 9.2)), p = odds(n), was = ODDS[u < 6.8 ? 0 : 8], push = (u > 3.2 && u < 5.6) || (u > 6.8 && u < 9.2), WX = 205, WY = 592, WR = 168, order = [2, 3, 0, 1];
  // the wheel: which idea comes next?
  fade(x, P(u, 0, 0.6), () => { head(x, 'the AI’s habit', WX, 374); x.save(); x.translate(WX, WY); const turn = u * 1.1 + 2.2 * Math.sin(u * 0.8); let a = turn; order.forEach((i) => { const b = a + p[i] * Math.PI * 2; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, WR * bounce(P(u, 0.1, 0.8)), a, b); x.closePath(); x.fillStyle = KIND[i].c; x.fill(); x.strokeStyle = C.ink; x.lineWidth = 5; x.lineJoin = 'round'; x.stroke(); a = b; }); dot(x, 0, 0, 20, '#fff', 5); x.restore(); poly(x, [[WX - 18, WY - WR - 32], [WX + 18, WY - WR - 32], [WX, WY - WR + 12]], C.ink, null); txt(x, `round ${Math.round(n)}`, WX, 796, 28, C.ink, 'center'); txt(x, 'small steps: 20 % at most', WX, 828, 20, C.mute, 'center', 700); });
  // chance before and now, and the push from the pin-up
  const X = 450, bx = X + 150, full = 270; fade(x, P(u, 0.5, 1.1), () => { head(x, 'chance before and now', X + 290, 374);
    order.forEach((i, j) => { const y = 404 + j * 110, good = ADV[i] > 0, hit = push ? 5 * Math.sin(u * 13) : 0; scheme(x, X, y + 84, 15.5, i, 2.5, { quiet: true }); boxed(x, bx, y + 26, Math.max(3, p[i] * full), 52, KIND[i].c, 4); x.setLineDash([9, 7]); x.strokeStyle = C.ink; x.lineWidth = 3.5; x.strokeRect(bx, y + 18, was[i] * full, 68); x.setLineDash([]);
      txt(x, `${p[i] < 0.005 ? 0 : Math.round(p[i] * 100)} %`, bx + Math.max(p[i], was[i]) * full + 14, y + 53, 30, C.ink); const z = P(u, 3.2 + j * 0.12, 3.6 + j * 0.12); if (z > 0) { const H = (18 + 26 * Math.min(1, Math.abs(ADV[i]))) * z, ax = bx + full + 98, c = y + 52 + (good ? -hit : hit); arrow(x, [ax, c + (good ? H : -H)], [ax, c - (good ? H : -H)], good ? C.b : C.m, 11); fade(x, z, () => txt(x, signed(ADV[i], 1), ax + 24, y + 53, 24, good ? C.b : C.m)); } }); });
  // the next sixteen sketches
  const gx = 1096, cw = 157, ch = 98, when = [0.9, 5.5, 9.1]; fade(x, P(u, 0.7, 1.2), () => head(x, 'the next 16 sketches', gx + 2 * cw, 374));
  for (let q = 0; q < 16; q++) { const k = when.filter((w) => u >= w + q * 0.05).length - 1; if (k < 0) continue; const e = cl((u - when[k] - q * 0.05) / 0.3), i = e < 0.5 && k > 0 ? DEAL[k - 1][q] : DEAL[k][q], px = gx + (q % 4) * cw, py = 398 + Math.floor(q / 4) * ch, f = k === 0 ? bounce(e) : Math.abs(1 - 2 * e) || 0.02; x.save(); x.translate(px + cw / 2 - 5, py + ch / 2); x.scale(Math.max(0.02, f), k === 0 ? Math.max(0.02, f) : 1); poly(x, [[-71, -44], [71, -44], [71, 44], [-71, 44]], i === 2 ? C.lb : '#fff', KIND[i].c, 5); scheme(x, -4 * 14.5, 36, 14.5, i, 2.4, { quiet: true }); x.restore(); }
  fade(x, P(u, 10.2, 10.8), () => { const m = P(u, 10.4, 11.6); txt(x, 'small model, rules kept', gx, 820, 22, C.mute, 'left', 700); txt(x, `${K.test[0]} → ${mix(K.test[0], K.test[1], m).toFixed(1)} %`, gx + 4 * cw - 10, 820, 28, C.b, 'right'); });
}

// ---------------------------------------------------------------- 4 the judge: a gate, then five fifths
const PARTS = [{ k: 't1', name: 'storage', c: C.b, v: 0.999, w: 0.999 }, { k: 't2', name: 'mezzanine', c: C.o, v: 0, w: 1 }, { k: 't3', name: 'wishes', c: C.b, v: 1, w: 1 }, { k: 't4', name: 'Neufert', c: C.m, v: 0.92, w: 1 }, { k: 't5', name: 'low zone', c: C.b, v: 1, w: 1 }]; // rewardCreative() for the proposal without stairs, and with them
function f4(x, u) {
  const s = 82, ox = 62, oy = 806, first = u < 4.5, i = first ? 1 : 0, fix = P(u, 10.9, 12), M = Q.proposals[2].proposal.mezzanine, at = (a, b) => [ox + a * s, oy - b * s], lit = (k) => { const a = 5 + k * 0.9; return u > a && u < a + 0.95 ? P(u, a, a + 0.25) * (1 - P(u, a + 0.75, a + 0.95)) : 0; };
  const hid = first ? 1 - P(u, 4.2, 4.5) : P(u, 4.5, 4.8);
  fade(x, hid, () => { scheme(x, ox, oy, s, i, 7, { u: first ? P(u, 0, 0.9) : 1, real: true, stair: fix, quiet: first || u > 10.8 }); });
  if (first) { // can it be built? a line scans the section, the loupe finds four centimetres
    const sc = P(u, 0.9, 2), px = ox + mix(R.width + 0.5, 0.9, sc) * s; if (sc > 0) fade(x, 1 - P(u, 2, 2.4), () => { trace(x, [[px, 372], [px, oy + 12]], 1, C.m, 6); dot(x, px, 372, 10, C.m, 3); });
    const z = P(u, 1.9, 2.5); if (z > 0) { const lx = 190, ly = 452, r = 92 * bounce(z), k = 9, c = [OUT + 0.6, 1.975]; trace(x, [at(...c), [lx - 10, ly + 84]], z, C.m, 5); dot(x, ...at(...c), 9, C.m, 3); x.save(); x.beginPath(); x.arc(lx, ly, r, 0, 7); x.fillStyle = '#fff'; x.fill(); x.clip(); const S = s * k, qx = lx - c[0] * S, qy = ly + c[1] * S; poly(x, [[OUT, 0], [OUT + 0.6, 0], [OUT + 0.6, 2], [OUT, 2]].map(([a, b]) => [qx + a * S, qy - b * S]), C.lm, C.m, 7); trace(x, [[0, 1], [2, 3]].map(([a, b]) => [qx + a * S, qy - b * S]), 1, C.ink, 13); x.restore(); x.strokeStyle = C.ink; x.lineWidth = 8; x.beginPath(); x.arc(lx, ly, r, 0, 7); x.stroke(); fade(x, P(u, 2.4, 2.8), () => txt(x, 'the shelf is 4 cm too tall for the slope', 840, 462, 25, C.m)); }
  } else {
    const l0 = lit(0), l1 = Math.max(lit(1), u > 10.9 && u < 12.4 ? 0.8 : 0), l3 = lit(3), l4 = lit(4);
    if (l0) for (const q of ['left', 'right']) { const a = q === 'left' ? OUT + 0.3 : R.width - OUT - 0.3; x.save(); x.globalAlpha = l0; x.strokeStyle = C.b; x.lineWidth = 8; x.beginPath(); x.arc(...at(a, 1), 95 + 8 * Math.sin(u * 10), 0, 7); x.stroke(); x.restore(); }
    if (u > 5.9) { const [a, b] = at(4, M.deckHeight); if (fix > 0.9) person(x, a - 60, b - 14, 1.7 * s * 0.9, 0, C.ink, 'lie', -1); if (l1) { x.save(); x.globalAlpha = l1; x.strokeStyle = fix ? C.b : C.m; x.lineWidth = 8; x.beginPath(); x.ellipse(...at(5.7, 1.15), 70 + 6 * Math.sin(u * 10), 122, 0, 0, 7); x.stroke(); x.restore(); } }
    if (l3) fade(x, l3, () => { person(x, ...at(3.6, 0), 1.75 * s, 0); trace(x, [at(4.4, 0.04), at(4.4, 1.98)], 1, C.m, 5); txt(x, '2.00', ox + 4.52 * s, oy - 1 * s, 26, C.m); });
    if (l4) fade(x, l4, () => { for (const q of [0, 1]) { x.save(); x.beginPath(); [[0, 0], [0, R.knee], [1, 2], [1, 0]].forEach(([a, b], j) => { const z = at(q ? R.width - a : a, b); j ? x.lineTo(...z) : x.moveTo(...z); }); x.closePath(); x.clip(); x.fillStyle = C.b + '55'; x.fillRect(0, 300, 900, 600); x.restore(); } trace(x, [at(0.95, 2), at(R.width - 0.95, 2)], 1, C.b, 4, [12, 10]); txt(x, 'under 2 m', ox + 4 * s, oy - 2.45 * s, 24, C.b, 'center'); });
  }
  // the gate
  const G1 = 840, ok = P(u, 4.7, 5); fade(x, P(u, 0.6, 1), () => { chip(x, 'can it be built?', G1, 362, 330, 56, '#fff', C.ink, 26); const z = first ? P(u, 2.7, 3) : ok; if (z > 0) { tag(x, first ? 'no' : 'yes', G1 + 392, 390, first ? C.m : C.b, 30, z); } });
  if (first) { const z = P(u, 3, 3.4); if (z > 0) { x.save(); x.translate(1280, 620); x.rotate(-0.1); x.scale(mix(2.4, 1, z), mix(2.4, 1, z)); x.globalAlpha = z; x.strokeStyle = C.m; x.lineWidth = 12; x.strokeRect(-190, -110, 380, 220); txt(x, '0', -96, 6, 190, C.m, 'center'); txt(x, 'points', 70, 10, 46, C.m, 'center'); x.restore(); } return; }
  // five glasses, one fifth each, and the bar of all points
  const gw = 148, gap = 30, gy = 654, gh = 160, level = (q, k) => mix(q.v * P(u, 5.1 + k * 0.9, 5.7 + k * 0.9), q.w, u > 10.9 ? P(u, 11.4, 12.2) : 0); let sum = 0;
  fade(x, P(u, 4.7, 5.2), () => { PARTS.forEach((q, k) => { const px = G1 + k * (gw + gap), v = level(q, k), seen = P(u, 5 + k * 0.9, 5.4 + k * 0.9); sum += v / 5; x.fillStyle = '#f4f5f7'; x.fillRect(px, gy - gh, gw, gh); const H = v * gh; x.fillStyle = q.c; x.beginPath(); x.moveTo(px, gy); x.lineTo(px, gy - H); for (let a = 0; a <= 8; a++) x.lineTo(px + (gw * a) / 8, gy - H + (H > 3 && H < gh * 0.99 ? 4 * Math.sin(a * 0.9 + u * 4) : 0)); x.lineTo(px + gw, gy); x.closePath(); x.fill(); x.strokeStyle = lit(k) ? q.c : C.ink; x.lineWidth = lit(k) ? 9 : 5; x.strokeRect(px, gy - gh, gw, gh); txt(x, q.name, px + gw / 2, gy + 26, 24, seen ? C.ink : INK2, 'center');
      fade(x, seen, () => { const full = v > 0.6; txt(x, k === 1 && v < 0.5 ? 'no stairs' : `${Math.round(v * 100)} %`, px + gw / 2, gy - gh / 2, k === 1 && v < 0.5 ? 24 : 34, full ? '#fff' : k === 1 ? C.m : C.ink, 'center'); }); });
    const bx = G1, bw = 5 * gw + 4 * gap, by = 734; x.fillStyle = '#f4f5f7'; x.fillRect(bx, by, bw, 62); let a = bx; const pour = P(u, 9.6, 10.4); PARTS.forEach((q, k) => { const v = (level(q, k) / 5) * bw * pour; if (v > 0.5) { x.fillStyle = q.c; x.fillRect(a, by, v, 62); x.strokeStyle = C.ink; x.lineWidth = 3; x.strokeRect(a, by, v, 62); } a += v; }); x.strokeStyle = C.ink; x.lineWidth = 5; x.strokeRect(bx, by, bw, 62); for (let k = 1; k < 5; k++) trace(x, [[bx + (bw * k) / 5, by + 62], [bx + (bw * k) / 5, by + 74]], 1, C.ink, 4); if (pour > 0) fade(x, pour, () => txt(x, `R = ${(sum * pour).toFixed(2)}`, bx + bw, 391, 56, u > 12.2 ? C.b : C.ink, 'right')); txt(x, '0', bx, by + 92, 20, C.mute, 'center', 700); txt(x, '1', bx + bw, by + 92, 20, C.mute, 'center', 700); });
  fade(x, P(u, 10.9, 11.3) * (1 - P(u, 15.4, 15.9)), () => tag(x, '+ stairs', ox + 6.1 * s, oy - 2.75 * s, C.b, 28, P(u, 10.9, 11.3)));
}

// ---------------------------------------------------------------- 5 the sum of the rooms against the floor
const FLAT = (() => { const S = D.scene, w = S.w, d = S.d, rooms = S.rooms.map((r) => { const [a, b, c, e] = r.rect, q = [a < 0.01 ? OUT : a + 0.06, b < 0.01 ? OUT : b + 0.06, c > w - 0.01 ? w - OUT : c - 0.06, e > d - 0.01 ? d - OUT : e - 0.06]; return { type: r.type, q, m2: (q[2] - q[0]) * (q[3] - q[1]) }; }).sort((a, b) => b.m2 - a.m2); return { w, d, all: w * d, rooms, net: rooms.reduce((a, r) => a + r.m2, 0) }; })();
function f5(x, u) {
  const s = 43, ox = 20, oy = 398, m = 10.1, X = 520, by = 560, bh = 96, gone = P(u, 7.4, 8), back = P(u, 10.2, 10.8), miss = gone * (1 - back), A = FLAT.all;
  fade(x, P(u, 0, 0.5), () => { txt(x, 'the plan', ox, 374, 25, C.ink); x.fillStyle = C.ink; x.fillRect(ox, oy, FLAT.w * s, FLAT.d * s); });
  // the floor with its walls, and a quarter either way
  const band = P(u, 5, 5.6); fade(x, band, () => { x.fillStyle = C.lb + '99'; x.fillRect(X + 0.75 * A * m, by - 66, 0.5 * A * m, bh + 100); for (const e of [0.75, 1.25]) { trace(x, [[X + e * A * m, by - 66], [X + e * A * m, by + bh + 34]], 1, C.b, 5, [12, 9]); } txt(x, '−25 %', X + 0.75 * A * m, by + bh + 54, 23, C.b, 'center'); txt(x, '+25 %', X + 1.25 * A * m, by + bh + 54, 23, C.b, 'center'); });
  const fl = P(u, 0.8, 1.6); fade(x, fl, () => { boxed(x, X, 398, A * m * fl, 66, C.o, 5); txt(x, `floor ${Math.round(A)} m²`, X + 24, 432, 30, '#fff'); trace(x, [[X + A * m, 398], [X + A * m, by + bh + 34]], P(u, 1.4, 2), C.o, 6); });
  // every room flies from the plan into the schedule
  let a = X, sum = 0; FLAT.rooms.forEach((r, i) => {
    const e = P(u, 1.9 + i * 0.36, 2.7 + i * 0.36), [x0, y0, x1, y1] = r.q, from = [ox + x0 * s, oy + y0 * s, (x1 - x0) * s, (y1 - y0) * s], w = r.m2 * m, out = i === 0 ? miss : 0, name = NAME[r.type] || r.type;
    x.fillStyle = e > 0 ? '#fff' : ROOM[r.type]; x.fillRect(...from); if (out > 0) { x.fillStyle = C.lm; x.globalAlpha = out; x.fillRect(...from); x.globalAlpha = 1; txt(x, '?', from[0] + from[2] / 2, from[1] + from[3] / 2, 96, C.m, 'center'); } else if (e > 0) { x.fillStyle = ROOM[r.type] + '55'; x.fillRect(...from); }
    if (u > 0.4 && from[2] > 60 && from[3] > 40 && out < 0.5) fade(x, P(u, 0.4, 0.9), () => txt(x, name, from[0] + from[2] / 2, from[1] + from[3] / 2, from[2] > 100 ? 21 : 17, C.ink, 'center'));
    if (e > 0) { const arc = Math.sin(e * Math.PI) * 46, q = [mix(from[0], a, e), mix(from[1], by, e) - arc + out * 150, mix(from[2], w, e), mix(from[3], bh, e)]; x.save(); x.globalAlpha = 1 - out; boxed(x, ...q, ROOM[r.type], 4); if (w > 45) txt(x, r.m2.toFixed(w > 85 ? 1 : 0), q[0] + q[2] / 2, q[1] + q[3] / 2, w > 85 ? 25 : 21, C.ink, 'center'); x.restore(); a += w * e * (1 - out); sum += r.m2 * e * (1 - out); } });
  // what is missing: walls, or a whole room
  const off = (sum - A) / A, good = Math.abs(off) <= 0.25; if (u > 5) fade(x, P(u, 5, 5.5), () => { const g0 = a + 3, g1 = X + A * m - 4; x.save(); x.beginPath(); x.rect(g0, by, Math.max(0, g1 - g0), bh); x.clip(); x.strokeStyle = good ? C.mute : C.m; x.lineWidth = 3; for (let q = g0 - bh; q < g1; q += 16) { x.beginPath(); x.moveTo(q, by + bh); x.lineTo(q + bh, by); x.stroke(); } x.restore(); const mid = (g0 + g1) / 2; txt(x, good ? 'walls' : 'a room is missing', mid, good ? by - 28 : by - 80, 24, good ? C.mute : C.m, 'center'); });
  if (u > 2) fade(x, P(u, 2, 2.5), () => txt(x, `rooms ${sum.toFixed(0)} m²`, X, by + bh + 54, 30, C.ink));
  const sure = u < 7.4 ? P(u, 5.8, 6.2) : u < 10.2 ? P(u, 8.2, 8.6) : P(u, 10.8, 11.1); if (sure > 0 && u > 5.8) { tag(x, `${off > 0 ? '+' : '−'}${Math.abs(off * 100).toFixed(0)} %`, X + A * m * 1.25 + 96, by + 22, good ? C.b : C.m, 36, sure); fade(x, sure, () => txt(x, good ? 'fine' : 'check it', X + A * m * 1.25 + 96, by + 80, 30, good ? C.b : C.m, 'center')); }
  // the same test on the whole database
  fade(x, P(u, 10.6, 11.2), () => { const nx = 100, d = 8.7; for (let i = 0; i < 1000; i++) { const px = X + (i % nx) * d, py = 758 + Math.floor(i / nx) * d, red = [37, 118, 163, 241, 309, 377, 452, 518, 590, 664, 731, 829, 946].includes(i), q = cl((u - 10.7) * 900 - i, 0, 1); if (!q) continue; x.fillStyle = red ? C.m : '#b9c9e4'; red ? x.fillRect(px - 1.5, py - 1.5, d, d) : x.fillRect(px, py, d - 2.6, d - 2.6); } txt(x, '98.7 %', X + nx * d + 34, 782, 46, C.b); txt(x, 'of 17,000 plans pass', X + nx * d + 34, 824, 22, C.mute, 'left', 700); });
}

// ---------------------------------------------------------------- the slide
const PICS = [f1, f2, f3, f4, f5];
function a6(x, t, w, h) {
  if (t < FX.last - 0.02) Object.assign(FX, { k: 0, at: 0, held: false }); FX.last = t;
  let u = t - FX.at; while (u >= FILM[FX.k].len) { FX.at += FILM[FX.k].len; if (!FX.held && FX.k < 4) FX.k++; u = t - FX.at; } FX.u = u; const k = FX.k, q = FILM[k];
  // the tabs and the formulas are HTML, so they stay sharp and selectable
  document.querySelectorAll('#a6 .ft').forEach((e, i) => { e.classList.toggle('on', i === k); e.lastElementChild.style.width = `${i < k ? 100 : i === k ? (100 * u) / q.len : 0}%`; });
  const box = x.canvas.getBoundingClientRect(), z = box.width / w; document.querySelectorAll('#a6 .fm').forEach((e, i) => { e.style.opacity = i === k ? P(u, 0.05, 0.45) : 0; });
  boxed(x, 3, 79, 1724, 246, '#fff', 5, q.color);
  const e = P(u, 0, 0.5); trace(x, [[1168, 104], [1168, 300]], e, C.line, 4); fade(x, e, () => { txt(x, q.title, 1200, 134, 42, q.color); q.say.forEach((l, i) => txt(x, l, 1200, 190 + i * 33, 22.5, C.ink, 'left', 700)); txt(x, q.from, 1200, 292, 19, C.mute, 'left', 700); });
  // the part that acts now is marked, with its meaning next to it
  WORDS[k].forEach(([cls, say, side, dx, color, from, ...on]) => {
    const el = document.querySelector(`#a6 .fm[data-k="${k}"] .${cls}`); if (!el || u < from) return; const r = el.getBoundingClientRect(), L = (r.left - box.left) / z, T1 = (r.top - box.top) / z, W1 = r.width / z, H1 = r.height / z, mid = L + W1 / 2, now = Math.max(0, ...on.map(([a, b]) => Math.min(P(u, a, a + 0.25), 1 - P(u, b - 0.25, b)))), g = P(u, from, from + 0.4);
    x.save(); x.globalAlpha = g * mix(0.14, 0.38, now); x.fillStyle = color === C.ink ? INK2 : color; x.fillRect(L - 6, T1 - 3, (W1 + 12) * g, H1 + 6); x.restore();
    const y0 = side < 0 ? T1 - 7 : T1 + H1 + 7, y1 = side < 0 ? 112 : 294; trace(x, [[mid, y0], [mid + dx * 0.8, y1 - side * 18]], g, color, 4); fade(x, g, () => txt(x, say, mid + dx, y1, now > 0.5 ? 25 : 23, color, 'center')); });
  x.save(); PICS[k](x, u); x.restore();
}
{ // the presenter takes over
  const here = () => slides[cur]?.id === 'a6', stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  addEventListener('keydown', (e) => { if (!here() || e.ctrlKey || e.metaKey || e.altKey) return; if (/^[1-5]$/.test(e.key)) { stop(e); FX.jump(+e.key - 1); } else if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key) && FX.k < 4) { stop(e); FX.jump(FX.k + 1); } else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key) && FX.k > 0) { stop(e); FX.jump(FX.k - 1); } }, true);
  addEventListener('click', (e) => { if (!here() || !stage.contains(e.target) || e.target.closest('#dots, #timer')) return; const tab = e.target.closest('.ft'); if (tab) { stop(e); return FX.jump(+tab.dataset.k); } const r = stage.getBoundingClientRect(), back = e.clientX - r.left < r.width * 0.2; if (back ? FX.k > 0 : FX.k < 4) { stop(e); FX.jump(FX.k + (back ? -1 : 1)); } }, true);
}

// ---------------------------------------------------------------- a10 our Qwen, trained: what the two stages changed. QR = qwen_result.json, QW = the whole stage-1 curve
const ROWS10 = [['team’s Qwen 27B, not trained', 'team', C.m], ['our Qwen 7B, as downloaded', 'before', INK2], ['after stage 1: copy', 'stage1', '#7f9fce'], ['after stage 2: red pen', 'stage2', C.b]];
const COLS10 = [['can be built', 'buildable'], ['keeps every Neufert rule', 'allRules'], ['usable mezzanine, if asked', 'usable']];
function a10(x, t, w, h) {
  const S = QR.same60, X0 = [470, 900, 1330], CW = 320, y0 = 116, RH = 72, BH = 46, pc = (v) => `${Math.round(v * 100)} %`;
  // what each answer is worth, on the roofs the team's Qwen was also asked about
  fade(x, P(t, 0, 0.5), () => { txt(x, `the same ${S.roofs} attics, never seen in training, one correction round`, 0, 30, 25, C.ink); COLS10.forEach(([n], j) => txt(x, n, X0[j], 80, 23, C.mute, 'left', 700)); });
  ROWS10.forEach(([label, k, color], i) => {
    const t0 = 0.5 + i * 1.0, u = P(t, t0, t0 + 0.9), y = y0 + i * RH; if (t < t0) return;
    fade(x, P(t, t0, t0 + 0.3), () => txt(x, label, 440, y + BH / 2, 25, C.ink, 'right'));
    COLS10.forEach(([, m], j) => { const v = S[k][m] * u, L = Math.max(4, v * CW), inside = S[k][m] >= 0.3; boxed(x, X0[j], y, L, BH, color, 3.5); fade(x, P(t, t0 + 0.3, t0 + 0.8), () => txt(x, pc(v), inside ? X0[j] + L - 14 : X0[j] + L + 14, y + BH / 2 + 1, 27, inside ? '#fff' : color === INK2 ? C.mute : color, inside ? 'right' : 'left')); });
  });
  // the small model of slide 7, as a dashed line: it scores 100 %, but it was made for this task alone
  const ly = y0 + 3 * RH + BH; fade(x, P(t, 4.6, 5.2), () => { X0.forEach((px) => trace(x, [[px + CW, y0 - 14], [px + CW, ly + 10]], 1, C.ink, 3, [8, 8])); txt(x, `dashed: our small model (5.1 M weights), ${pc(S.small.allRules)} on all three, but it knows only this task`, X0[0], ly + 38, 21, C.mute, 'left', 700); });

  // three panels: the two stages, and stage 2 against stage 1 roof by roof
  const by = 440, bh = 400, bw = 556, bx = [0, 590, 1180], cx0 = 44, cw = 466, top = by + 104, bot = by + 318;
  const panel = (i, t0, title, sub, foot) => { const u = P(t, t0, t0 + 0.5); if (u <= 0) return 0; fade(x, u, () => { boxed(x, bx[i], by, bw, bh, '#fff', 5); txt(x, title, bx[i] + 24, by + 36, 25, C.ink); txt(x, sub, bx[i] + 24, by + 70, 20, C.mute, 'left', 700); txt(x, foot, bx[i] + 24, by + bh - 30, 20, C.mute, 'left', 700); }); return u; };
  // stage 1: the surprise falls while it copies the engine
  if (panel(0, 5.2, 'stage 1 · copy the engine', `${en(QR.stage1.examples)} examples, ${QR.stage1.hours} h on the GX10`, 'the surprise falls: it learns the form')) {
    const N = QW.loss.length, X = (k) => bx[0] + cx0 + (k / (N - 1)) * cw, Y = (l) => bot - (l / 1.2) * (bot - top), e = P(t, 5.6, 7.6), n = Math.max(2, Math.round(e * N)), pts = QW.loss.slice(0, n).map((l, k) => [X(k), Y(l)]);
    trace(x, [[bx[0] + cx0, top - 6], [bx[0] + cx0, bot], [bx[0] + cx0 + cw, bot]], 1, C.ink, 4);
    poly(x, [[X(0), bot], ...pts, [pts.at(-1)[0], bot]], C.lm, null); trace(x, pts, 1, C.m, 4);
    txt(x, QW.loss[0].toFixed(2), X(0) + 14, Y(QW.loss[0]) - 4, 24, C.m); fade(x, P(t, 7.4, 7.9), () => { txt(x, QW.loss[N - 1].toFixed(2), X(N - 1), Y(QW.loss[N - 1]) - 26, 24, C.m, 'right'); txt(x, `step ${N}`, X(N - 1), bot + 22, 19, C.mute, 'right', 700); });
  }
  // stage 2: the checker's score on the check roofs; the best step is the one we keep
  if (panel(1, 7.2, 'stage 2 · the red pen', `${en(QR.stage2.roofs)} new roofs, ${QR.stage2.answersPerRoof} answers each, ${QR.stage2.hours} h`, 'score on 64 check roofs, best kept')) {
    const ck = QR.stage2.checks, M = ck.at(-1)[0], X = (s) => bx[1] + cx0 + (s / M) * cw, Y = (r) => bot - ((r - 0.7) / 0.3) * (bot - top), e = P(t, 7.6, 9.2), pts = ck.map((c) => [X(c[0]), Y(c[1])]);
    trace(x, [[bx[1] + cx0, top - 6], [bx[1] + cx0, bot], [bx[1] + cx0 + cw, bot]], 1, C.ink, 4); trace(x, [[bx[1] + cx0, Y(1)], [bx[1] + cx0 + cw, Y(1)]], 1, C.line, 3, [6, 8]); txt(x, '1.00', bx[1] + cx0 + cw, Y(1) - 18, 18, C.mute, 'right', 700);
    trace(x, pts, e, C.b, 4); ck.forEach((c, j) => { const g = P(t, 7.6 + (j / (ck.length - 1)) * 1.6 - 0.1, 7.7 + (j / (ck.length - 1)) * 1.6); if (g <= 0) return; const kept = c[0] === QR.stage2.kept; dot(x, pts[j][0], pts[j][1], (kept ? 13 : 8) * bounce(g), kept ? C.o : C.b, 3); });
    txt(x, ck[0][1].toFixed(2), pts[0][0] + 16, pts[0][1] + 24, 22, C.b); fade(x, P(t, 9.2, 9.7), () => { const k = ck.findIndex((c) => c[0] === QR.stage2.kept); tag(x, `kept ${ck[k][1].toFixed(2)}`, pts[k][0], pts[k][1] - 42, C.o, 20, P(t, 9.2, 9.7)); txt(x, `step ${M}`, X(M), bot + 22, 19, C.mute, 'right', 700); });
  }
  // roof by roof: did stage 2 do better than stage 1 on the same new attic?
  if (panel(2, 9.4, 'stage 2 against stage 1', `the same ${QR.paired.roofs} new attics, one by one`, `average ${QR.paired.mean > 0 ? '+' : '−'}${Math.abs(QR.paired.mean).toFixed(2)}, 95 %: ${QR.paired.range95.map((v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}`).join(' to ')}`)) {
    const p = QR.paired, kinds = [...Array(p.better).fill(C.b), ...Array(p.same).fill('#c3c8d0'), ...Array(p.worse).fill(C.m)], sp = 20, gx = bx[2] + (bw - 380) / 2, gy = by + 106;
    kinds.forEach((c, j) => { const g = P(t, 9.9 + j * 0.011, 10.2 + j * 0.011); if (g > 0) dot(x, gx + (j % 20) * sp, gy + Math.floor(j / 20) * sp, 7.5 * bounce(g), c, 2); });
    fade(x, P(t, 12.2, 12.7), () => { txt(x, `${p.better} better`, bx[2] + 24, by + 322, 23, C.b); txt(x, `${p.same} same`, bx[2] + 216, by + 322, 23, C.mute); txt(x, `${p.worse} worse`, bx[2] + 376, by + 322, 23, C.m); });
  }
}
